import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const entry = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
const fixture = fileURLToPath(new URL("./fixture.mjs", import.meta.url));
test("STDIO discovery, validation, routing and adapter failure isolation", async () => {
  const client = new Client({ name: "integration-test", version: "1.0.0" });
  await client.connect(new StdioClientTransport({
    command: process.execPath, args: [entry],
    env: {
      UVMC_PREMIERE_ENTRY: fixture,
      UVMC_RESOLVE_ENTRY: fixture,
      UVMC_RESOLVE_PYTHON: process.execPath,
    },
  }));
  try {
    assert.equal((await client.listTools()).tools.length, 6);
    const call = (name, args = {}) => client.callTool({ name, arguments: args });
    assert.equal((await call("resolve_timeline", { action: "delete" })).structuredContent.code, "INVALID_ARGUMENTS");
    assert.equal((await call("resolve_timeline")).structuredContent.code, "UNSUPPORTED_CAPABILITY");
    assert.equal((await call("premiere_list_sequences")).structuredContent.code, "UNSUPPORTED_CAPABILITY");
    assert.equal((await call("resolve_get_active_project")).structuredContent.action, "get_current");
    assert.equal((await call("premiere_get_active_project")).structuredContent.code, "BACKEND_ERROR");
    assert.equal((await call("resolve_list_timelines")).structuredContent.action, "list");
  } finally {
    await client.close();
  }
});
