import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolveConnector } from "../dist/connectors.js";
import { manageJsonClient } from "../dist/antigravity.js";

test("Resolve connector requires both verified file locations in an isolated fixture", async () => {
  const root = await mkdtemp(join(tmpdir(), "uvmc-resolve-"));
  const api = join(root, "Scripting");
  const executable = join(root, "Resolve.exe");
  const library = join(root, "fusionscript.dll");
  const settings = { UVMC_RESOLVE_EXE: executable, UVMC_RESOLVE_SCRIPT_API: api };
  try {
    await mkdir(join(api, "Modules"), { recursive: true });
    await writeFile(executable, "");
    await writeFile(join(api, "Modules", "DaVinciResolveScript.py"), "");
    assert.equal(resolveConnector(settings, "win32").processEnvironment, undefined);
    await writeFile(library, "");
    assert.deepEqual(resolveConnector(settings, "win32").processEnvironment, {
      RESOLVE_SCRIPT_API: api, RESOLVE_SCRIPT_LIB: library,
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("Claude Code and Gemini registration preserve isolated JSON settings", async () => {
  const root = await mkdtemp(join(tmpdir(), "uvmc-clients-"));
  try {
    for (const [client, key] of [["claude-code", "UVMC_CLAUDE_CODE_CONFIG"], ["gemini", "UVMC_GEMINI_CONFIG"]]) {
      const path = join(root, client + ".json");
      process.env[key] = path;
      const initial = { mcpServers: { other: { command: "localhost-tool" } }, settings: { a: 1 } };
      await writeFile(path, JSON.stringify(initial));
      const result = await manageJsonClient(client, "setup");
      assert.deepEqual(JSON.parse(await readFile(result.backup, "utf8")), initial);
      const config = JSON.parse(await readFile(path, "utf8"));
      if (client === "claude-code") assert.equal(config.mcpServers["universal-video-mcp"].type, "stdio");
      assert.deepEqual(config.mcpServers.other, initial.mcpServers.other);
      assert.equal((await manageJsonClient(client, "repair")).changed, false);
      assert.equal((await manageJsonClient(client, "rollback", result.backup)).registered, false);
      assert.deepEqual(JSON.parse(await readFile(path, "utf8")), initial);
      delete process.env[key];
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
