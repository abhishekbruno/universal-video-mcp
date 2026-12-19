import assert from "node:assert/strict";
import { test } from "node:test";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const execute = promisify(execFile);
const cwd = fileURLToPath(new URL("../..", import.meta.url));
const npm = process.env.npm_execpath ?? join(dirname(process.execPath), "node_modules", "npm", "bin", "npm-cli.js");

test("actual npm tarball includes only reviewed runtime and publication files", async () => {
  const temp = await mkdtemp(join(tmpdir(), "uvmc-pack-"));
  try {
    const result = await execute(process.execPath, [npm, "pack", "--ignore-scripts", "--json", "--pack-destination", temp], { cwd });
    const [record] = JSON.parse(result.stdout);
    const list = (await execute("tar", ["-tzf", join(temp, record.filename)])).stdout.trim().split(/\r?\n/)
      .map(path => path.replace(/^package\//, ""));
    assert.deepEqual([...list].sort(), record.files.map(file => file.path).sort());
    for (const file of list) {
      assert.match(file, /^(?:dist\/[\w-]+\.js|docs\/[\w/-]+\.(?:md|csv)|third-party\/[\w/.-]+\.(?:txt|json)|runtime\/[\w-]+\.(?:json|txt|py)|(?:README|SECURITY|PRIVACY)\.md|LICENSE|package\.json|npm-shrinkwrap\.json|install\.ps1)$/);
      assert.doesNotMatch(file, /(?:^|\/)(?:\.git|\.env|\.npmrc|node_modules|\.audit|config\.toml|mcp_config\.json)(?:\/|$)|\.(?:map|pem|key|log|mov|mp4|prproj)$/i);
      const content = (await execute("tar", ["-xOzf", join(temp, record.filename), "package/" + file])).stdout;
      assert.doesNotMatch(content, /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|gh[pousr]_[A-Za-z0-9]{36,}|AKIA[A-Z0-9]{16}|[A-Za-z]:[\\/]Users[\\/][^%]+[\\/]/);
    }
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});
