import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createFallbackAdapter,
  createLinuxAdapter,
  createMacOSAdapter,
  createWindowsAdapter,
  getPlatformAdapter,
} from "../../dist/platform.js";

test("platform adapters separate OS support and independent native editor availability", async () => {
  const win = createWindowsAdapter();
  assert.equal(win.os, "windows");
  assert.equal(win.managedInstallerSupported("x64"), true);
  assert.equal(win.managedInstallerSupported("arm64"), true);
  assert.equal(win.nativeEditorSupport("premiere").supported, true);
  assert.equal(win.nativeEditorSupport("resolve").supported, true);
  assert.ok(win.managedPythonPath("/venv").endsWith(join("Scripts", "python.exe")));

  const mac = createMacOSAdapter();
  assert.equal(mac.os, "macos");
  assert.equal(mac.managedInstallerSupported("x64"), true);
  assert.equal(mac.managedInstallerSupported("arm64"), true);
  assert.equal(mac.nativeEditorSupport("premiere").supported, true);
  assert.equal(mac.nativeEditorSupport("resolve").supported, true);
  assert.ok(mac.managedPythonPath("/venv").endsWith(join("bin", "python3")));

  const linux = createLinuxAdapter();
  assert.equal(linux.os, "linux");
  assert.equal(linux.managedInstallerSupported("x64"), true);
  assert.equal(linux.managedInstallerSupported("arm64"), true);
  assert.equal(linux.nativeEditorSupport("premiere").supported, false);
  assert.match(linux.nativeEditorSupport("premiere").reason ?? "", /not available on Linux/i);
  assert.equal(linux.nativeEditorSupport("resolve").supported, true);
  assert.ok(linux.managedPythonPath("/venv").endsWith(join("bin", "python3")));

  const linuxDiscovery = await linux.discoverApplications({});
  assert.ok(linuxDiscovery.diagnostics.some(d => /Premiere Pro is not available on Linux/i.test(d)));
  assert.equal(linuxDiscovery.applications.find(a => a.application === "premiere").candidates.length, 0);

  const fallback = createFallbackAdapter("freebsd");
  assert.equal(fallback.os, "unknown");
  assert.equal(fallback.nativeEditorSupport("premiere").supported, false);
  assert.equal(fallback.nativeEditorSupport("resolve").supported, false);
  assert.deepEqual(await fallback.probeGraphicsDevices(), []);
  assert.equal(getPlatformAdapter("win32").os, "windows");
  assert.equal(getPlatformAdapter("darwin").os, "macos");
  assert.equal(getPlatformAdapter("linux").os, "linux");
  assert.equal(getPlatformAdapter("solaris").os, "unknown");
});

test("Resolve connector resolution works per OS in isolated temp directories", async () => {
  const root = await mkdtemp(join(tmpdir(), "uvmc-platform-resolve-"));
  try {
    // Windows layout
    const winDir = join(root, "win");
    const winApi = join(winDir, "Scripting");
    await mkdir(join(winApi, "Modules"), { recursive: true });
    await writeFile(join(winApi, "Modules", "DaVinciResolveScript.py"), "");
    await writeFile(join(winDir, "Resolve.exe"), "");
    await writeFile(join(winDir, "fusionscript.dll"), "");
    const winResult = createWindowsAdapter().resolveConnectorPaths({
      UVMC_RESOLVE_EXE: join(winDir, "Resolve.exe"),
      UVMC_RESOLVE_SCRIPT_API: winApi,
    });
    assert.deepEqual(winResult.processEnvironment, {
      RESOLVE_SCRIPT_API: winApi,
      RESOLVE_SCRIPT_LIB: join(winDir, "fusionscript.dll"),
    });

    // macOS layout
    const macApp = join(root, "DaVinci Resolve.app", "Contents");
    const macApi = join(root, "mac-scripting");
    await mkdir(join(macApp, "MacOS"), { recursive: true });
    await mkdir(join(macApp, "Libraries", "Fusion"), { recursive: true });
    await mkdir(join(macApi, "Modules"), { recursive: true });
    await writeFile(join(macApi, "Modules", "DaVinciResolveScript.py"), "");
    await writeFile(join(macApp, "MacOS", "Resolve"), "");
    await writeFile(join(macApp, "Libraries", "Fusion", "fusionscript.so"), "");
    const macResult = createMacOSAdapter().resolveConnectorPaths({
      UVMC_RESOLVE_EXE: join(macApp, "MacOS", "Resolve"),
      UVMC_RESOLVE_SCRIPT_API: macApi,
    });
    assert.deepEqual(macResult.processEnvironment, {
      RESOLVE_SCRIPT_API: macApi,
      RESOLVE_SCRIPT_LIB: join(macApp, "Libraries", "Fusion", "fusionscript.so"),
    });

    // Linux layout
    const linuxBase = join(root, "opt-resolve");
    const linuxApi = join(root, "linux-scripting");
    await mkdir(join(linuxBase, "bin"), { recursive: true });
    await mkdir(join(linuxBase, "libs", "Fusion"), { recursive: true });
    await mkdir(join(linuxApi, "Modules"), { recursive: true });
    await writeFile(join(linuxApi, "Modules", "DaVinciResolveScript.py"), "");
    await writeFile(join(linuxBase, "bin", "resolve"), "");
    await writeFile(join(linuxBase, "libs", "Fusion", "fusionscript.so"), "");
    const linuxResult = createLinuxAdapter().resolveConnectorPaths({
      UVMC_RESOLVE_EXE: join(linuxBase, "bin", "resolve"),
      UVMC_RESOLVE_SCRIPT_API: linuxApi,
    });
    assert.deepEqual(linuxResult.processEnvironment, {
      RESOLVE_SCRIPT_API: linuxApi,
      RESOLVE_SCRIPT_LIB: join(linuxBase, "libs", "Fusion", "fusionscript.so"),
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
