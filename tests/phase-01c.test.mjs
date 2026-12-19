import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { manageAntigravity } from "../dist/antigravity.js";

test("Antigravity profile updates preserve other entries and back up original bytes", async () => {
  const directory = await mkdtemp(join(tmpdir(), "uvmc-antigravity-"));
  const path = join(directory, "mcp_config.json");
  process.env.UVMC_ANTIGRAVITY_CONFIG = path;
  const original = '{"mcpServers":{"existing":{"command":"other"}},"setting":true}';
  try {
    await writeFile(path, original);
    const setup = await manageAntigravity("setup");
    assert.equal(await readFile(setup.backup, "utf8"), original);
    assert.equal((await manageAntigravity("repair")).changed, false);
    const edited = JSON.parse(await readFile(path, "utf8"));
    edited.setting = "changed after setup";
    await writeFile(path, JSON.stringify(edited));
    const rollback = await manageAntigravity("rollback", setup.backup);
    assert.equal(rollback.registered, false);
    assert.deepEqual(JSON.parse(await readFile(path, "utf8")), {
      mcpServers: { existing: { command: "other" } }, setting: "changed after setup",
    });
    assert.equal((await manageAntigravity("rollback", rollback.backup)).registered, true);
    assert.equal((await manageAntigravity("uninstall")).registered, false);
    await assert.rejects(() => manageAntigravity("rollback", path));
    await writeFile(path, "{ malformed");
    await assert.rejects(() => manageAntigravity("setup"));
    assert.equal(await readFile(path, "utf8"), "{ malformed");
  } finally {
    delete process.env.UVMC_ANTIGRAVITY_CONFIG;
    await rm(directory, { recursive: true, force: true });
  }
});

test("operator-approved editing is searchable, exact and project-bound", async () => {
  const directory = await mkdtemp(join(tmpdir(), "uvmc-policy-"));
  const policy = join(directory, "policy.json");
  const create = { name: "Disposable", location: "D:/test" };
  const trim = { clipId: "clip-1", duration: 10 };
  const edits = [
    ["import_media", { filePath: "D:/test/clip.mov" }],
    ["create_sequence", { name: "Preview", presetPath: "D:/test/preview.sqpreset" }],
    ["add_to_timeline", { sequenceId: "seq-1", projectItemId: "item-1", trackIndex: 0, time: 0, insertMode: "insert" }],
    ["apply_effect", { clipId: "clip-1", effectName: "Gaussian Blur" }],
    ["adjust_audio_levels", { clipId: "clip-1", level: -6 }],
    ["color_correct", { clipId: "clip-1", saturation: 10 }],
    ["export_sequence", { sequenceId: "seq-1", outputPath: "D:/test/preview.mp4", presetPath: "D:/test/preview.epr" }],
  ];
  await writeFile(policy, JSON.stringify([
    { app: "premiere", tool: "create_project", direct: true, arguments: create },
    { app: "premiere", tool: "trim_clip", arguments: trim, project: { path: "D:/test/approved.prproj" } },
    ...edits.map(([tool, args]) => ({ app: "premiere", tool, arguments: args, project: { path: "D:/test/approved.prproj" } })),
    { app: "resolve", tool: "media_pool", arguments: { action: "import_media", params: { paths: ["D:/test/test.mov"] } }, project: { id: "approved" } },
  ]));
  const fixture = fileURLToPath(new URL("./editing-fixture.mjs", import.meta.url));
  const client = new Client({ name: "policy-test", version: "1.0.0" });
  try {
    await client.connect(new StdioClientTransport({
      command: process.execPath, args: [fileURLToPath(new URL("../dist/cli.js", import.meta.url))],
      env: { UVMC_EDIT_POLICY: policy, UVMC_PREMIERE_ENTRY: fixture, UVMC_RESOLVE_ENTRY: fixture, UVMC_RESOLVE_PYTHON: process.execPath },
    }));
    const list = (await client.listTools()).tools;
    assert.ok(list.some(tool => tool.name === "premiere_create_project"));
    const call = (name, args) => client.callTool({ name, arguments: args });
    const search = await call("bridge_search_tools", { query: "trim" });
    assert.deepEqual(search.structuredContent.tools.map(tool => tool.name), ["premiere_trim_clip"]);
    assert.equal(search.structuredContent.nextOffset, null);
    const offsetSearch = await call("bridge_search_tools", { query: "trim", offset: 1 });
    assert.deepEqual(offsetSearch.structuredContent.tools, []);
    assert.equal((await call("bridge_search_tools", { query: "trim", offset: -1 })).structuredContent.code, "INVALID_ARGUMENTS");
    assert.deepEqual((await call("premiere_create_project", create)).structuredContent.code, "BACKEND_REPORTED_SUCCESS");
    assert.equal((await call("premiere_create_project", { ...create, location: "D:/other" })).structuredContent.code, "PERMISSION_DENIED");
    assert.deepEqual((await call("bridge_call_tool", { name: "premiere_trim_clip", arguments: trim })).structuredContent.code, "BACKEND_REPORTED_SUCCESS");
    for (const [name, args] of edits) {
      const result = await call("bridge_call_tool", { name: "premiere_" + name, arguments: args });
      assert.equal(result.structuredContent.code, "BACKEND_REPORTED_SUCCESS", name);
      assert.equal(Object.hasOwn(result.structuredContent, "args"), false);
    }
    const resolve = await call("bridge_call_tool", { name: "resolve_media_pool_import_media", arguments: { action: "import_media", params: { paths: ["D:/test/test.mov"] } } });
    assert.equal(resolve.structuredContent.code, "PROJECT_MISMATCH");
    assert.equal((await call("bridge_call_tool", { name: "premiere_execute_extendscript", arguments: {} })).structuredContent.code, "PERMISSION_DENIED");
  } finally {
    await client.close();
    await rm(directory, { recursive: true, force: true });
  }
});
