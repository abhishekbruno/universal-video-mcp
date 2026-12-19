import assert from "node:assert/strict";
import { test } from "node:test";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { acquisitionEndpoints, acquisitionEnvironment, backendArguments, verifyNpmLock } from "../../dist/network.js";

const execute = promisify(execFile);
const guard = backendArguments(process.execPath, "unused").slice(0, 2);

test("guard refuses JavaScript DNS, HTTPS fetch and socket calls before any outbound connection", async () => {
  const probe = `
    import { lookup } from "node:dns";
    import { connect } from "node:net";
    const results = [];
    for (const action of [
      () => lookup("fixture.invalid", () => {}),
      () => connect(443, "198.51.100.1"),
      () => fetch("https://fixture.invalid/")
    ]) {
      try { await action(); } catch (error) { results.push(error.code); }
    }
    console.log(JSON.stringify(results));
  `;
  const output = await execute(process.execPath, [...guard, "--input-type=module", "-e", probe], { timeout: 5000 });
  assert.deepEqual(JSON.parse(output.stdout), ["NETWORK_DENIED", "NETWORK_DENIED", "NETWORK_DENIED"]);
});

test("installation environment excludes secret, proxy and package mirror overrides", () => {
  assert.deepEqual(acquisitionEnvironment({
    PATH: "synthetic-path", GH_TOKEN: "fixture-token", HTTP_PROXY: "fixture-proxy",
    npm_config_registry: "https://fixture.invalid/", PIP_INDEX_URL: "https://fixture.invalid/",
  }), { PATH: "synthetic-path" });
  assert.deepEqual(Object.values(acquisitionEndpoints).map(url => new URL(url).hostname),
    ["registry.npmjs.org", "pypi.org", "files.pythonhosted.org", "codeload.github.com"]);
  assert.doesNotThrow(() => verifyNpmLock({ packages: { "node_modules/synthetic": {
    resolved: "https://registry.npmjs.org/synthetic/-/synthetic.tgz", integrity: "fixture",
  } } }));
  for (const resolved of ["https://fixture.invalid/pkg.tgz", "https://fixture@registry.npmjs.org/pkg.tgz"]) {
    assert.throws(() => verifyNpmLock({ packages: { "node_modules/synthetic": { resolved, integrity: "fixture" } } }));
  }
});

test("Resolve launcher denies Python DNS and sockets before making requests", async t => {
  const python = process.platform === "win32" ? "py.exe" : "python3";
  try { await execute(python, ["--version"], { timeout: 5000 }); }
  catch { t.skip("Python runtime unavailable"); return; }
  const dir = await mkdtemp(join(tmpdir(), "uvmc-python-privacy-"));
  try {
    const probe = join(dir, "probe.py");
    await writeFile(probe, [
      "import socket",
      "for action in (lambda: socket.getaddrinfo('fixture.invalid', 443),",
      "               lambda: socket.socket().connect(('198.51.100.1', 443))):",
      "    try: action()",
      "    except PermissionError as error: print(error)",
    ].join("\n"));
    const result = await execute(python, ["-I", fileURLToPath(new URL("../../runtime/network_runtime.py", import.meta.url)), probe],
      { timeout: 5000 });
    assert.deepEqual(result.stdout.trim().split(/\r?\n/), ["NETWORK_DENIED", "NETWORK_DENIED"]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
