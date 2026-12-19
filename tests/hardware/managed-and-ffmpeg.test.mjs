import assert from "node:assert/strict";
import { test } from "node:test";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { installFfmpeg, loadFfmpegManifest, removeFfmpeg } from "../../dist/ffmpeg-manager.js";
import { verifyNpmLock } from "../../dist/network.js";
import { createLinuxAdapter, createMacOSAdapter, createWindowsAdapter } from "../../dist/platform.js";

const execute = promisify(execFile);
const cliEntry = fileURLToPath(new URL("../../dist/cli.js", import.meta.url));
const runtimeDir = fileURLToPath(new URL("../../runtime", import.meta.url));

test("hardened Premiere manifest removes unused/abandoned dependencies and keeps approved licenses", async () => {
  const pkg = JSON.parse(await readFile(join(runtimeDir, "premiere-package.json"), "utf8"));
  const lock = JSON.parse(await readFile(join(runtimeDir, "premiere-package-lock.json"), "utf8"));
  verifyNpmLock(lock);

  const forbidden = ["ws", "fs-extra", "path", "process", "util", "inherits"];
  for (const name of forbidden) {
    assert.equal(Object.hasOwn(pkg.dependencies ?? {}, name), false, `Unexpected dependency ${name}`);
    assert.equal(Object.hasOwn(lock.packages ?? {}, `node_modules/${name}`), false, `Unexpected lock entry ${name}`);
  }
  for (const [key, entry] of Object.entries(lock.packages)) {
    if (!key) continue;
    assert.ok(["MIT", "Apache-2.0"].includes(entry.license), `Unexpected license ${entry.license} on ${key}`);
  }
});

test("cross-platform managed helpers cover Windows, macOS, and Linux x64/arm64", async () => {
  const win = createWindowsAdapter();
  assert.equal(win.managedInstallerSupported("x64"), true);
  assert.equal(win.managedInstallerSupported("arm64"), true);
  assert.equal(win.managedResolveRequirementsFile("x64"), "resolve-windows-x64.txt");
  assert.equal(win.managedResolveRequirementsFile("arm64"), "resolve-windows-arm64.txt");
  assert.equal(win.pipNullConfigPath(), "NUL");

  const mac = createMacOSAdapter();
  assert.equal(mac.managedInstallerSupported("x64"), true);
  assert.equal(mac.managedInstallerSupported("arm64"), true);
  assert.equal(mac.managedResolveRequirementsFile("arm64"), "resolve-posix.txt");
  assert.match(mac.managedHomeDir({}), /Library[\\/]Application Support[\\/]universal-video-mcp$/);
  assert.equal(mac.pipNullConfigPath(), "/dev/null");

  const linux = createLinuxAdapter();
  assert.equal(linux.managedInstallerSupported("x64"), true);
  assert.equal(linux.managedInstallerSupported("arm64"), true);
  assert.equal(linux.managedResolveRequirementsFile("x64"), "resolve-posix.txt");
  assert.match(linux.managedHomeDir({}), /\.local[\\/]share[\\/]universal-video-mcp$/);
  assert.equal(linux.nativeEditorSupport("premiere").supported, false);
  assert.equal(linux.pipNullConfigPath(), "/dev/null");

  for (const file of ["resolve-windows-x64.txt", "resolve-windows-arm64.txt", "resolve-posix.txt"]) {
    const content = await readFile(join(runtimeDir, file), "utf8");
    const lines = content.trim().split(/\r?\n/).filter(Boolean);
    assert.ok(lines.length >= 30, `Expected >= 30 pinned packages in ${file}`);
    for (const line of lines) {
      assert.match(line, /--hash=sha256:[a-f0-9]{64}/);
    }
  }
});

test("FFmpeg manifest pins verified checksums and rejects tampered offline archives", async () => {
  const manifest = loadFfmpegManifest();
  assert.ok(Object.keys(manifest.artifacts).length >= 8);
  for (const [key, artifact] of Object.entries(manifest.artifacts)) {
    assert.match(artifact.url, /^https:\/\/github\.com\/BtbN\/FFmpeg-Builds\/releases\/download\//, key);
    assert.match(artifact.sha256, /^[a-f0-9]{64}$/, key);
    assert.ok(["lgpl", "gpl"].includes(artifact.variant), key);
    assert.ok(["zip", "tar.xz"].includes(artifact.format), key);
  }

  const dir = await mkdtemp(join(tmpdir(), "uvmc-ffmpeg-test-"));
  try {
    const badZip = join(dir, "bad.zip");
    await writeFile(badZip, "not-a-valid-zip");
    await assert.rejects(
      () => installFfmpeg({
        variant: "lgpl",
        archivePath: badZip,
        expectedSha256: "0".repeat(64),
        env: { ...process.env, UVMC_BACKEND_HOME: dir },
      }),
      /checksum/i,
    );
    const removed = await removeFfmpeg({ ...process.env, UVMC_BACKEND_HOME: dir });
    assert.equal(removed.removed, false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("CLI components list executes cleanly and reports unbundled FFmpeg architecture", async () => {
  const { stdout } = await execute(process.execPath, [cliEntry, "components", "list"]);
  const parsed = JSON.parse(stdout);
  assert.equal(parsed.corePackageIncludesFfmpegBinaries, false);
  assert.equal(parsed.corePackageIncludesCommercialEditors, false);
  const ffmpegComp = parsed.optionalComponents.find(c => c.id === "media-processing-utilities");
  assert.ok(ffmpegComp);
  assert.equal(ffmpegComp.bundledInCoreNpm, false);
  assert.equal(ffmpegComp.integrityVerified, true);
  assert.equal(ffmpegComp.versionPinned, true);
});
