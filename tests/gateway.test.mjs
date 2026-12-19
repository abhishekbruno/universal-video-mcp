import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const entry = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
const fixture = fileURLToPath(new URL("./fixture.mjs", import.meta.url));
test("STDIO discovery, validation, routing and adapter failure isolation", async () => {
  const dir = await mkdtemp(join(tmpdir(), "uvmc-isolation-"));
  const policy = join(dir, "policy.json");
  await writeFile(policy, JSON.stringify([
    { app: "premiere", tool: "trim_clip", arguments: { clipId: "synthetic" }, project: { path: "D:/fixtures/demo.prproj" } },
    { app: "resolve", tool: "media_pool", arguments: { action: "import_media" }, project: { id: "synthetic-project" } },
  ]));
  const client = new Client({ name: "integration-test", version: "1.0.0" });
  await client.connect(new StdioClientTransport({
    command: process.execPath, args: [entry],
    env: {
      UVMC_EDIT_POLICY: policy,
      UVMC_PREMIERE_ENTRY: fixture,
      UVMC_RESOLVE_ENTRY: fixture,
      UVMC_RESOLVE_PYTHON: process.execPath,
    },
  }));
  try {
    const tools = (await client.listTools()).tools;
    const withoutOptionalFfmpeg = tools.filter(entry => entry.name !== "ffmpeg_probe_capabilities");
    assert.equal(withoutOptionalFfmpeg.length, 11);
    for (const name of ["bridge_hardware_profile", "bridge_execution_plan", "bridge_capabilities"]) {
      const tool = tools.find(entry => entry.name === name);
      assert.ok(tool, `Expected tool ${name}`);
      assert.equal(tool.annotations?.readOnlyHint, true);
    }
    const call = (name, args = {}) => client.callTool({ name, arguments: args });
    assert.equal((await call("resolve_timeline", { action: "delete" })).structuredContent.code, "INVALID_ARGUMENTS");
    assert.equal((await call("resolve_timeline")).structuredContent.code, "UNSUPPORTED_CAPABILITY");
    assert.equal((await call("premiere_list_sequences")).structuredContent.code, "PROJECT_MISMATCH");
    assert.equal((await call("resolve_get_active_project")).structuredContent.code, "BACKEND_REPORTED_SUCCESS");
    assert.equal((await call("premiere_get_active_project")).structuredContent.code, "PROJECT_MISMATCH");
    assert.equal((await call("resolve_list_timelines")).structuredContent.code, "BACKEND_REPORTED_SUCCESS");
  } finally {
    await client.close();
    await rm(dir, { recursive: true, force: true });
  }
});
