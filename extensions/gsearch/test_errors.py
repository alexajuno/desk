#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.11"
# dependencies = ["google-genai>=3.8,<4", "httpx>=0.28,<1", "mcp>=1.20,<2"]
# ///
import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from google.genai import errors, types

import gsearch


def quota_error(quota_id, delay):
    return errors.ClientError(429, {"error": {
        "code": 429,
        "status": "RESOURCE_EXHAUSTED",
        "message": "You exceeded your current quota, please check your plan and billing details.",
        "details": [
            {"@type": "type.googleapis.com/google.rpc.QuotaFailure", "violations": [{"quotaId": quota_id}]},
            {"@type": "type.googleapis.com/google.rpc.RetryInfo", "retryDelay": delay},
        ],
    }})


DAY = quota_error("GenerateRequestsPerDayPerProjectPerModel-FreeTier", "30s")
MINUTE = quota_error("GenerateRequestsPerMinutePerProjectPerModel-FreeTier", "7s")


LIVE = errors.APIError(1011, {"message": "You exceeded your current quota, please check your plan and billing details."})


def answered(text):
    return [types.LiveServerMessage(server_content=types.LiveServerContent(
        output_transcription=types.Transcription(text=text),
        grounding_metadata=types.GroundingMetadata(
            web_search_queries=["a query"],
            grounding_chunks=[types.GroundingChunk(web=types.GroundingChunkWeb(title="example.com", uri="https://example.com/a"))],
            grounding_supports=[types.GroundingSupport(grounding_chunk_indices=[0], segment=types.Segment(text=text))],
        ),
    ))]


UNSEARCHED_ANSWER = [types.LiveServerMessage(server_content=types.LiveServerContent(
    output_transcription=types.Transcription(text="It was probably"),
))]


class ErrorPaths(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.log = Path(folder.name) / "log.jsonl"
        self.sleep = mock.AsyncMock()
        for patch in (
            mock.patch.object(gsearch, "LOG", self.log),
            mock.patch.object(gsearch.asyncio, "sleep", self.sleep),
        ):
            patch.start()
            self.addCleanup(patch.stop)

    def fake(self, *outcomes):
        ask = mock.AsyncMock(side_effect=outcomes)
        for patch in (
            mock.patch.object(gsearch, "ask", ask),
            mock.patch.object(gsearch, "api_key", lambda: "fake"),
            mock.patch.object(gsearch, "resolve", mock.AsyncMock(side_effect=lambda client, url: url)),
        ):
            patch.start()
            self.addCleanup(patch.stop)
        return ask

    def statuses(self):
        return [json.loads(line)["status"] for line in self.log.read_text().splitlines()]

    async def test_daily_quota(self):
        ask = self.fake(DAY)
        self.assertEqual(
            await gsearch.search("q"),
            "gsearch: Gemini's free daily quota is used up (resets at midnight Pacific). Search with WebSearch instead.",
        )
        self.assertEqual(ask.await_count, 1)
        self.sleep.assert_not_awaited()
        self.assertEqual(self.statuses(), ["daily_quota"])

    async def test_minute_limit_gives_up_after_two_retries(self):
        ask = self.fake(MINUTE, MINUTE, MINUTE)
        self.assertEqual(
            await gsearch.search("q"),
            "gsearch: Gemini's free per-minute limit still holds after 2 retries. Search with WebSearch instead.",
        )
        self.assertEqual(ask.await_count, 3)
        self.assertEqual([call.args[0] for call in self.sleep.await_args_list], [7.0, 7.0])
        self.assertEqual(self.statuses(), ["minute_limit"])

    async def test_minute_limit_then_answer(self):
        ask = self.fake(MINUTE, answered("Canberra."))
        reply = await gsearch.search("q")
        self.assertTrue(reply.startswith("Canberra. [1]"), reply)
        self.assertIn("[1] example.com - https://example.com/a", reply)
        self.assertIn("- a query", reply)
        self.assertEqual(ask.await_count, 2)
        self.assertEqual(self.statuses(), ["ok"])

    async def test_live_api_quota_is_retried_then_reported(self):
        ask = self.fake(LIVE, LIVE, LIVE)
        self.assertEqual(
            await gsearch.search("q"),
            "gsearch: Gemini's free quota is used up (the daily one resets at midnight Pacific). Search with WebSearch instead.",
        )
        self.assertEqual(ask.await_count, 3)
        self.assertEqual([call.args[0] for call in self.sleep.await_args_list], [5, 20])
        self.assertEqual(self.statuses(), ["quota"])

    async def test_live_api_burst_clears_on_retry(self):
        self.fake(LIVE, answered("Canberra."))
        self.assertTrue((await gsearch.search("q")).startswith("Canberra."))
        self.assertEqual(self.statuses(), ["ok"])

    async def keyless(self, command):
        gsearch.api_key.cache_clear()
        with mock.patch.object(gsearch, "KEY_COMMAND", command), mock.patch.dict("os.environ", {"GEMINI_API_KEY": "fake"}):
            return await gsearch.search("q")

    async def test_failing_key_command(self):
        for command in ("false", "true"):
            self.assertEqual(
                await self.keyless(command),
                "gsearch: no Gemini key (gsearch.keyCommand failed or printed nothing). Search with WebSearch instead.",
            )
        self.assertEqual(self.statuses(), ["missing_key", "missing_key"])

    async def test_no_key_command(self):
        self.assertEqual(
            await self.keyless(""),
            "gsearch: no Gemini key (gsearch.keyCommand is empty in desk's settings). Search with WebSearch instead.",
        )
        self.assertEqual(self.statuses(), ["missing_key"])

    async def test_key_is_the_commands_first_line(self):
        gsearch.api_key.cache_clear()
        self.addCleanup(gsearch.api_key.cache_clear)
        with mock.patch.object(gsearch, "KEY_COMMAND", "printf 'first\\nsecond\\n'"):
            self.assertEqual(gsearch.api_key(), "first")

    async def test_other_failure_is_one_line(self):
        self.fake(RuntimeError("socket\nclosed"))
        self.assertEqual(
            await gsearch.search("q"),
            "gsearch: Gemini failed (RuntimeError: socket closed). Search with WebSearch instead.",
        )
        self.assertEqual(self.statuses(), ["error"])

    async def test_empty_answer(self):
        self.fake([], [])
        self.assertEqual(await gsearch.search("q"), "gsearch: Gemini returned no answer. Search with WebSearch instead.")
        self.assertEqual(self.statuses(), ["empty"])

    async def test_answer_without_a_search_is_asked_again(self):
        ask = self.fake(UNSEARCHED_ANSWER, answered("Canberra."))
        self.assertTrue((await gsearch.search("q")).startswith("Canberra."))
        self.assertEqual(ask.await_count, 2)
        self.assertEqual(self.statuses(), ["ok"])

    async def test_second_answer_without_a_search_carries_a_warning(self):
        ask = self.fake(UNSEARCHED_ANSWER, UNSEARCHED_ANSWER)
        self.assertEqual(await gsearch.search("q"), f"{gsearch.UNSEARCHED}\n\nIt was probably")
        self.assertEqual(ask.await_count, 2)
        self.assertEqual(self.statuses(), ["ungrounded"])

    async def test_unwritable_log_does_not_raise(self):
        self.fake(answered("Canberra."))
        with mock.patch.object(gsearch, "LOG", Path("/proc/nope/log.jsonl")):
            self.assertTrue((await gsearch.search("q")).startswith("Canberra."))


if __name__ == "__main__":
    unittest.main()
