#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.11"
# dependencies = ["google-genai>=3.8,<4", "httpx>=0.28,<1", "mcp>=1.20,<2"]
# ///
import asyncio
import functools
import json
import os
import re
import subprocess
import time
from datetime import date, datetime
from pathlib import Path

import httpx
from google import genai
from google.genai import types
from mcp.server.fastmcp import FastMCP

MODEL = os.environ.get("GSEARCH_MODEL", "gemini-2.5-flash-native-audio-latest")
KEY_COMMAND = os.environ.get("GSEARCH_KEY_COMMAND", "").strip()
LOG = Path("~/.local/share/gsearch/log.jsonl").expanduser()
ANSWER_TIMEOUT = 90
RESOLVE_TIMEOUT = 5
TRAILING_WAIT = 1
RETRIES = 2
UNSTATED_WAITS = (5, 20)
LONGEST_WAIT = 65
FALLBACK = "Search with WebSearch instead."
UNLINKED = "Sources: Gemini linked none to this answer."
UNSEARCHED = "Warning: Gemini ran no Google search for this answer, so check it with WebSearch."

SYSTEM = """Today is {today}. You answer web searches for another AI agent, which reads your transcript as text.
Use Google Search for every question and never answer from memory. Search in the language of the query, and again with other words if the first results do not settle it.
Answer from the results in plain spoken sentences without markdown, giving exact names, numbers, prices, versions and dates, naming the website each fact comes from, and saying where sources disagree or look old. If the results do not settle the question, say so rather than guess.
No greetings and no follow-up questions."""

mcp = FastMCP("gsearch", log_level="WARNING")


class Failure(Exception):
    def __init__(self, status, reason):
        super().__init__(reason)
        self.status = status
        self.line = f"gsearch: {reason} {FALLBACK}"


@functools.cache
def api_key():
    if not KEY_COMMAND:
        raise Failure("missing_key", "no Gemini key (gsearch.keyCommand is empty in desk's settings).")
    try:
        shown = subprocess.run(
            ["sh", "-c", KEY_COMMAND],
            stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=30, check=True,
        ).stdout
    except (OSError, subprocess.SubprocessError):
        shown = ""
    key = shown.partition("\n")[0].strip()
    if not key:
        raise Failure("missing_key", "no Gemini key (gsearch.keyCommand failed or printed nothing).")
    return key


def connect_client(key):
    return genai.Client(api_key=key, vertexai=False, http_options=types.HttpOptions(api_version="v1beta"))


async def ask(client, query):
    config = types.LiveConnectConfig(
        response_modalities=["AUDIO"],
        output_audio_transcription=types.AudioTranscriptionConfig(),
        tools=[types.Tool(google_search=types.GoogleSearch())],
        system_instruction=SYSTEM.format(today=date.today().isoformat()),
    )
    async with asyncio.timeout(ANSWER_TIMEOUT):
        async with client.aio.live.connect(model=MODEL, config=config) as session:
            await session.send_client_content(
                turns=types.Content(role="user", parts=[types.Part(text=query)]),
                turn_complete=True,
            )
            return await collect(session.receive())


async def collect(stream):
    messages = []
    async for message in stream:
        messages.append(message)
        if message.server_content and message.server_content.generation_complete:
            break
    try:
        async with asyncio.timeout(TRAILING_WAIT):
            async for message in stream:
                messages.append(message)
    except TimeoutError:
        pass
    return messages


def quota_failure(error, retry):
    text = f"{error} {json.dumps(getattr(error, 'details', None), default=str)}"
    if getattr(error, "code", None) != 429 and not re.search(r"exceeded your current quota|RESOURCE_EXHAUSTED", text, re.I):
        return None, None
    delay = re.search(r"""retryDelay['"]?:\s*['"]([\d.]+)s|retry in ([\d.]+)\s*s""", text, re.I)
    delay = float(delay.group(1) or delay.group(2)) if delay else None
    if re.search(r"per[ _]?day", text, re.I):
        return Failure("daily_quota", "Gemini's free daily quota is used up (resets at midnight Pacific)."), None
    if delay is not None or re.search(r"per[ _]?minute", text, re.I):
        failure = Failure("minute_limit", f"Gemini's free per-minute limit still holds after {RETRIES} retries.")
        return failure, min(delay if delay is not None else LONGEST_WAIT, LONGEST_WAIT)
    failure = Failure("quota", "Gemini's free quota is used up (the daily one resets at midnight Pacific).")
    return failure, UNSTATED_WAITS[min(retry, RETRIES - 1)]


async def ask_with_retries(client, query):
    for retry in range(RETRIES + 1):
        try:
            return await ask(client, query)
        except TimeoutError:
            raise Failure("timeout", f"Gemini gave no answer within {ANSWER_TIMEOUT} s.")
        except Exception as error:
            failure, wait = quota_failure(error, retry)
            if failure is None:
                raise
            if wait is None or retry == RETRIES:
                raise failure
            await asyncio.sleep(wait)


def parse(messages):
    pieces, supports, queries, sources, numbers = [], [], [], [], {}
    for message in messages:
        content = message.server_content
        if not content:
            continue
        if content.output_transcription and content.output_transcription.text:
            pieces.append(content.output_transcription.text)
        grounding = content.grounding_metadata
        if not grounding:
            continue
        local = []
        for chunk in grounding.grounding_chunks or []:
            web = chunk.web
            if not web or not web.uri:
                local.append(None)
                continue
            if web.uri not in numbers:
                sources.append((web.title or "untitled", web.uri))
                numbers[web.uri] = len(sources)
            local.append(numbers[web.uri])
        for support in grounding.grounding_supports or []:
            cited = [local[i] for i in support.grounding_chunk_indices or [] if i < len(local) and local[i]]
            if cited and support.segment and support.segment.text:
                supports.append((support.segment.text, cited))
        queries += [q for q in grounding.web_search_queries or [] if q not in queries]
    return "".join(pieces).strip(), supports, sources, queries


def cite(text, supports):
    marks, after = {}, 0
    for segment, cited in supports:
        at = text.find(segment, after)
        if at < 0:
            at = text.find(segment)
        if at < 0:
            continue
        after = at + len(segment)
        marks.setdefault(after, set()).update(cited)
    for end in sorted(marks, reverse=True):
        text = f"{text[:end]} {''.join(f'[{n}]' for n in sorted(marks[end]))}{text[end:]}"
    return text


async def grounded_ask(client, query):
    messages = await ask_with_retries(client, query)
    _, _, sources, queries = parse(messages)
    if sources or queries:
        return messages
    return await ask_with_retries(client, query)


async def resolve(client, url):
    try:
        response = await client.get(url)
        return response.headers.get("location") or url
    except Exception:
        return url


async def render(messages):
    answer, supports, sources, queries = parse(messages)
    if not answer:
        raise Failure("empty", "Gemini returned no answer.")
    async with httpx.AsyncClient(timeout=RESOLVE_TIMEOUT) as client:
        urls = await asyncio.gather(*(resolve(client, uri) for _, uri in sources))
    blocks = [cite(answer, supports)]
    if not queries and not sources:
        blocks.insert(0, UNSEARCHED)
    if sources:
        blocks.append("\n".join(["Sources:"] + [f"[{n}] {title} - {url}" for n, ((title, _), url) in enumerate(zip(sources, urls), 1)]))
    elif queries:
        blocks.append(UNLINKED)
    if queries:
        blocks.append("\n".join(["Searches run:"] + [f"- {q}" for q in queries]))
    return "\n\n".join(blocks), queries, len(sources)


def record(**entry):
    try:
        LOG.parent.mkdir(parents=True, exist_ok=True)
        with LOG.open("a", encoding="utf-8") as log:
            log.write(json.dumps(entry, ensure_ascii=False) + "\n")
    except OSError:
        pass


@mcp.tool(structured_output=False)
async def search(query: str) -> str:
    """Search the web with Google, through Gemini with Google Search on a free quota.

    Give a question or search terms, in any language. The reply holds Gemini's answer with numbered
    citations, the sources' URLs and the searches Gemini ran, and takes 5 to 40 seconds.
    A reply of one line starting "gsearch:" means it failed: use WebSearch instead.
    """
    started = time.monotonic()
    status, queries, count = "ok", [], 0
    try:
        client = connect_client(await asyncio.to_thread(api_key))
        reply, queries, count = await render(await grounded_ask(client, query))
        if not queries and not count:
            status = "ungrounded"
    except Failure as failure:
        status, reply = failure.status, failure.line
    except Exception as error:
        detail = " ".join(f"{type(error).__name__}: {error}".split())[:200].rstrip(".")
        failure = Failure("error", f"Gemini failed ({detail}).")
        status, reply = failure.status, failure.line
    record(
        time=datetime.now().astimezone().isoformat(timespec="seconds"),
        query=query,
        model=MODEL,
        status=status,
        searches=queries,
        sources=count,
        latency=round(time.monotonic() - started, 1),
    )
    return reply


if __name__ == "__main__":
    mcp.run()
