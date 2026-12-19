import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

test("discovered Premiere tools preserve their schema and block arbitrary operations", async () => {
  const client = new Client({ name: "discovery-test", version: "1.0.0" });
  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: [fileURLToPath(new URL("../dist/cli.js", import.meta.url))],
    env: { UVMC_PREMIERE_ENTRY: fileURLToPath(new URL("./discovery-fixture.mjs", import.meta.url)) },
  }));
  try {
    const tools = (await client.listTools()).tools;
    const tool = tools.find(entry => entry.name === "premiere_list_sequence_tracks");
    assert.deepEqual(tool.inputSchema.required, ["sequenceId"]);
    assert.equal(tools.some(entry => /execute_extendscript/.test(entry.name)), false);
    const call = (name, args) => client.callTool({ name, arguments: args });
    assert.deepEqual((await call(tool.name, { sequenceId: "sequence-123" })).structuredContent, { sequenceId: "sequence-123" });
    assert.equal((await call(tool.name, { sequenceId: "../project" })).structuredContent.code, "INVALID_ARGUMENTS");
    assert.equal((await call(tool.name, { sequenceId: "sequence-123", script: "test" })).structuredContent.code, "INVALID_ARGUMENTS");
    assert.equal((await call("premiere_execute_extendscript", {})).structuredContent.code, "UNSUPPORTED_CAPABILITY");
  } finally {
    await client.close();
  }
});
