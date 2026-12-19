import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { createWriteStream, existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { chmod, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { CORE_MODULES, OPTIONAL_COMPONENTS } from "./components.js";
import { optionalMediaEndpoints } from "./network.js";
import { getPlatformAdapter } from "./platform.js";

const run = promisify(execFile);
const manifestPath = fileURLToPath(new URL("../runtime/ffmpeg-manifest.json", import.meta.url));

export type FfmpegVariant = "lgpl" | "gpl";

export type FfmpegArtifactSpec = {
  filename: string;
  url: string;
  sha256: string;
  format: "zip" | "tar.xz";
  variant: FfmpegVariant;
  license: string;
};

export type FfmpegManifest = {
  schemaVersion: string;
  source: string;
  releaseTag: string;
  ffmpegVersion: string;
  checksumsFileUrl: string;
  variants: Record<FfmpegVariant, { license: string; description: string }>;
  artifacts: Record<string, FfmpegArtifactSpec>;
  macosGuidance: string;
};

export type FfmpegDetection = {
  found: boolean;
  source: "override" | "managed" | "system" | "none";
  ffmpegPath?: string;
  ffprobePath?: string;
  variant?: FfmpegVariant | "unknown";
  license?: string;
  version?: string;
  managedSha256?: string;
};

export type FfmpegVerificationReport = {
  installed: boolean;
  source: FfmpegDetection["source"];
  version?: string;
  license?: string;
  variant?: string;
  configuration?: string;
  encoders: string[];
  decoders: string[];
  hwaccels: string[];
  filters: { psnr: boolean; ssim: boolean; libvmaf: boolean; volumedetect: boolean };
  checksumVerified: boolean | null;
  reason: string;
};

export function loadFfmpegManifest(): FfmpegManifest {
  return JSON.parse(readFileSync(manifestPath, "utf8")) as FfmpegManifest;
}

export function managedFfmpegDir(env: NodeJS.ProcessEnv = process.env): string {
  return join(getPlatformAdapter().managedHomeDir(env), "components", "ffmpeg");
}

function binaryNames(platform: string = process.platform) {
  return platform === "win32"
    ? { ffmpeg: "ffmpeg.exe", ffprobe: "ffprobe.exe" }
    : { ffmpeg: "ffmpeg", ffprobe: "ffprobe" };
}

function isFile(path: string | undefined): path is string {
  return Boolean(path && isAbsolute(path) && statSync(path, { throwIfNoEntry: false })?.isFile());
}

async function sha256File(path: string): Promise<string> {
  const data = await readFile(path);
  return createHash("sha256").update(data).digest("hex");
}

async function locateOnPath(binary: string): Promise<string | undefined> {
  const cmd = process.platform === "win32" ? "where.exe" : "which";
  try {
    const { stdout } = await run(cmd, [binary], { timeout: 3000, windowsHide: true, encoding: "utf8" });
    const first = stdout.trim().split(/\r?\n/).find(Boolean)?.trim();
    return first && isFile(first) ? first : undefined;
  } catch {
    return undefined;
  }
}

async function readVersionLine(binary: string): Promise<string | undefined> {
  try {
    const { stdout } = await run(binary, ["-version"], { timeout: 4000, windowsHide: true, encoding: "utf8" });
    return stdout.split(/\r?\n/)[0]?.trim() || undefined;
  } catch {
    return undefined;
  }
}

export async function detectFfmpegInstallations(env: NodeJS.ProcessEnv = process.env): Promise<FfmpegDetection> {
  // 1. Explicit operator overrides
  if (env.UVMC_FFMPEG_PATH || env.UVMC_FFPROBE_PATH) {
    if (isFile(env.UVMC_FFMPEG_PATH) && isFile(env.UVMC_FFPROBE_PATH)) {
      const version = await readVersionLine(env.UVMC_FFMPEG_PATH);
      if (version) {
        return {
          found: true,
          source: "override",
          ffmpegPath: env.UVMC_FFMPEG_PATH,
          ffprobePath: env.UVMC_FFPROBE_PATH,
          variant: "unknown",
          version,
        };
      }
    }
  }

  // 2. Managed installation
  const dir = managedFfmpegDir(env);
  const names = binaryNames();
  const managedFfmpeg = join(dir, "bin", names.ffmpeg);
  const managedFfprobe = join(dir, "bin", names.ffprobe);
  if (isFile(managedFfmpeg) && isFile(managedFfprobe)) {
    const version = await readVersionLine(managedFfmpeg);
    if (version) {
      let meta: { variant?: FfmpegVariant; license?: string; sha256?: string } = {};
      const metaPath = join(dir, "metadata.json");
      if (existsSync(metaPath)) {
        try { meta = JSON.parse(readFileSync(metaPath, "utf8")); } catch { /* ignore */ }
      }
      return {
        found: true,
        source: "managed",
        ffmpegPath: managedFfmpeg,
        ffprobePath: managedFfprobe,
        variant: meta.variant ?? "unknown",
        license: meta.license,
        managedSha256: meta.sha256,
        version,
      };
    }
  }

  // 3. Existing system PATH binaries
  const [sysFfmpeg, sysFfprobe] = await Promise.all([
    locateOnPath(names.ffmpeg),
    locateOnPath(names.ffprobe),
  ]);
  if (sysFfmpeg && sysFfprobe) {
    const version = await readVersionLine(sysFfmpeg);
    if (version) {
      return {
        found: true,
        source: "system",
        ffmpegPath: sysFfmpeg,
        ffprobePath: sysFfprobe,
        variant: "unknown",
        version,
      };
    }
  }

  return { found: false, source: "none" };
}

export async function listManagedComponents(env: NodeJS.ProcessEnv = process.env) {
  const ffmpeg = await detectFfmpegInstallations(env);
  const manifest = loadFfmpegManifest();
  return {
    architecture: "package-first-modular",
    corePackageIncludesCommercialEditors: false,
    corePackageIncludesResearchRepos: false,
    corePackageIncludesLargeModels: false,
    corePackageIncludesFfmpegBinaries: false,
    coreModules: CORE_MODULES,
    optionalComponents: OPTIONAL_COMPONENTS.map(comp => {
      if (comp.id !== "media-processing-utilities") return comp;
      return {
        ...comp,
        integrityVerified: true,
        versionPinned: true,
        licenseValidated: true,
        repairSupported: true,
        removalSupported: true,
        status: {
          installed: ffmpeg.found,
          source: ffmpeg.source,
          variant: ffmpeg.variant ?? null,
          license: ffmpeg.license ?? null,
          version: ffmpeg.version ?? null,
          pinnedReleaseTag: manifest.releaseTag,
          pinnedVersion: manifest.ffmpegVersion,
        },
      };
    }),
  };
}

function isApprovedDownloadUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password) return false;
    return optionalMediaEndpoints.githubReleaseAssets.some(origin => parsed.origin === origin);
  } catch {
    return false;
  }
}

async function downloadApprovedArtifact(url: string, destination: string): Promise<void> {
  if (!isApprovedDownloadUrl(url)) {
    throw new Error("FFmpeg download URL is outside the approved release origins.");
  }
  const res = await fetch(url, { redirect: "follow" });
  if (!res.ok) {
    throw new Error(`FFmpeg download failed with HTTP ${res.status}.`);
  }
  if (!isApprovedDownloadUrl(res.url)) {
    throw new Error("FFmpeg download redirected to an unapproved origin.");
  }
  if (!res.body) throw new Error("Empty FFmpeg download response.");
  await pipeline(Readable.fromWeb(res.body as unknown as import("node:stream/web").ReadableStream), createWriteStream(destination, { flags: "wx", mode: 0o600 }));
}

const safeZipExtractScript = `
import pathlib, stat, sys, zipfile
archive_path, out_dir = sys.argv[1], pathlib.Path(sys.argv[2])
target_names = {"ffmpeg", "ffmpeg.exe", "ffprobe", "ffprobe.exe"}
with zipfile.ZipFile(archive_path) as zf:
    for info in zf.infolist():
        if info.is_dir():
            continue
        p = pathlib.PurePosixPath(info.filename)
        if p.is_absolute() or any(part in {"..", "."} or ":" in part or chr(92) in part for part in p.parts):
            raise ValueError("Unsafe zip archive path")
        if stat.S_ISLNK(info.external_attr >> 16):
            raise ValueError("Unsafe zip symlink")
        base = p.name.lower()
        if base in target_names and (len(p.parts) >= 2 and p.parts[-2].lower() == "bin" or len(p.parts) == 1):
            dest = out_dir / "bin" / p.name
        elif base.startswith("license") or base.startswith("readme"):
            dest = out_dir / "licenses" / p.name
        else:
            continue
        dest.parent.mkdir(parents=True, exist_ok=True)
        with dest.open("wb") as handle:
            handle.write(zf.read(info))
`;

async function findPythonForZip(): Promise<{ command: string; prefixArgs: string[] }> {
  const adapter = getPlatformAdapter();
  for (const candidate of adapter.pythonLaunchCandidates(process.arch)) {
    try {
      await run(candidate.command, [...candidate.prefixArgs, "--version"], { timeout: 4000, windowsHide: true });
      return candidate;
    } catch {
      continue;
    }
  }
  throw new Error("Python 3 is required for safe ZIP extraction of FFmpeg archives.");
}

async function extractSafeZip(archivePath: string, stagingDir: string): Promise<void> {
  const py = await findPythonForZip();
  await run(py.command, [...py.prefixArgs, "-c", safeZipExtractScript, archivePath, stagingDir], {
    timeout: 60000,
    windowsHide: true,
  });
}

async function extractSafeTarXz(archivePath: string, stagingDir: string): Promise<void> {
  const { stdout } = await run("tar", ["-tJf", archivePath], {
    timeout: 30000,
    maxBuffer: 8 * 1024 * 1024,
    windowsHide: true,
  });
  const selectedMembers: string[] = [];
  for (const line of stdout.split(/\r?\n/).filter(Boolean)) {
    if (line.startsWith("/") || line.includes("..") || line.includes("\\")) {
      throw new Error("Unsafe tar.xz archive path.");
    }
    const lower = line.toLowerCase();
    const parts = line.split("/");
    const base = parts[parts.length - 1].toLowerCase();
    if ((base === "ffmpeg" || base === "ffprobe") && parts.length >= 2 && parts[parts.length - 2].toLowerCase() === "bin") {
      selectedMembers.push(line);
    } else if (base.startsWith("license") || base.startsWith("readme") || lower.endsWith("/license.txt")) {
      selectedMembers.push(line);
    }
  }
  if (!selectedMembers.length) throw new Error("Archive contained no expected FFmpeg binaries.");
  await run("tar", ["-xJf", archivePath, "--no-same-owner", "--no-same-permissions", "-C", stagingDir, ...selectedMembers], {
    timeout: 60000,
    windowsHide: true,
  });
  // Flatten nested <archive-root>/bin/{ffmpeg,ffprobe} into stagingDir/bin/.
  const binDir = join(stagingDir, "bin");
  await mkdir(binDir, { recursive: true });
  for (const member of selectedMembers) {
    const parts = member.split("/");
    const base = parts[parts.length - 1];
    if (base === "ffmpeg" || base === "ffprobe") {
      const src = join(stagingDir, ...parts);
      if (existsSync(src) && src !== join(binDir, base)) {
        await rename(src, join(binDir, base));
      }
    }
  }
}

async function renameWithRetry(from: string, to: string, retries = 8, delayMs = 350): Promise<void> {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      await rename(from, to);
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if ((code === "EPERM" || code === "EBUSY" || code === "EACCES") && attempt < retries) {
        await new Promise(resolve => setTimeout(resolve, delayMs));
        continue;
      }
      throw error;
    }
  }
}

export async function installFfmpeg(options: {
  variant?: FfmpegVariant;
  archivePath?: string;
  expectedSha256?: string;
  force?: boolean;
  env?: NodeJS.ProcessEnv;
} = {}) {
  const env = options.env ?? process.env;
  const variant: FfmpegVariant = options.variant ?? "lgpl";
  if (variant !== "lgpl" && variant !== "gpl") {
    throw new Error("FFmpeg variant must be 'lgpl' or 'gpl'.");
  }

  if (!options.force && !options.archivePath) {
    const existing = await detectFfmpegInstallations(env);
    if (existing.found) {
      return {
        installed: true,
        changed: false,
        reusedExisting: true,
        source: existing.source,
        version: existing.version,
        variant: existing.variant,
        license: existing.license,
      };
    }
  }

  const manifest = loadFfmpegManifest();
  const artifactKey = `${process.platform}-${process.arch}-${variant}`;
  const spec = manifest.artifacts[artifactKey];

  let archiveToExtract: string;
  let expectedSha: string;
  let format: "zip" | "tar.xz";
  let sourceLabel: string;
  let license: string;
  let tempDownloadDir: string | undefined;

  if (options.archivePath) {
    if (!isAbsolute(options.archivePath) || !existsSync(options.archivePath)) {
      throw new Error("Offline FFmpeg archive path must be an existing absolute file.");
    }
    archiveToExtract = options.archivePath;
    expectedSha = (options.expectedSha256 ?? spec?.sha256 ?? "").toLowerCase();
    if (!/^[a-f0-9]{64}$/.test(expectedSha)) {
      throw new Error("A valid 64-hex --sha256 checksum is required for offline FFmpeg archives.");
    }
    format = archiveToExtract.toLowerCase().endsWith(".tar.xz") ? "tar.xz" : "zip";
    sourceLabel = "offline-archive";
    license = manifest.variants[variant].license;
  } else {
    if (!spec) {
      throw new Error(
        process.platform === "darwin"
          ? manifest.macosGuidance
          : `No pinned FFmpeg build is available for ${process.platform} ${process.arch} (${variant}).`,
      );
    }
    tempDownloadDir = join(getPlatformAdapter().managedHomeDir(env), "components", `.ffmpeg-dl-${randomUUID()}`);
    await mkdir(tempDownloadDir, { recursive: true, mode: 0o700 });
    archiveToExtract = join(tempDownloadDir, spec.filename);
    await downloadApprovedArtifact(spec.url, archiveToExtract);
    expectedSha = spec.sha256.toLowerCase();
    format = spec.format;
    sourceLabel = spec.url;
    license = spec.license;
  }

  const actualSha = await sha256File(archiveToExtract);
  if (actualSha !== expectedSha) {
    if (tempDownloadDir) await rm(tempDownloadDir, { recursive: true, force: true });
    throw new Error("FFmpeg archive SHA-256 checksum verification failed.");
  }

  const parent = join(getPlatformAdapter().managedHomeDir(env), "components");
  await mkdir(parent, { recursive: true, mode: 0o700 });
  const staging = join(parent, `.ffmpeg-stage-${randomUUID()}`);
  const target = managedFfmpegDir(env);
  await mkdir(staging, { recursive: true, mode: 0o700 });

  let committed = false;
  try {
    if (format === "zip") {
      await extractSafeZip(archiveToExtract, staging);
    } else {
      await extractSafeTarXz(archiveToExtract, staging);
    }

    const names = binaryNames();
    const stagedFfmpeg = join(staging, "bin", names.ffmpeg);
    const stagedFfprobe = join(staging, "bin", names.ffprobe);
    if (!existsSync(stagedFfmpeg) || !existsSync(stagedFfprobe)) {
      throw new Error("Extracted FFmpeg archive is missing ffmpeg or ffprobe binary.");
    }
    if (process.platform !== "win32") {
      await chmod(stagedFfmpeg, 0o755);
      await chmod(stagedFfprobe, 0o755);
    }

    const version = await readVersionLine(stagedFfmpeg);
    const probeVersion = await readVersionLine(stagedFfprobe);
    if (!version || !probeVersion) {
      throw new Error("Extracted FFmpeg or FFprobe binary failed verification.");
    }

    const [ffmpegBinSha, ffprobeBinSha] = await Promise.all([
      sha256File(stagedFfmpeg),
      sha256File(stagedFfprobe),
    ]);
    await writeFile(
      join(staging, "metadata.json"),
      JSON.stringify({
        releaseTag: manifest.releaseTag,
        ffmpegVersion: manifest.ffmpegVersion,
        versionLine: version,
        variant,
        license,
        source: sourceLabel,
        sha256: actualSha,
        binariesSha256: {
          [names.ffmpeg]: ffmpegBinSha,
          [names.ffprobe]: ffprobeBinSha,
        },
        installedAt: new Date().toISOString(),
      }, null, 2) + "\n",
      { mode: 0o600 },
    );

    const backup = existsSync(target) ? join(parent, `.ffmpeg-old-${randomUUID()}`) : undefined;
    if (backup) await renameWithRetry(target, backup);
    try {
      await renameWithRetry(staging, target);
      committed = true;
    } catch (error) {
      if (backup && existsSync(backup)) await renameWithRetry(backup, target);
      throw error;
    }
    if (backup) await rm(backup, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });

    return {
      installed: true,
      changed: true,
      reusedExisting: false,
      source: "managed" as const,
      releaseTag: manifest.releaseTag,
      version,
      variant,
      license,
      archiveSha256: actualSha,
    };
  } finally {
    if (tempDownloadDir) await rm(tempDownloadDir, { recursive: true, force: true });
    if (!committed && existsSync(staging)) await rm(staging, { recursive: true, force: true });
  }
}

export async function verifyFfmpeg(env: NodeJS.ProcessEnv = process.env): Promise<FfmpegVerificationReport> {
  const detection = await detectFfmpegInstallations(env);
  if (!detection.found || !detection.ffmpegPath || !detection.ffprobePath) {
    return {
      installed: false,
      source: "none",
      encoders: [],
      decoders: [],
      hwaccels: [],
      filters: { psnr: false, ssim: false, libvmaf: false, volumedetect: false },
      checksumVerified: null,
      reason: "Optional FFmpeg/FFprobe is not installed.",
    };
  }

  let checksumVerified: boolean | null = null;
  if (detection.source === "managed") {
    const metaPath = join(managedFfmpegDir(env), "metadata.json");
    if (existsSync(metaPath)) {
      try {
        const meta = JSON.parse(await readFile(metaPath, "utf8")) as { binariesSha256?: Record<string, string> };
        const names = binaryNames();
        if (meta.binariesSha256?.[names.ffmpeg] && meta.binariesSha256?.[names.ffprobe]) {
          const [fSha, pSha] = await Promise.all([
            sha256File(detection.ffmpegPath),
            sha256File(detection.ffprobePath),
          ]);
          checksumVerified =
            fSha === meta.binariesSha256[names.ffmpeg] &&
            pSha === meta.binariesSha256[names.ffprobe];
        }
      } catch {
        checksumVerified = false;
      }
    }
  }

  const [verOut, encOut, decOut, accelOut, filterOut] = await Promise.all([
    run(detection.ffmpegPath, ["-version"], { timeout: 5000, windowsHide: true, encoding: "utf8" }),
    run(detection.ffmpegPath, ["-hide_banner", "-encoders"], { timeout: 5000, windowsHide: true, encoding: "utf8" }),
    run(detection.ffmpegPath, ["-hide_banner", "-decoders"], { timeout: 5000, windowsHide: true, encoding: "utf8" }),
    run(detection.ffmpegPath, ["-hide_banner", "-hwaccels"], { timeout: 5000, windowsHide: true, encoding: "utf8" }),
    run(detection.ffmpegPath, ["-hide_banner", "-filters"], { timeout: 5000, windowsHide: true, encoding: "utf8" }),
  ]);

  const parseList = (text: string) => {
    const out: string[] = [];
    for (const line of text.split(/\r?\n/)) {
      const m = line.match(/^\s*[VAS.][F.][S.][X.][B.][D.]\s+([a-z0-9_]+)\s/i);
      if (m) out.push(m[1].toLowerCase());
    }
    return out;
  };
  const hwaccels = accelOut.stdout
    .split(/\r?\n/)
    .map(line => line.trim().toLowerCase())
    .filter(line => line && !line.startsWith("hardware"));
  const configLine = verOut.stdout.split(/\r?\n/).find(l => l.startsWith("configuration:"));
  const licenseMatch = configLine?.includes("--enable-gpl")
    ? "GPL-compatible build (--enable-gpl)"
    : "LGPL-compatible build";

  return {
    installed: true,
    source: detection.source,
    version: verOut.stdout.split(/\r?\n/)[0]?.trim(),
    license: detection.license ?? licenseMatch,
    variant: detection.variant,
    configuration: configLine,
    encoders: parseList(encOut.stdout),
    decoders: parseList(decOut.stdout),
    hwaccels,
    filters: {
      psnr: /\bpsnr\b/i.test(filterOut.stdout),
      ssim: /\bssim\b/i.test(filterOut.stdout),
      libvmaf: /\blibvmaf\b/i.test(filterOut.stdout),
      volumedetect: /\bvolumedetect\b/i.test(filterOut.stdout),
    },
    checksumVerified,
    reason: "FFmpeg and FFprobe executed and passed verification.",
  };
}

export async function removeFfmpeg(env: NodeJS.ProcessEnv = process.env): Promise<{ removed: boolean }> {
  const target = managedFfmpegDir(env);
  if (!existsSync(target)) return { removed: false };
  const baseReal = realpathSync(getPlatformAdapter().managedHomeDir(env));
  const targetReal = realpathSync(target);
  const rel = relative(baseReal, targetReal).replace(/\\/g, "/");
  if (rel !== "components/ffmpeg") {
    throw new Error("Managed FFmpeg path resolved outside expected directory.");
  }
  await rm(targetReal, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  return { removed: true };
}
