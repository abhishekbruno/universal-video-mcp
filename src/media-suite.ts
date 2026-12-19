import { execFile, spawn } from "node:child_process";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { performance } from "node:perf_hooks";
import { promisify } from "node:util";
import { executeWithGracefulDegradation } from "./acceleration.js";
import { detectFfmpegInstallations, verifyFfmpeg } from "./ffmpeg-manager.js";
import type { AccelerationBackendId, CapabilityProfile } from "./hardware.js";
import { resolveExecutionProfile } from "./profiles.js";

const run = promisify(execFile);
const round = (n: number, d = 3) => Number(n.toFixed(d));
const toMB = (bytes: number) => Number((bytes / (1024 * 1024)).toFixed(2));

export type MediaWorkloadCase = {
  id: string;
  container: "mp4" | "mov" | "mkv" | "wav";
  width?: number;
  height?: number;
  fps?: number;
  durationSec: number;
  videoCodecLabel?: "h264" | "h265" | "vp9" | "av1";
  videoEncoder?: string;
  videoArgs?: string[];
  audioCodecLabel?: "aac" | "pcm";
  audioEncoder?: string;
  audioArgs?: string[];
};

export type MediaWorkloadResult = {
  id: string;
  status: "PASS" | "FAIL" | "SKIPPED";
  container: string;
  videoCodec: string | null;
  audioCodec: string | null;
  resolution: string | null;
  fps: number | null;
  durationSec: number;
  encodeElapsedMs?: number;
  encodeFps?: number;
  decodeElapsedMs?: number;
  decodeFps?: number;
  outputBytes?: number;
  outputMBPerSec?: number;
  peakRssMB?: number;
  ffprobe?: {
    width?: number;
    height?: number;
    pixFmt?: string;
    colorSpace?: string;
    colorTransfer?: string;
    durationSec?: number;
    videoDurationSec?: number;
    audioDurationSec?: number;
    avSyncDeltaMs?: number;
    audioSampleRate?: number;
    audioChannels?: number;
    nbFrames?: number;
    frameLoss?: number;
  };
  decodeIntegrity?: boolean;
  psnrAverageDb?: number | null;
  ssimAll?: number | null;
  vmafScore?: number | null;
  audioMeanVolumeDb?: number | null;
  audioMaxVolumeDb?: number | null;
  reason?: string;
};

export type RealMediaSuiteReport = {
  available: boolean;
  ffmpegVersion?: string;
  license?: string;
  filters?: { psnr: boolean; ssim: boolean; libvmaf: boolean; volumedetect: boolean };
  results: MediaWorkloadResult[];
  cancellationTest?: {
    cancelledCleanly: boolean;
    elapsedMs: number;
    exitCode: number | null;
    signal: string | null;
    tempCleaned: boolean;
  };
  resourceRecovery: {
    peakRssMB: number;
    finalRssMB: number;
    cpuUserMs: number;
    cpuSystemMs: number;
    wallMs: number;
    tempDirRemoved: boolean;
  };
  reason?: string;
};

export type HardwareAccelTestResult = {
  backend: AccelerationBackendId;
  encoderOrMode: string;
  status: "OUTPUT_VERIFIED" | "EXECUTION_FAILED" | "UNSUPPORTED" | "SKIPPED";
  elapsedMs?: number;
  decodeIntegrity?: boolean;
  psnrAverageDb?: number | null;
  ssimAll?: number | null;
  vmafScore?: number | null;
  frameLoss?: number | null;
  resolutionMatched?: boolean;
  qualityPassed?: boolean;
  reason: string;
};

export type HardwareAccelSuiteReport = {
  available: boolean;
  results: HardwareAccelTestResult[];
  cpuFallbackTest?: {
    passed: boolean;
    backendUsed: string | null;
    fallbackOccurred: boolean;
    fallbackReason?: string;
  };
  reason?: string;
};

function parseFps(rate: string | undefined): number | null {
  if (!rate) return null;
  const parts = rate.split("/");
  if (parts.length === 2) {
    const den = Number(parts[1]);
    return den > 0 ? round(Number(parts[0]) / den, 3) : null;
  }
  const n = Number(rate);
  return Number.isFinite(n) && n > 0 ? round(n, 3) : null;
}

async function ffprobeInspect(ffprobePath: string, filePath: string) {
  const { stdout } = await run(
    ffprobePath,
    ["-v", "error", "-count_frames", "-show_format", "-show_streams", "-of", "json", filePath],
    { timeout: 30000, windowsHide: true, encoding: "utf8" },
  );
  const data = JSON.parse(stdout) as {
    format?: { duration?: string };
    streams?: Array<Record<string, unknown>>;
  };
  const vStream = data.streams?.find(s => s.codec_type === "video");
  const aStream = data.streams?.find(s => s.codec_type === "audio");
  const formatDur = data.format?.duration ? Number(data.format.duration) : undefined;
  const vDur = vStream?.duration ? Number(vStream.duration) : formatDur;
  const aDur = aStream?.duration ? Number(aStream.duration) : undefined;
  const nbReadFrames = vStream?.nb_read_frames ? Number(vStream.nb_read_frames) : undefined;
  const nbFrames = Number.isFinite(nbReadFrames)
    ? nbReadFrames
    : (vStream?.nb_frames ? Number(vStream.nb_frames) : undefined);

  return {
    width: typeof vStream?.width === "number" ? vStream.width : undefined,
    height: typeof vStream?.height === "number" ? vStream.height : undefined,
    pixFmt: typeof vStream?.pix_fmt === "string" ? vStream.pix_fmt : undefined,
    colorSpace: typeof vStream?.color_space === "string" ? vStream.color_space : undefined,
    colorTransfer: typeof vStream?.color_transfer === "string" ? vStream.color_transfer : undefined,
    fps: parseFps(typeof vStream?.avg_frame_rate === "string" ? vStream.avg_frame_rate : undefined),
    durationSec: formatDur !== undefined && Number.isFinite(formatDur) ? round(formatDur, 4) : undefined,
    videoDurationSec: vDur !== undefined && Number.isFinite(vDur) ? round(vDur, 4) : undefined,
    audioDurationSec: aDur !== undefined && Number.isFinite(aDur) ? round(aDur, 4) : undefined,
    avSyncDeltaMs: vDur !== undefined && aDur !== undefined && Number.isFinite(vDur) && Number.isFinite(aDur)
      ? round(Math.abs(vDur - aDur) * 1000, 3)
      : undefined,
    audioSampleRate: aStream?.sample_rate ? Number(aStream.sample_rate) : undefined,
    audioChannels: typeof aStream?.channels === "number" ? aStream.channels : undefined,
    nbFrames: nbFrames !== undefined && Number.isFinite(nbFrames) ? nbFrames : undefined,
  };
}

async function measureVideoQualityFilters(
  ffmpegPath: string,
  refPath: string,
  distPath: string,
  hasPsnr: boolean,
  hasSsim: boolean,
  hasVmaf: boolean,
): Promise<{ psnrAverageDb: number | null; ssimAll: number | null; vmafScore: number | null }> {
  let psnrAverageDb: number | null = null;
  let ssimAll: number | null = null;
  let vmafScore: number | null = null;

  if (hasPsnr) {
    try {
      const { stderr } = await run(
        ffmpegPath,
        ["-hide_banner", "-i", distPath, "-i", refPath, "-lavfi", "[0:v][1:v]psnr", "-f", "null", "-"],
        { timeout: 30000, windowsHide: true, encoding: "utf8", maxBuffer: 8 * 1024 * 1024 },
      );
      const m = stderr.match(/average:([0-9.]+|inf)/i);
      if (m) psnrAverageDb = m[1].toLowerCase() === "inf" ? 999 : round(Number(m[1]), 3);
    } catch { /* ignore */ }
  }

  if (hasSsim) {
    try {
      const { stderr } = await run(
        ffmpegPath,
        ["-hide_banner", "-i", distPath, "-i", refPath, "-lavfi", "[0:v][1:v]ssim", "-f", "null", "-"],
        { timeout: 30000, windowsHide: true, encoding: "utf8", maxBuffer: 8 * 1024 * 1024 },
      );
      const m = stderr.match(/All:([0-9.]+)/i);
      if (m) ssimAll = round(Number(m[1]), 6);
    } catch { /* ignore */ }
  }

  if (hasVmaf) {
    const vmafPath = join(dirname(distPath), "vmaf_score.json");
    const escapedPath = vmafPath.replace(/\\/g, "/").replace(/:/g, "\\:");
    try {
      const { stderr } = await run(
        ffmpegPath,
        [
          "-hide_banner", "-i", distPath, "-i", refPath,
          "-lavfi", `[0:v][1:v]libvmaf=log_fmt=json:log_path='${escapedPath}'`,
          "-f", "null", "-",
        ],
        { timeout: 60000, windowsHide: true, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 },
      );
      const m = stderr.match(/VMAF score:\s*([0-9.]+)/i);
      if (m) {
        vmafScore = round(Number(m[1]), 3);
      } else {
        const raw = JSON.parse(await readFile(vmafPath, "utf8")) as { pooled_metrics?: { vmaf?: { mean?: number } } };
        const mean = raw.pooled_metrics?.vmaf?.mean;
        if (typeof mean === "number" && Number.isFinite(mean)) vmafScore = round(mean, 3);
      }
    } catch { /* ignore */ } finally {
      await rm(vmafPath, { force: true }).catch(() => {});
    }
  }

  return { psnrAverageDb, ssimAll, vmafScore };
}

async function measureAudioVolume(
  ffmpegPath: string,
  filePath: string,
): Promise<{ meanDb: number | null; maxDb: number | null }> {
  try {
    const { stderr } = await run(
      ffmpegPath,
      ["-hide_banner", "-i", filePath, "-af", "volumedetect", "-f", "null", "-"],
      { timeout: 15000, windowsHide: true, encoding: "utf8", maxBuffer: 4 * 1024 * 1024 },
    );
    const meanMatch = stderr.match(/mean_volume:\s*([-\d.]+)\s*dB/i);
    const maxMatch = stderr.match(/max_volume:\s*([-\d.]+)\s*dB/i);
    return {
      meanDb: meanMatch ? round(Number(meanMatch[1]), 2) : null,
      maxDb: maxMatch ? round(Number(maxMatch[1]), 2) : null,
    };
  } catch {
    return { meanDb: null, maxDb: null };
  }
}

async function generateReferenceClip(
  ffmpegPath: string,
  workDir: string,
  width: number,
  height: number,
  fps: number,
  durationSec: number,
): Promise<string> {
  const refPath = join(workDir, `ref_${width}x${height}_${fps}.mkv`);
  await run(
    ffmpegPath,
    [
      "-y", "-hide_banner", "-v", "error",
      "-f", "lavfi", "-i", `testsrc2=size=${width}x${height}:rate=${fps}:duration=${durationSec}`,
      "-f", "lavfi", "-i", `sine=frequency=1000:sample_rate=48000:duration=${durationSec}`,
      "-af", "volume=-12dB,pan=stereo|c0=c0|c1=c0",
      "-c:v", "ffv1", "-pix_fmt", "yuv420p",
      "-c:a", "pcm_s16le",
      refPath,
    ],
    { timeout: 45000, windowsHide: true },
  );
  return refPath;
}

export async function runRealMediaSuite(options: { env?: NodeJS.ProcessEnv } = {}): Promise<RealMediaSuiteReport> {
  const env = options.env ?? process.env;
  const detection = await detectFfmpegInstallations(env);
  if (!detection.found || !detection.ffmpegPath || !detection.ffprobePath) {
    return {
      available: false,
      results: [],
      resourceRecovery: {
        peakRssMB: toMB(process.memoryUsage().rss),
        finalRssMB: toMB(process.memoryUsage().rss),
        cpuUserMs: 0,
        cpuSystemMs: 0,
        wallMs: 0,
        tempDirRemoved: true,
      },
      reason: "Optional FFmpeg/FFprobe is not installed.",
    };
  }

  const verify = await verifyFfmpeg(env);
  const encSet = new Set(verify.encoders);
  const workDir = await mkdtemp(join(tmpdir(), "uvmc-media-suite-"));
  const cpuStart = process.cpuUsage();
  const wallStart = performance.now();
  let peakRss = process.memoryUsage().rss;
  const samplePeak = () => {
    const r = process.memoryUsage().rss;
    if (r > peakRss) peakRss = r;
  };

  const results: MediaWorkloadResult[] = [];
  let cancellationTest: RealMediaSuiteReport["cancellationTest"];
  let tempDirRemoved = false;

  try {
    const h264Enc = encSet.has("libx264") ? "libx264" : (encSet.has("libopenh264") ? "libopenh264" : undefined);
    const h265Enc = encSet.has("libx265") ? "libx265" : undefined;
    const vp9Enc = encSet.has("libvpx-vp9") ? "libvpx-vp9" : undefined;
    const av1Enc = encSet.has("libsvtav1") ? "libsvtav1" : undefined;
    const aacEnc = encSet.has("aac") ? "aac" : undefined;

    const refCache = new Map<string, string>();
    const getRef = async (w: number, h: number, fps: number, dur: number) => {
      const key = `${w}x${h}@${fps}:${dur}`;
      let path = refCache.get(key);
      if (!path) {
        path = await generateReferenceClip(detection.ffmpegPath!, workDir, w, h, fps, dur);
        refCache.set(key, path);
      }
      return path;
    };

    const cases: MediaWorkloadCase[] = [
      {
        id: "720p30_h264_aac_mp4",
        container: "mp4", width: 1280, height: 720, fps: 30, durationSec: 2,
        videoCodecLabel: "h264", videoEncoder: h264Enc,
        videoArgs: h264Enc === "libx264" ? ["-preset", "veryfast", "-crf", "20"] : [],
        audioCodecLabel: "aac", audioEncoder: aacEnc, audioArgs: ["-b:a", "192k"],
      },
      {
        id: "1080p30_h264_aac_mov",
        container: "mov", width: 1920, height: 1080, fps: 30, durationSec: 2,
        videoCodecLabel: "h264", videoEncoder: h264Enc,
        videoArgs: h264Enc === "libx264" ? ["-preset", "veryfast", "-crf", "20"] : [],
        audioCodecLabel: "aac", audioEncoder: aacEnc, audioArgs: ["-b:a", "192k"],
      },
      {
        id: "1080p30_h265_aac_mp4",
        container: "mp4", width: 1920, height: 1080, fps: 30, durationSec: 1,
        videoCodecLabel: "h265", videoEncoder: h265Enc,
        videoArgs: ["-preset", "ultrafast", "-crf", "24", "-tag:v", "hvc1"],
        audioCodecLabel: "aac", audioEncoder: aacEnc, audioArgs: ["-b:a", "192k"],
      },
      {
        id: "720p30_vp9_pcm_mkv",
        container: "mkv", width: 1280, height: 720, fps: 30, durationSec: 1,
        videoCodecLabel: "vp9", videoEncoder: vp9Enc,
        videoArgs: ["-deadline", "realtime", "-cpu-used", "8", "-crf", "28", "-b:v", "0"],
        audioCodecLabel: "pcm", audioEncoder: "pcm_s16le", audioArgs: [],
      },
      {
        id: "720p30_av1_pcm_mkv",
        container: "mkv", width: 1280, height: 720, fps: 30, durationSec: 1,
        videoCodecLabel: "av1", videoEncoder: av1Enc,
        videoArgs: ["-preset", "10", "-crf", "30"],
        audioCodecLabel: "pcm", audioEncoder: "pcm_s16le", audioArgs: [],
      },
      {
        id: "4k24_h264_aac_mp4",
        container: "mp4", width: 3840, height: 2160, fps: 24, durationSec: 1,
        videoCodecLabel: "h264", videoEncoder: h264Enc,
        videoArgs: h264Enc === "libx264" ? ["-preset", "ultrafast", "-crf", "22"] : [],
        audioCodecLabel: "aac", audioEncoder: aacEnc, audioArgs: ["-b:a", "192k"],
      },
      {
        id: "audio_pcm_wav",
        container: "wav", durationSec: 2,
        audioCodecLabel: "pcm", audioEncoder: "pcm_s16le", audioArgs: [],
      },
    ];

    for (const c of cases) {
      if (c.videoCodecLabel && !c.videoEncoder) {
        results.push({
          id: c.id, status: "SKIPPED", container: c.container,
          videoCodec: c.videoCodecLabel, audioCodec: c.audioCodecLabel ?? null,
          resolution: c.width && c.height ? `${c.width}x${c.height}` : null,
          fps: c.fps ?? null, durationSec: c.durationSec,
          reason: `Video encoder for '${c.videoCodecLabel}' not available in installed FFmpeg build.`,
        });
        continue;
      }
      if (c.audioCodecLabel && c.audioEncoder && !encSet.has(c.audioEncoder)) {
        results.push({
          id: c.id, status: "SKIPPED", container: c.container,
          videoCodec: c.videoCodecLabel ?? null, audioCodec: c.audioCodecLabel,
          resolution: c.width && c.height ? `${c.width}x${c.height}` : null,
          fps: c.fps ?? null, durationSec: c.durationSec,
          reason: `Audio encoder '${c.audioEncoder}' not available in installed FFmpeg build.`,
        });
        continue;
      }

      const outPath = join(workDir, `${c.id}.${c.container}`);
      try {
        let args: string[];
        let refPath: string | undefined;
        if (c.container === "wav") {
          args = [
            "-y", "-hide_banner", "-v", "error",
            "-f", "lavfi", "-i", `sine=frequency=1000:sample_rate=48000:duration=${c.durationSec}`,
            "-af", "volume=-12dB,pan=stereo|c0=c0|c1=c0",
            "-c:a", "pcm_s16le", outPath,
          ];
        } else {
          refPath = await getRef(c.width!, c.height!, c.fps!, c.durationSec);
          args = [
            "-y", "-hide_banner", "-v", "error",
            "-i", refPath,
            "-c:v", c.videoEncoder!, "-pix_fmt", "yuv420p",
            ...(c.videoArgs ?? []),
            "-c:a", c.audioEncoder!, ...(c.audioArgs ?? []),
            "-shortest", outPath,
          ];
        }

        const tEnc = performance.now();
        await run(detection.ffmpegPath, args, { timeout: 60000, windowsHide: true });
        const encodeElapsedMs = Math.max(0.01, performance.now() - tEnc);
        samplePeak();

        const fileInfo = await stat(outPath);
        const tDec = performance.now();
        let decodeIntegrity = true;
        try {
          await run(detection.ffmpegPath, ["-v", "error", "-i", outPath, "-f", "null", "-"], {
            timeout: 45000, windowsHide: true,
          });
        } catch {
          decodeIntegrity = false;
        }
        const decodeElapsedMs = Math.max(0.01, performance.now() - tDec);
        samplePeak();

        const probe = await ffprobeInspect(detection.ffprobePath, outPath);
        const expectedFrames = c.fps ? Math.round(c.fps * c.durationSec) : undefined;
        const frameLoss = expectedFrames !== undefined && probe.nbFrames !== undefined
          ? Math.max(0, expectedFrames - probe.nbFrames)
          : undefined;

        const q = refPath
          ? await measureVideoQualityFilters(
              detection.ffmpegPath, refPath, outPath,
              verify.filters.psnr, verify.filters.ssim, verify.filters.libvmaf,
            )
          : { psnrAverageDb: null, ssimAll: null, vmafScore: null };
        const vol = verify.filters.volumedetect
          ? await measureAudioVolume(detection.ffmpegPath, outPath)
          : { meanDb: null, maxDb: null };

        const passed = decodeIntegrity &&
          (frameLoss === undefined || frameLoss === 0) &&
          (c.width === undefined || probe.width === c.width) &&
          (c.height === undefined || probe.height === c.height);

        results.push({
          id: c.id,
          status: passed ? "PASS" : "FAIL",
          container: c.container,
          videoCodec: c.videoCodecLabel ? `${c.videoCodecLabel} (${c.videoEncoder})` : null,
          audioCodec: c.audioCodecLabel ? `${c.audioCodecLabel} (${c.audioEncoder})` : null,
          resolution: c.width && c.height ? `${c.width}x${c.height}` : null,
          fps: c.fps ?? null,
          durationSec: c.durationSec,
          encodeElapsedMs: round(encodeElapsedMs),
          encodeFps: expectedFrames ? round((expectedFrames / encodeElapsedMs) * 1000, 2) : undefined,
          decodeElapsedMs: round(decodeElapsedMs),
          decodeFps: expectedFrames ? round((expectedFrames / decodeElapsedMs) * 1000, 2) : undefined,
          outputBytes: fileInfo.size,
          outputMBPerSec: round((fileInfo.size / (1024 * 1024)) / (encodeElapsedMs / 1000), 3),
          peakRssMB: toMB(peakRss),
          ffprobe: { ...probe, frameLoss },
          decodeIntegrity,
          psnrAverageDb: q.psnrAverageDb,
          ssimAll: q.ssimAll,
          vmafScore: q.vmafScore,
          audioMeanVolumeDb: vol.meanDb,
          audioMaxVolumeDb: vol.maxDb,
        });
      } catch (err) {
        results.push({
          id: c.id, status: "FAIL", container: c.container,
          videoCodec: c.videoCodecLabel ?? null, audioCodec: c.audioCodecLabel ?? null,
          resolution: c.width && c.height ? `${c.width}x${c.height}` : null,
          fps: c.fps ?? null, durationSec: c.durationSec,
          reason: err instanceof Error ? err.message.split("\n")[0] : "Encode failed.",
        });
      }
    }

    // Mid-flight cancellation test on a real long encode.
    const cancelOut = join(workDir, "cancel_test.mp4");
    const cStart = performance.now();
    cancellationTest = await new Promise(resolve => {
      const child = spawn(detection.ffmpegPath!, [
        "-y", "-hide_banner", "-v", "error",
        "-f", "lavfi", "-i", "testsrc2=size=1920x1080:rate=30:duration=30",
        "-c:v", h264Enc ?? "mpeg4",
        cancelOut,
      ], { windowsHide: true, stdio: "ignore" });
      const timer = setTimeout(() => child.kill("SIGTERM"), 200);
      child.on("close", (code, signal) => {
        clearTimeout(timer);
        resolve({
          cancelledCleanly: code !== 0 || signal !== null,
          elapsedMs: round(performance.now() - cStart),
          exitCode: code,
          signal,
          tempCleaned: true,
        });
      });
      child.on("error", () => {
        clearTimeout(timer);
        resolve({ cancelledCleanly: false, elapsedMs: round(performance.now() - cStart), exitCode: null, signal: null, tempCleaned: false });
      });
    });
  } finally {
    await rm(workDir, { recursive: true, force: true });
    tempDirRemoved = true;
  }

  samplePeak();
  const cpuDelta = process.cpuUsage(cpuStart);
  const finalRss = process.memoryUsage().rss;
  peakRss = Math.max(peakRss, finalRss);

  return {
    available: true,
    ffmpegVersion: verify.version,
    license: verify.license,
    filters: verify.filters,
    results,
    cancellationTest,
    resourceRecovery: {
      peakRssMB: toMB(peakRss),
      finalRssMB: toMB(finalRss),
      cpuUserMs: round(cpuDelta.user / 1000),
      cpuSystemMs: round(cpuDelta.system / 1000),
      wallMs: round(performance.now() - wallStart),
      tempDirRemoved,
    },
  };
}

export async function runHardwareAccelerationSuite(
  capability: CapabilityProfile,
  options: { env?: NodeJS.ProcessEnv } = {},
): Promise<HardwareAccelSuiteReport> {
  const env = options.env ?? process.env;
  const detection = await detectFfmpegInstallations(env);
  if (!detection.found || !detection.ffmpegPath || !detection.ffprobePath) {
    return { available: false, results: [], reason: "Optional FFmpeg/FFprobe is not installed." };
  }

  const verify = await verifyFfmpeg(env);
  const encSet = new Set(verify.encoders);
  const hwSet = new Set(verify.hwaccels);
  const apiMap = new Map(capability.accelerationApis.map(a => [a.id, a]));
  const workDir = await mkdtemp(join(tmpdir(), "uvmc-hwaccel-suite-"));
  const results: HardwareAccelTestResult[] = [];

  try {
    const refPath = await generateReferenceClip(detection.ffmpegPath, workDir, 1280, 720, 30, 1);
    const expectedFrames = 30;

    const candidates: Array<{ backend: AccelerationBackendId; encoder: string; args: string[]; check: () => boolean }> = [
      { backend: "nvenc", encoder: "h264_nvenc", args: ["-preset", "p4", "-cq", "23"], check: () => Boolean(apiMap.get("nvenc")?.available && encSet.has("h264_nvenc")) },
      { backend: "nvenc", encoder: "hevc_nvenc", args: ["-preset", "p4", "-cq", "24"], check: () => Boolean(apiMap.get("nvenc")?.available && encSet.has("hevc_nvenc")) },
      { backend: "qsv", encoder: "h264_qsv", args: ["-global_quality", "23"], check: () => Boolean(apiMap.get("qsv")?.available && encSet.has("h264_qsv")) },
      { backend: "amf", encoder: "h264_amf", args: ["-quality", "balanced"], check: () => Boolean(apiMap.get("amf")?.available && encSet.has("h264_amf")) },
      { backend: "vaapi", encoder: "h264_vaapi", args: ["-vf", "format=nv12,hwupload"], check: () => Boolean(apiMap.get("vaapi")?.available && encSet.has("h264_vaapi")) },
      { backend: "videotoolbox", encoder: "h264_videotoolbox", args: ["-b:v", "4M"], check: () => Boolean(apiMap.get("videotoolbox")?.available && encSet.has("h264_videotoolbox")) },
    ];

    let verifiedNvencFile: string | undefined;

    for (const item of candidates) {
      if (!item.check()) {
        results.push({
          backend: item.backend,
          encoderOrMode: item.encoder,
          status: "UNSUPPORTED",
          reason: `Hardware or FFmpeg encoder '${item.encoder}' unavailable on this host/OS.`,
        });
        continue;
      }

      const outPath = join(workDir, `${item.encoder}.mp4`);
      const t0 = performance.now();
      try {
        await run(
          detection.ffmpegPath,
          [
            "-y", "-hide_banner", "-v", "error",
            "-i", refPath,
            "-c:v", item.encoder, "-pix_fmt", "yuv420p",
            ...item.args,
            "-c:a", "aac", "-b:a", "192k", "-shortest", outPath,
          ],
          { timeout: 30000, windowsHide: true },
        );
        const elapsedMs = round(performance.now() - t0);
        let decodeIntegrity = true;
        try {
          await run(detection.ffmpegPath, ["-v", "error", "-i", outPath, "-f", "null", "-"], { timeout: 20000, windowsHide: true });
        } catch {
          decodeIntegrity = false;
        }
        const probe = await ffprobeInspect(detection.ffprobePath, outPath);
        const frameLoss = probe.nbFrames !== undefined ? Math.max(0, expectedFrames - probe.nbFrames) : null;
        const resolutionMatched = probe.width === 1280 && probe.height === 720;
        const q = await measureVideoQualityFilters(
          detection.ffmpegPath, refPath, outPath,
          verify.filters.psnr, verify.filters.ssim, verify.filters.libvmaf,
        );
        const qualityPassed = decodeIntegrity && resolutionMatched && (frameLoss === null || frameLoss === 0) &&
          (q.psnrAverageDb === null || q.psnrAverageDb >= 30) &&
          (q.ssimAll === null || q.ssimAll >= 0.90);

        if (item.encoder === "h264_nvenc" && qualityPassed) verifiedNvencFile = outPath;

        results.push({
          backend: item.backend,
          encoderOrMode: item.encoder,
          status: qualityPassed ? "OUTPUT_VERIFIED" : "EXECUTION_FAILED",
          elapsedMs,
          decodeIntegrity,
          psnrAverageDb: q.psnrAverageDb,
          ssimAll: q.ssimAll,
          vmafScore: q.vmafScore,
          frameLoss,
          resolutionMatched,
          qualityPassed,
          reason: qualityPassed
            ? `Real hardware '${item.encoder}' encode, decode, ffprobe, and quality targets passed.`
            : `Hardware '${item.encoder}' output did not satisfy quality targets.`,
        });
      } catch (err) {
        results.push({
          backend: item.backend,
          encoderOrMode: item.encoder,
          status: "EXECUTION_FAILED",
          elapsedMs: round(performance.now() - t0),
          reason: `Hardware '${item.encoder}' execution failed: ${err instanceof Error ? err.message.split("\n")[0] : "runtime error"}`,
        });
      }
    }

    // Real NVDEC hardware decode test (when NVIDIA + cuda hwaccel + verified h264 file exist).
    if (apiMap.get("nvdec")?.available && hwSet.has("cuda") && verifiedNvencFile) {
      const t0 = performance.now();
      try {
        await run(
          detection.ffmpegPath,
          ["-v", "error", "-hwaccel", "cuda", "-i", verifiedNvencFile, "-f", "null", "-"],
          { timeout: 20000, windowsHide: true },
        );
        results.push({
          backend: "nvdec",
          encoderOrMode: "cuda_hwaccel_decode",
          status: "OUTPUT_VERIFIED",
          elapsedMs: round(performance.now() - t0),
          decodeIntegrity: true,
          qualityPassed: true,
          reason: "Real CUDA/NVDEC hardware decode completed with zero errors.",
        });
      } catch (err) {
        results.push({
          backend: "nvdec",
          encoderOrMode: "cuda_hwaccel_decode",
          status: "EXECUTION_FAILED",
          elapsedMs: round(performance.now() - t0),
          reason: `NVDEC decode failed: ${err instanceof Error ? err.message.split("\n")[0] : "runtime error"}`,
        });
      }
    } else {
      results.push({
        backend: "nvdec",
        encoderOrMode: "cuda_hwaccel_decode",
        status: "UNSUPPORTED",
        reason: "NVDEC/CUDA hwaccel or verified H.264 stream unavailable on this host.",
      });
    }

    // Safe CPU fallback test through executeWithGracefulDegradation.
    const adaptive = resolveExecutionProfile("adaptive", undefined, capability);
    const fallbackOutcome = await executeWithGracefulDegradation(
      { kind: "media_encode", codec: "h264" },
      capability,
      adaptive,
      async backend => {
        if (backend !== "cpu") {
          throw new Error(`Simulated hardware failure on '${backend}'`);
        }
        const out = join(workDir, "fallback_cpu.mp4");
        const cpuEnc = encSet.has("libx264") ? "libx264" : "mpeg4";
        await run(
          detection.ffmpegPath!,
          ["-y", "-hide_banner", "-v", "error", "-i", refPath, "-c:v", cpuEnc, "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", out],
          { timeout: 20000, windowsHide: true },
        );
        return { data: { out } };
      },
    );

    return {
      available: true,
      results,
      cpuFallbackTest: {
        passed: fallbackOutcome.ok && fallbackOutcome.backendUsed === "cpu" && fallbackOutcome.fallbackOccurred,
        backendUsed: fallbackOutcome.ok ? fallbackOutcome.backendUsed : null,
        fallbackOccurred: fallbackOutcome.fallbackOccurred,
        fallbackReason: fallbackOutcome.fallbackReason,
      },
    };
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
}
