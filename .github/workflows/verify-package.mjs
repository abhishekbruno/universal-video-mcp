import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const isWin = process.platform === "win32";
const npmCmd = isWin ? "npm.cmd" : "npm";
const opts = (extra = {}) => ({ encoding: "utf8", shell: isWin, ...extra });

const pkg = JSON.parse(readFileSync("package.json", "utf8"));
const expectedVersion = String(pkg.version);

let currentStep = "initialize";
let currentCommand = "mkdirSync";

function redactMessage(text) {
  return String(text ?? "")
    .replace(/gh[pousr]_[A-Za-z0-9]{20,}/g, "[REDACTED_TOKEN]")
    .replace(/npm_[A-Za-z0-9]{20,}/g, "[REDACTED_TOKEN]")
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [REDACTED]")
    .slice(0, 4000);
}

const root = mkdtempSync(join(tmpdir(), "uvmc-ci-"));
const packDir = join(root, "pack");
const prefixDir = join(root, "prefix");
const emptyDir = join(root, "empty");
const fakeHome = join(root, "home");
const backendHome = join(root, "backends");

try {
  for (const dir of [packDir, prefixDir, emptyDir, fakeHome, backendHome]) {
    mkdirSync(dir, { recursive: true });
  }

  currentStep = "npm-pack";
  currentCommand = `${npmCmd} pack --pack-destination <packDir>`;
  execFileSync(npmCmd, ["pack", "--pack-destination", packDir], opts());
  const tgz = readdirSync(packDir).find(f => f.startsWith("universal-video-mcp-") && f.endsWith(".tgz"));
  assert.ok(tgz, "Expected packed tarball");
  const archive = join(packDir, tgz);

  currentStep = "npm-install-global";
  currentCommand = `${npmCmd} install -g --ignore-scripts --prefix <prefixDir> <tarball>`;
  execFileSync(npmCmd, ["install", "-g", "--ignore-scripts", "--prefix", prefixDir, archive], opts());
  const bin = isWin ? join(prefixDir, "universal-video-mcp.cmd") : join(prefixDir, "bin", "universal-video-mcp");
  assert.ok(existsSync(bin), "Expected installed CLI binary");

  const env = { ...process.env, UVMC_BACKEND_HOME: backendHome, HOME: fakeHome, USERPROFILE: fakeHome };
  const runBin = (...args) => {
    currentStep = `cli-${args[0] ?? "default"}`;
    currentCommand = `universal-video-mcp ${args.join(" ")}`;
    return execFileSync(bin, args, opts({ cwd: emptyDir, env }));
  };

  assert.equal(runBin("--version").trim(), expectedVersion);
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

  currentStep = "cli-setup-archives-fail-closed";
  currentCommand = "universal-video-mcp setup --archives <emptyDir>";
  let failedAsExpected = false;
  try {
    execFileSync(bin, ["setup", "--archives", emptyDir], opts({ cwd: emptyDir, env, stdio: "pipe" }));
  } catch {
    failedAsExpected = true;
  }
  assert.equal(failedAsExpected, true, "Expected setup --archives with empty dir to fail closed");

  currentStep = "npm-uninstall-global";
  currentCommand = `${npmCmd} uninstall -g --prefix <prefixDir> universal-video-mcp`;
  execFileSync(npmCmd, ["uninstall", "-g", "--prefix", prefixDir, "universal-video-mcp"], opts());
  assert.equal(existsSync(bin), false, "Expected uninstalled binary to be removed");
  console.log("ISOLATED_CI_VERIFY_PASS");
} catch (error) {
  const report = [
    `os: ${process.platform}`,
    `arch: ${process.arch}`,
    `nodeVersion: ${process.version}`,
    `packageVersion: ${expectedVersion}`,
    `failedStep: ${currentStep}`,
    `failedCommand: ${currentCommand}`,
    `exitCode: ${error && typeof error === "object" && "status" in error ? error.status : "unknown"}`,
    `error: ${redactMessage(error instanceof Error ? error.stack || error.message : String(error))}`,
  ].join("\n") + "\n";
  const failurePath = join(process.env.RUNNER_TEMP || tmpdir(), "uvmc-ci-failure.log");
  try {
    writeFileSync(failurePath, report, { encoding: "utf8", mode: 0o600 });
  } catch {
    // Best-effort failure artifact write; original error is rethrown below.
  }
  throw error;
} finally {
  rmSync(root, { recursive: true, force: true });
}
