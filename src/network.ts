import { fileURLToPath } from "node:url";

export const acquisitionEndpoints = Object.freeze({
  npm: "https://registry.npmjs.org/",
  python: "https://pypi.org/simple/",
  wheelFiles: "https://files.pythonhosted.org/",
  archives: "https://codeload.github.com/",
});

export const optionalMediaEndpoints = Object.freeze({
  ffmpegReleases: "https://github.com/BtbN/FFmpeg-Builds/releases/download/",
  githubReleaseAssets: [
    "https://github.com",
    "https://objects.githubusercontent.com",
    "https://release-assets.githubusercontent.com",
  ],
});

const nodeGuard = new URL("./network-runtime.js", import.meta.url).href;
const pythonGuard = fileURLToPath(new URL("../runtime/network_runtime.py", import.meta.url));

export function backendArguments(command: string, entry: string) {
  return command === process.execPath ? ["--import", nodeGuard, entry] : ["-I", pythonGuard, entry];
}

export function acquisitionEnvironment(env: NodeJS.ProcessEnv = process.env) {
  const inherited = new Set([
    "PATH", "SYSTEMROOT", "WINDIR", "COMSPEC", "PATHEXT", "TEMP", "TMP", "SYSTEMDRIVE",
    "HOME", "TMPDIR", "LANG", "LC_ALL", "XDG_DATA_HOME", "XDG_CACHE_HOME",
  ]);
  return Object.fromEntries(Object.entries(env).filter(([key]) => inherited.has(key.toUpperCase())));
}

export function verifyNpmLock(lock: { packages?: Record<string, { resolved?: string; integrity?: string }> }) {
  if (!lock.packages) throw new Error("Invalid npm dependency lock.");
  for (const [name, entry] of Object.entries(lock.packages)) {
    if (!name) continue;
    if (!entry.resolved || !entry.integrity) throw new Error("Unpinned npm package.");
    const url = new URL(entry.resolved);
    if (url.origin !== new URL(acquisitionEndpoints.npm).origin || url.username || url.password) {
      throw new Error("Npm artifact uses an unapproved acquisition endpoint.");
    }
  }
}
