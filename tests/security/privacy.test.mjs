import assert from "node:assert/strict";
import { test } from "node:test";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, rm, readFile, stat, writeFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { manageJsonClient } from "../../dist/antigravity.js";

const execute = promisify(execFile);
const entry = fileURLToPath(new URL("../../dist/cli.js", import.meta.url));

test("unapproved project inspection and arbitrary directory requests fail closed", async () => {
  const client = new Client({ name: "privacy-test", version: "1.0.0" });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [entry] }));
  try {
    const inspect = await client.callTool({ name: "premiere_get_active_project" });
    assert.equal(inspect.structuredContent.code, "PERMISSION_DENIED");
    const directory = await client.callTool({ name: "premiere_list_directory", arguments: { path: "//fixture.invalid/private" } });
    assert.equal(directory.structuredContent.code, "UNSUPPORTED_CAPABILITY");
  } finally {
    await client.close();
  }
});

test("diagnostics preview and explicit local export disclose no paths and never overwrite", async () => {
  const dir = await mkdtemp(join(tmpdir(), "uvmc-privacy-"));
  try {
    const output = join(dir, "summary.json");
    const preview = await execute(process.execPath, [entry, "diagnostics-preview"]);
    await execute(process.execPath, [entry, "diagnostics-export", "--output", output, "--confirm"]);
    assert.deepEqual(JSON.parse(await readFile(output, "utf8")), JSON.parse(preview.stdout));
    assert.equal(preview.stdout.includes("executable"), false);
    assert.equal(preview.stdout.includes("processEnvironment"), false);
    await assert.rejects(execute(process.execPath, [entry, "diagnostics-export", "--output", output, "--confirm"]),
      error => error.stderr.includes("DIAGNOSTIC_EXPORT_FAILED") && !error.stderr.includes(dir));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("client backups use owner-only POSIX mode and leave no temporary files", async () => {
  const dir = await mkdtemp(join(tmpdir(), "uvmc-config-privacy-"));
  const config = join(dir, "settings.json");
  process.env.UVMC_GEMINI_CONFIG = config;
  try {
    await writeFile(config, '{"existing":true}', { mode: 0o600 });
    const changed = await manageJsonClient("gemini", "setup");
    if (process.platform !== "win32") assert.equal((await stat(changed.backup)).mode & 0o777, 0o600);
    await manageJsonClient("gemini", "rollback", changed.backup);
    assert.ok((await readdir(dir)).every(name => !name.endsWith(".tmp")));
  } finally {
    delete process.env.UVMC_GEMINI_CONFIG;
    await rm(dir, { recursive: true, force: true });
  }
});

test("invalid archive setup logs a fixed code and leaves no installation lock or generation", async t => {
  if (process.platform !== "win32" || process.arch !== "x64") {
    t.skip("Managed Windows fixture");
    return;
  }
  const dir = await mkdtemp(join(tmpdir(), "uvmc-invalid-archive-"));
  try {
    await writeFile(join(dir, "Adobe_Premiere_Pro_MCP-main.zip"), "synthetic invalid archive");
    const root = join(dir, "managed");
    await assert.rejects(execute(process.execPath, [entry, "setup", "--archives", dir], {
      env: { ...process.env, UVMC_BACKEND_HOME: root },
    }), error => error.stderr.includes("BACKEND_MANAGEMENT_FAILED") && !error.stderr.includes(dir));
    assert.deepEqual(await readdir(root), []);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
