import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const isWin = process.platform === "win32";
const npmCmd = isWin ? "npm.cmd" : "npm";
const opts = (extra = {}) => ({ encoding: "utf8", shell: isWin, ...extra });

const root = mkdtempSync(join(tmpdir(), "uvmc-ci-"));
const packDir = join(root, "pack");
const prefixDir = join(root, "prefix");
const emptyDir = join(root, "empty");
const fakeHome = join(root, "home");
const backendHome = join(root, "backends");

for (const dir of [packDir, prefixDir, emptyDir, fakeHome, backendHome]) {
  mkdirSync(dir, { recursive: true });
}

try {
  execFileSync(npmCmd, ["pack", "--pack-destination", packDir], opts());
  const tgz = readdirSync(packDir).find(f => f.startsWith("universal-video-mcp-") && f.endsWith(".tgz"));
  assert.ok(tgz, "Expected packed tarball");
  const archive = join(packDir, tgz);
  execFileSync(npmCmd, ["install", "-g", "--ignore-scripts", "--prefix", prefixDir, archive], opts());
  const bin = isWin ? join(prefixDir, "universal-video-mcp.cmd") : join(prefixDir, "bin", "universal-video-mcp");
  assert.ok(existsSync(bin), "Expected installed CLI binary");

  const env = { ...process.env, UVMC_BACKEND_HOME: backendHome, HOME: fakeHome, USERPROFILE: fakeHome };
  const runBin = (...args) => execFileSync(bin, args, opts({ cwd: emptyDir, env }));

  assert.equal(runBin("--version").trim(), "0.2.0-experimental.0");
  assert.match(runBin("--help"), /universal-video-mcp/);

  const setupOut = JSON.parse(runBin("setup"));
  assert.equal(setupOut.status, "READY_STANDALONE");
  assert.ok(["standalone", "media-enabled"].includes(setupOut.mode));

  const doctorOut = JSON.parse(runBin("doctor"));
  assert.ok(doctorOut.hardware && doctorOut.capabilities);

  const hwOut = JSON.parse(runBin("hardware"));
  assert.equal(hwOut.capability.privacy.telemetryEnabled, false);

  const compOut = JSON.parse(runBin("components", "list"));
  assert.equal(compOut.corePackageIncludesFfmpegBinaries, false);

  const benchOut = JSON.parse(runBin("benchmark", "--profile", "cpu-only"));
  assert.equal(benchOut.metrics.resourceRecovery.recovered, true);

  const certOut = JSON.parse(runBin("certify", "--status"));
  assert.equal(certOut.externalReportsReceived, 0);

  let failedAsExpected = false;
  try {
    execFileSync(bin, ["setup", "--archives", emptyDir], opts({ cwd: emptyDir, env, stdio: "pipe" }));
  } catch {
    failedAsExpected = true;
  }
  assert.equal(failedAsExpected, true, "Expected setup --archives with empty dir to fail closed");

  execFileSync(npmCmd, ["uninstall", "-g", "--prefix", prefixDir, "universal-video-mcp"], opts());
  assert.equal(existsSync(bin), false, "Expected uninstalled binary to be removed");
  console.log("ISOLATED_CI_VERIFY_PASS");
} finally {
  rmSync(root, { recursive: true, force: true });
}
