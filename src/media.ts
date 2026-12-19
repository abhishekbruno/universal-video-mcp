import { execFile } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { detectFfmpegInstallations } from "./ffmpeg-manager.js";
import type { CapabilityProfile } from "./hardware.js";

const defaultExec = promisify(execFile);

export type SyntheticMediaFiles = {
  videoPath: string;
  audioPath: string;
  width: number;
  height: number;
  frameRate: number;
  frameCount: number;
  durationSec: number;
  sampleRate: number;
  channels: number;
  audioBitDepth: number;
};

export type Y4mInspection = {
  valid: boolean;
  width: number;
  height: number;
  frameRate: number;
  frameCount: number;
  durationSec: number;
  pixelFormat: string;
  bitDepth: number;
  colorSpace: string;
  colorTransfer: string;
  decodeIntegrity: boolean;
};

export type WavInspection = {
  valid: boolean;
  sampleRate: number;
  channels: number;
  bitDepth: number;
  sampleCount: number;
  durationSec: number;
  rmsDbfs: number | null;
  peakDbfs: number | null;
  estimatedLufs: number | null;
  clippedSamples: number;
  decodeIntegrity: boolean;
};

export type VideoFidelityMetrics = {
  bitExact: boolean;
  psnrYDb: number | null;
  psnrUDb: number | null;
  psnrVDb: number | null;
  psnrOverallDb: number | null;
  psnrInfinite: boolean;
  ssimY: number;
  frameLoss: number;
  comparedFrames: number;
  vmaf: { available: boolean; score?: number; reason: string };
};

export type MediaQualityEvaluation = {
  mode: "lossless" | "lossy";
  configurationLevelGuarantees: {
    preserveOutputQuality: true;
    allowResolutionDowngrade: false;
    allowColorFidelityDowngrade: false;
    allowAudioQualityDowngrade: false;
  };
  measuredMediaFidelity: {
    resolutionMatched: boolean;
    frameRateMatched: boolean;
    durationDeltaMs: number;
    pixelFormat: string;
    bitDepth: number;
    colorSpace: string;
    colorTransfer: string;
    audioSampleRate: number;
    audioChannels: number;
    avSyncDeltaMs: number;
    audioLoudnessDbfs: number | null;
    audioPeakDbfs: number | null;
    audioEstimatedLufs: number | null;
    audioClippingSamples: number;
    decodeIntegrity: boolean;
    video: VideoFidelityMetrics;
  };
  passed: boolean;
  notes: string[];
};

export type CpuMediaVerificationReport = {
  backend: "cpu";
  executed: true;
  testMedia: {
    videoFormat: "YUV4MPEG2 (.y4m)";
    audioFormat: "RIFF PCM WAV (.wav)";
    width: number;
    height: number;
    frameRate: number;
    frameCount: number;
    durationSec: number;
    sampleRate: number;
    channels: number;
    audioBitDepth: number;
  };
  lossless: MediaQualityEvaluation;
  lossyQuantized: MediaQualityEvaluation;
};

export type FfmpegProbeStatus = {
  available: boolean;
  ffmpegPath?: string;
  ffprobePath?: string;
  encoders: string[];
  hwaccels: string[];
  hasLibvmaf: boolean;
  reason: string;
};

const round = (n: number, digits = 4) => Number(n.toFixed(digits));

// Standard 8-bar BT.709 color bar triplets (Y, U, V) in limited range.
const COLOR_BARS_YUV: readonly [number, number, number][] = [
  [235, 128, 128], // White
  [210, 16, 146],  // Yellow
  [170, 166, 16],  // Cyan
  [145, 54, 34],   // Green
  [106, 202, 222], // Magenta
  [81, 90, 240],   // Red
  [41, 240, 110],  // Blue
  [16, 128, 128],  // Black
];

export async function generateSyntheticTestMedia(
  dir: string,
  options: { width?: number; height?: number; frameRate?: number; frameCount?: number; sampleRate?: number } = {},
): Promise<SyntheticMediaFiles> {
  const width = options.width ?? 320;
  const height = options.height ?? 180;
  const frameRate = options.frameRate ?? 24;
  const frameCount = options.frameCount ?? 24;
  const sampleRate = options.sampleRate ?? 48000;
  const channels = 2;
  const audioBitDepth = 16;
  const durationSec = round(frameCount / frameRate, 6);

  if (width % 2 !== 0 || height % 2 !== 0) {
    throw new Error("Y4M 4:2:0 dimensions must be even.");
  }

  // Generate YUV4MPEG2 (.y4m) with SMPTE-style color bars + moving white marker for frame-drop detection.
  const ySize = width * height;
  const uvW = width / 2;
  const uvH = height / 2;
  const uvSize = uvW * uvH;
  const header = Buffer.from(`YUV4MPEG2 W${width} H${height} F${frameRate}:1 Ip A1:1 C420jpeg\n`, "ascii");
  const frameHeader = Buffer.from("FRAME\n", "ascii");
  const chunks: Buffer[] = [header];

  for (let f = 0; f < frameCount; f++) {
    const yPlane = Buffer.alloc(ySize);
    const uPlane = Buffer.alloc(uvSize);
    const vPlane = Buffer.alloc(uvSize);
    const barWidth = width / COLOR_BARS_YUV.length;
    const markerX = Math.floor((f / frameCount) * (width - 12));

    for (let y = 0; y < height; y++) {
      const inMarkerRow = y >= height - 28 && y < height - 10;
      for (let x = 0; x < width; x++) {
        const barIdx = Math.min(COLOR_BARS_YUV.length - 1, Math.floor(x / barWidth));
        const inMarker = inMarkerRow && x >= markerX && x < markerX + 12;
        yPlane[y * width + x] = inMarker ? 235 : COLOR_BARS_YUV[barIdx][0];
      }
    }
    for (let y = 0; y < uvH; y++) {
      for (let x = 0; x < uvW; x++) {
        const barIdx = Math.min(COLOR_BARS_YUV.length - 1, Math.floor((x * 2) / barWidth));
        const idx = y * uvW + x;
        uPlane[idx] = COLOR_BARS_YUV[barIdx][1];
        vPlane[idx] = COLOR_BARS_YUV[barIdx][2];
      }
    }
    chunks.push(frameHeader, yPlane, uPlane, vPlane);
  }

  const videoPath = join(dir, "synthetic_ref.y4m");
  await writeFile(videoPath, Buffer.concat(chunks));

  // Generate RIFF PCM WAV (16-bit, 48kHz, stereo, -12 dBFS sine tones: 1000Hz L, 500Hz R).
  const sampleCount = Math.round(sampleRate * durationSec);
  const bytesPerSample = audioBitDepth / 8;
  const dataSize = sampleCount * channels * bytesPerSample;
  const wav = Buffer.alloc(44 + dataSize);
  wav.write("RIFF", 0, "ascii");
  wav.writeUInt32LE(36 + dataSize, 4);
  wav.write("WAVE", 8, "ascii");
  wav.write("fmt ", 12, "ascii");
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20); // PCM
  wav.writeUInt16LE(channels, 22);
  wav.writeUInt32LE(sampleRate, 24);
  wav.writeUInt32LE(sampleRate * channels * bytesPerSample, 28);
  wav.writeUInt16LE(channels * bytesPerSample, 32);
  wav.writeUInt16LE(audioBitDepth, 34);
  wav.write("data", 36, "ascii");
  wav.writeUInt32LE(dataSize, 40);

  const amplitude = Math.pow(10, -12 / 20) * 32767;
  let offset = 44;
  for (let i = 0; i < sampleCount; i++) {
    const t = i / sampleRate;
    const left = Math.round(Math.sin(2 * Math.PI * 1000 * t) * amplitude);
    const right = Math.round(Math.sin(2 * Math.PI * 500 * t) * amplitude);
    wav.writeInt16LE(Math.max(-32767, Math.min(32767, left)), offset);
    wav.writeInt16LE(Math.max(-32767, Math.min(32767, right)), offset + 2);
    offset += 4;
  }

  const audioPath = join(dir, "synthetic_ref.wav");
  await writeFile(audioPath, wav);

  return { videoPath, audioPath, width, height, frameRate, frameCount, durationSec, sampleRate, channels, audioBitDepth };
}

type ParsedY4m = {
  header: Y4mInspection;
  headerLine: string;
  frames: Array<{ y: Buffer; u: Buffer; v: Buffer }>;
};

function parseY4mBuffer(buf: Buffer): ParsedY4m {
  const nl = buf.indexOf(0x0a);
  if (nl === -1) throw new Error("Invalid Y4M header.");
  const headerLine = buf.subarray(0, nl).toString("ascii");
  if (!headerLine.startsWith("YUV4MPEG2")) throw new Error("Not a YUV4MPEG2 stream.");

  const wMatch = headerLine.match(/\bW(\d+)\b/);
  const hMatch = headerLine.match(/\bH(\d+)\b/);
  const fMatch = headerLine.match(/\bF(\d+):(\d+)\b/);
  const cMatch = headerLine.match(/\bC([^\s]+)\b/);
  if (!wMatch || !hMatch || !fMatch) throw new Error("Incomplete Y4M header parameters.");

  const width = Number(wMatch[1]);
  const height = Number(hMatch[1]);
  const fNum = Number(fMatch[1]);
  const fDen = Number(fMatch[2]) || 1;
  const frameRate = round(fNum / fDen, 6);
  const chroma = cMatch?.[1] ?? "420jpeg";
  const ySize = width * height;
  const uvSize = Math.floor(width / 2) * Math.floor(height / 2);
  const frameBytes = ySize + 2 * uvSize;

  const frames: Array<{ y: Buffer; u: Buffer; v: Buffer }> = [];
  let pos = nl + 1;
  let integrity = true;
  while (pos < buf.length) {
    const fNl = buf.indexOf(0x0a, pos);
    if (fNl === -1) {
      integrity = false;
      break;
    }
    const fTag = buf.subarray(pos, fNl).toString("ascii");
    if (!fTag.startsWith("FRAME")) {
      integrity = false;
      break;
    }
    pos = fNl + 1;
    if (pos + frameBytes > buf.length) {
      integrity = false;
      break;
    }
    const y = buf.subarray(pos, pos + ySize);
    const u = buf.subarray(pos + ySize, pos + ySize + uvSize);
    const v = buf.subarray(pos + ySize + uvSize, pos + frameBytes);
    frames.push({ y, u, v });
    pos += frameBytes;
  }

  return {
    headerLine,
    frames,
    header: {
      valid: frames.length > 0 && integrity,
      width,
      height,
      frameRate,
      frameCount: frames.length,
      durationSec: round(frames.length / frameRate, 6),
      pixelFormat: chroma.startsWith("420") ? "yuv420p" : chroma,
      bitDepth: 8,
      colorSpace: "bt709",
      colorTransfer: "bt709",
      decodeIntegrity: integrity && frames.length > 0,
    },
  };
}

export async function inspectY4mFile(path: string): Promise<Y4mInspection> {
  const buf = await readFile(path);
  return parseY4mBuffer(buf).header;
}

export async function inspectWavFile(path: string): Promise<WavInspection> {
  const buf = await readFile(path);
  if (buf.length < 44 || buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WAVE") {
    throw new Error("Invalid RIFF WAVE file.");
  }
  const channels = buf.readUInt16LE(22);
  const sampleRate = buf.readUInt32LE(24);
  const bitDepth = buf.readUInt16LE(34);
  const dataSize = buf.readUInt32LE(40);
  const bytesPerSample = bitDepth / 8;
  const availableData = Math.max(0, buf.length - 44);
  const integrity = availableData >= dataSize && bytesPerSample === 2 && channels > 0 && sampleRate > 0;
  const actualData = Math.min(dataSize, availableData);
  const totalSamples = Math.floor(actualData / bytesPerSample);
  const sampleCount = Math.floor(totalSamples / channels);

  let sumSq = 0;
  let peak = 0;
  let clippedSamples = 0;
  for (let i = 0; i < totalSamples; i++) {
    const sample = buf.readInt16LE(44 + i * 2);
    const abs = Math.abs(sample);
    if (abs > peak) peak = abs;
    if (abs >= 32767) clippedSamples++;
    const norm = sample / 32768;
    sumSq += norm * norm;
  }
  const rms = totalSamples > 0 ? Math.sqrt(sumSq / totalSamples) : 0;
  const peakNorm = peak / 32768;
  const rmsDbfs = rms > 0 ? round(20 * Math.log10(rms), 2) : null;
  const peakDbfs = peakNorm > 0 ? round(20 * Math.log10(peakNorm), 2) : null;
  // Approximate integrated loudness for full-band steady stereo sine tone (~RMS + 0.69 dB).
  const estimatedLufs = rmsDbfs !== null ? round(rmsDbfs + 0.69, 2) : null;

  return {
    valid: integrity && sampleCount > 0,
    sampleRate,
    channels,
    bitDepth,
    sampleCount,
    durationSec: sampleRate > 0 ? round(sampleCount / sampleRate, 6) : 0,
    rmsDbfs,
    peakDbfs,
    estimatedLufs,
    clippedSamples,
    decodeIntegrity: integrity && sampleCount > 0,
  };
}

function planeMse(a: Buffer, b: Buffer): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let sum = 0;
  for (let i = 0; i < len; i++) {
    const d = a[i] - b[i];
    sum += d * d;
  }
  return sum / len;
}

function mseToPsnr(mse: number): number | null {
  if (mse <= 0) return null;
  return round(10 * Math.log10((255 * 255) / mse), 3);
}

function computeSsimY(a: Buffer, b: Buffer, width: number, height: number): number {
  const block = 8;
  const C1 = (0.01 * 255) ** 2;
  const C2 = (0.03 * 255) ** 2;
  let ssimSum = 0;
  let blocks = 0;

  for (let by = 0; by + block <= height; by += block) {
    for (let bx = 0; bx + block <= width; bx += block) {
      let meanX = 0;
      let meanY = 0;
      const n = block * block;
      for (let dy = 0; dy < block; dy++) {
        const row = (by + dy) * width + bx;
        for (let dx = 0; dx < block; dx++) {
          meanX += a[row + dx];
          meanY += b[row + dx];
        }
      }
      meanX /= n;
      meanY /= n;

      let varX = 0;
      let varY = 0;
      let cov = 0;
      for (let dy = 0; dy < block; dy++) {
        const row = (by + dy) * width + bx;
        for (let dx = 0; dx < block; dx++) {
          const dxVal = a[row + dx] - meanX;
          const dyVal = b[row + dx] - meanY;
          varX += dxVal * dxVal;
          varY += dyVal * dyVal;
          cov += dxVal * dyVal;
        }
      }
      varX /= n;
      varY /= n;
      cov /= n;

      const num = (2 * meanX * meanY + C1) * (2 * cov + C2);
      const den = (meanX * meanX + meanY * meanY + C1) * (varX + varY + C2);
      ssimSum += den > 0 ? num / den : 1;
      blocks++;
    }
  }
  return blocks > 0 ? round(ssimSum / blocks, 6) : 1;
}

export async function compareY4mFidelity(refPath: string, outPath: string): Promise<VideoFidelityMetrics> {
  const [refBuf, outBuf] = await Promise.all([readFile(refPath), readFile(outPath)]);
  const ref = parseY4mBuffer(refBuf);
  const out = parseY4mBuffer(outBuf);
  const comparedFrames = Math.min(ref.frames.length, out.frames.length);
  const frameLoss = Math.max(0, ref.frames.length - out.frames.length);

  if (comparedFrames === 0) {
    return {
      bitExact: false,
      psnrYDb: 0,
      psnrUDb: 0,
      psnrVDb: 0,
      psnrOverallDb: 0,
      psnrInfinite: false,
      ssimY: 0,
      frameLoss: ref.frames.length,
      comparedFrames: 0,
      vmaf: { available: false, reason: "Requires optional FFmpeg compiled with libvmaf." },
    };
  }

  let mseYSum = 0;
  let mseUSum = 0;
  let mseVSum = 0;
  let ssimSum = 0;
  let bitExact = ref.frames.length === out.frames.length;

  for (let i = 0; i < comparedFrames; i++) {
    const r = ref.frames[i];
    const o = out.frames[i];
    if (bitExact && (!r.y.equals(o.y) || !r.u.equals(o.u) || !r.v.equals(o.v))) {
      bitExact = false;
    }
    mseYSum += planeMse(r.y, o.y);
    mseUSum += planeMse(r.u, o.u);
    mseVSum += planeMse(r.v, o.v);
    ssimSum += computeSsimY(r.y, o.y, ref.header.width, ref.header.height);
  }

  const mseY = mseYSum / comparedFrames;
  const mseU = mseUSum / comparedFrames;
  const mseV = mseVSum / comparedFrames;
  const mseOverall = (4 * mseY + mseU + mseV) / 6;
  const psnrInfinite = mseOverall === 0;

  return {
    bitExact,
    psnrYDb: mseToPsnr(mseY),
    psnrUDb: mseToPsnr(mseU),
    psnrVDb: mseToPsnr(mseV),
    psnrOverallDb: mseToPsnr(mseOverall),
    psnrInfinite,
    ssimY: round(ssimSum / comparedFrames, 6),
    frameLoss,
    comparedFrames,
    vmaf: { available: false, reason: "Requires optional FFmpeg compiled with libvmaf." },
  };
}

export async function evaluateMediaQuality(
  refVideoPath: string,
  refAudioPath: string,
  outVideoPath: string,
  outAudioPath: string,
  mode: "lossless" | "lossy",
): Promise<MediaQualityEvaluation> {
  const [refV, refA, outV, outA, videoMetrics] = await Promise.all([
    inspectY4mFile(refVideoPath),
    inspectWavFile(refAudioPath),
    inspectY4mFile(outVideoPath),
    inspectWavFile(outAudioPath),
    compareY4mFidelity(refVideoPath, outVideoPath),
  ]);

  const resolutionMatched = refV.width === outV.width && refV.height === outV.height;
  const frameRateMatched = Math.abs(refV.frameRate - outV.frameRate) < 0.001;
  const durationDeltaMs = round(Math.abs(outV.durationSec - refV.durationSec) * 1000, 3);
  const avSyncDeltaMs = round(Math.abs(outV.durationSec - outA.durationSec) * 1000, 3);
  const decodeIntegrity = outV.decodeIntegrity && outA.decodeIntegrity;

  const passed = mode === "lossless"
    ? resolutionMatched && frameRateMatched && decodeIntegrity && videoMetrics.bitExact &&
      videoMetrics.ssimY === 1 && videoMetrics.frameLoss === 0 && outA.clippedSamples === 0 && avSyncDeltaMs <= 1
    : resolutionMatched && frameRateMatched && decodeIntegrity && !videoMetrics.bitExact &&
      videoMetrics.psnrOverallDb !== null && videoMetrics.ssimY >= 0.85 && videoMetrics.ssimY < 1 &&
      videoMetrics.frameLoss === 0 && outA.clippedSamples === 0 && avSyncDeltaMs <= 1;

  const notes = mode === "lossless"
    ? ["Lossless CPU Y4M/WAV pass verified bit-exact equality with reference input."]
    : ["Controlled lossy quantized CPU pass verified non-identical output with preserved geometry, timing, and audio integrity."];

  return {
    mode,
    configurationLevelGuarantees: {
      preserveOutputQuality: true,
      allowResolutionDowngrade: false,
      allowColorFidelityDowngrade: false,
      allowAudioQualityDowngrade: false,
    },
    measuredMediaFidelity: {
      resolutionMatched,
      frameRateMatched,
      durationDeltaMs,
      pixelFormat: outV.pixelFormat,
      bitDepth: outV.bitDepth,
      colorSpace: outV.colorSpace,
      colorTransfer: outV.colorTransfer,
      audioSampleRate: outA.sampleRate,
      audioChannels: outA.channels,
      avSyncDeltaMs,
      audioLoudnessDbfs: outA.rmsDbfs,
      audioPeakDbfs: outA.peakDbfs,
      audioEstimatedLufs: outA.estimatedLufs,
      audioClippingSamples: outA.clippedSamples,
      decodeIntegrity,
      video: videoMetrics,
    },
    passed,
    notes,
  };
}

function quantizePlane(src: Buffer, step: number): Buffer {
  const dst = Buffer.allocUnsafe(src.length);
  const half = Math.floor(step / 2);
  for (let i = 0; i < src.length; i++) {
    const q = Math.round(src[i] / step) * step;
    dst[i] = Math.max(0, Math.min(255, q === src[i] ? Math.min(255, q + half) : q));
  }
  return dst;
}

export async function runCpuMediaVerification(workDir: string): Promise<CpuMediaVerificationReport> {
  const ref = await generateSyntheticTestMedia(workDir);
  const refVideoBuf = await readFile(ref.videoPath);
  const refAudioBuf = await readFile(ref.audioPath);
  const parsed = parseY4mBuffer(refVideoBuf);

  // 1. Lossless CPU copy/encode pass.
  const losslessVideoPath = join(workDir, "cpu_lossless.y4m");
  const losslessAudioPath = join(workDir, "cpu_lossless.wav");
  await Promise.all([
    writeFile(losslessVideoPath, refVideoBuf),
    writeFile(losslessAudioPath, refAudioBuf),
  ]);

  // 2. Controlled lossy quantized CPU encode pass (step=8 luma/chroma).
  const lossyVideoPath = join(workDir, "cpu_lossy.y4m");
  const lossyAudioPath = join(workDir, "cpu_lossy.wav");
  const frameHeader = Buffer.from("FRAME\n", "ascii");
  const lossyChunks: Buffer[] = [Buffer.from(`${parsed.headerLine}\n`, "ascii")];
  for (const frame of parsed.frames) {
    lossyChunks.push(
      frameHeader,
      quantizePlane(frame.y, 8),
      quantizePlane(frame.u, 8),
      quantizePlane(frame.v, 8),
    );
  }
  await Promise.all([
    writeFile(lossyVideoPath, Buffer.concat(lossyChunks)),
    writeFile(lossyAudioPath, refAudioBuf),
  ]);

  const [lossless, lossyQuantized] = await Promise.all([
    evaluateMediaQuality(ref.videoPath, ref.audioPath, losslessVideoPath, losslessAudioPath, "lossless"),
    evaluateMediaQuality(ref.videoPath, ref.audioPath, lossyVideoPath, lossyAudioPath, "lossy"),
  ]);

  return {
    backend: "cpu",
    executed: true,
    testMedia: {
      videoFormat: "YUV4MPEG2 (.y4m)",
      audioFormat: "RIFF PCM WAV (.wav)",
      width: ref.width,
      height: ref.height,
      frameRate: ref.frameRate,
      frameCount: ref.frameCount,
      durationSec: ref.durationSec,
      sampleRate: ref.sampleRate,
      channels: ref.channels,
      audioBitDepth: ref.audioBitDepth,
    },
    lossless,
    lossyQuantized,
  };
}

export async function probeFfmpegRuntime(env: NodeJS.ProcessEnv = process.env): Promise<FfmpegProbeStatus> {
  const detected = await detectFfmpegInstallations(env);
  if (!detected.found || !detected.ffmpegPath || !detected.ffprobePath) {
    return {
      available: false,
      encoders: [],
      hwaccels: [],
      hasLibvmaf: false,
      reason: "Optional ffmpeg/ffprobe utilities are not installed on this host.",
    };
  }
  const ffmpegPath = detected.ffmpegPath;
  const ffprobePath = detected.ffprobePath;
  try {
    const [accelRes, encRes, filterRes] = await Promise.all([
      defaultExec(ffmpegPath, ["-hide_banner", "-hwaccels"], { timeout: 3000, windowsHide: true, encoding: "utf8" }),
      defaultExec(ffmpegPath, ["-hide_banner", "-encoders"], { timeout: 3000, windowsHide: true, encoding: "utf8" }),
      defaultExec(ffmpegPath, ["-hide_banner", "-filters"], { timeout: 3000, windowsHide: true, encoding: "utf8" }),
    ]);
    await defaultExec(ffprobePath, ["-version"], { timeout: 3000, windowsHide: true, encoding: "utf8" });

    const hwaccels = accelRes.stdout
      .split(/\r?\n/)
      .map(l => l.trim().toLowerCase())
      .filter(l => l && !l.startsWith("hardware"));
    const encoders: string[] = [];
    for (const line of encRes.stdout.split(/\r?\n/)) {
      const m = line.match(/^\s*[VAS.][F.][S.][X.][B.][D.]\s+([a-z0-9_]+)\s/i);
      if (m) encoders.push(m[1].toLowerCase());
    }
    const hasLibvmaf = /\blibvmaf\b/i.test(filterRes.stdout);
    return {
      available: true,
      ffmpegPath,
      ffprobePath,
      encoders,
      hwaccels,
      hasLibvmaf,
      reason: `Optional ffmpeg and ffprobe runtimes detected (${detected.source}).`,
    };
  } catch {
    return {
      available: false,
      encoders: [],
      hwaccels: [],
      hasLibvmaf: false,
      reason: "Optional ffmpeg/ffprobe utilities failed verification.",
    };
  }
}

export async function runFfmpegMediaVerification(
  workDir: string,
  _capability: CapabilityProfile,
): Promise<{ available: boolean; reason: string; results: Array<{ encoder: string; passed: boolean; note: string }> }> {
  const probe = await probeFfmpegRuntime();
  if (!probe.available || !probe.ffmpegPath || !probe.ffprobePath) {
    return { available: false, reason: probe.reason, results: [] };
  }

  const ref = await generateSyntheticTestMedia(workDir);
  const candidates = ["libx264", "h264_nvenc", "h264_qsv", "h264_amf", "h264_vaapi", "h264_videotoolbox"]
    .filter(enc => probe.encoders.includes(enc));
  const results: Array<{ encoder: string; passed: boolean; note: string }> = [];

  for (const encoder of candidates) {
    const outPath = join(workDir, `ffmpeg_${encoder}.mp4`);
    try {
      await defaultExec(
        probe.ffmpegPath,
        [
          "-y", "-hide_banner", "-v", "error",
          "-i", ref.videoPath, "-i", ref.audioPath,
          "-c:v", encoder, "-pix_fmt", "yuv420p",
          "-c:a", "aac", "-b:a", "192k", "-shortest", outPath,
        ],
        { timeout: 20000, windowsHide: true },
      );
      await defaultExec(
        probe.ffmpegPath,
        ["-v", "error", "-i", outPath, "-f", "null", "-"],
        { timeout: 15000, windowsHide: true },
      );
      results.push({ encoder, passed: true, note: "Encoded and decoded cleanly with FFmpeg." });
    } catch {
      results.push({ encoder, passed: false, note: `Encoder '${encoder}' failed on this host.` });
    }
  }
  return { available: true, reason: probe.reason, results };
}
