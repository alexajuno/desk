#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.11"
# dependencies = ["mcp>=1.20,<2"]
# ///
import asyncio
import os
import re
import sys
from pathlib import Path
from urllib.parse import urlsplit

from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client

SERVER = Path(__file__).resolve().with_name("gsearch.py")


async def main(query):
    server = StdioServerParameters(command="uv", args=["run", "--script", str(SERVER)], env=dict(os.environ))
    async with stdio_client(server) as (read, write):
        async with ClientSession(read, write) as session:
            await session.initialize()
            tools = [tool.name for tool in (await session.list_tools()).tools]
            reply = (await session.call_tool("search", {"query": query})).content[0].text
    print(f"tools: {tools}\n\n{reply}\n")
    hosts = [urlsplit(url).hostname for url in re.findall(r"^\[\d+\] .* - (https?://\S+)$", reply, re.M)]
    real = [host for host in hosts if not re.search(r"(^|\.)(google|googleapis)\.com$", host)]
    assert tools == ["search"], tools
    assert not reply.startswith("gsearch:"), "the search failed"
    assert real, "no source URL outside Google"
    print(f"PASS: one tool, an answer, {len(real)} of {len(hosts)} sources outside Google")


asyncio.run(main(sys.argv[1] if len(sys.argv) > 1 else "Phạm Văn Mách vô địch thế giới lần gần nhất khi nào"))
