import { execFile } from "node:child_process";
import { createRequire } from "node:module";
import os from "node:os";
import { promisify } from "node:util";
import { applications, backendSpec, type Application } from "./backends.js";
import {
  getPlatformAdapter,
  type ExecFn,
  type OperatingSystem,
  type PlatformAdapter,
  type RawGpuProbeEntry,
  type StorageProbe,
  type VirtualizationProbe,
} from "./platform.js";

const defaultExec = promisify(execFile);
const require = createRequire(import.meta.url);

export type CpuVendor = "intel" | "amd" | "arm" | "apple" | "unknown";
export type CpuArchitecture = "x64" | "arm64" | "ia32" | "arm" | "riscv64" | "unknown";
export type GpuVendor = "nvidia" | "amd" | "intel" | "apple" | "other" | "unknown";
export type GpuFormFactor = "discrete" | "integrated" | "unified" | "virtual" | "unknown";

export type AccelerationBackendId =
  | "cpu"
  | "cuda"
  | "nvenc"
  | "nvdec"
  | "amf"
  | "qsv"
  | "vaapi"
  | "videotoolbox"
  | "metal"
  | "vulkan"
  | "directml"
  | "opencl"
  | "onnxruntime";

export const ALL_ACCELERATION_BACKENDS: readonly AccelerationBackendId[] = [
  "cpu",
  "cuda",
  "nvenc",
  "nvdec",
  "amf",
  "qsv",
  "vaapi",
  "videotoolbox",
  "metal",
  "vulkan",
  "directml",
  "opencl",
  "onnxruntime",
] as const;

export type HardwareCodec = "h264" | "hevc" | "av1" | "vp9" | "prores";
export const ALL_HARDWARE_CODECS: readonly HardwareCodec[] = ["h264", "hevc", "av1", "vp9", "prores"] as const;

export type PressureLevel = "low" | "moderate" | "high" | "critical";
export type MemoryTier = "constrained" | "standard" | "high" | "workstation";

export type GraphicsDevice = {
  index: number;
  vendor: GpuVendor;
  formFactor: GpuFormFactor;
  dedicatedMemoryMB: number | null;
  sharedMemoryMB: number | null;
  unifiedMemory: boolean;
  driverCompatible: boolean | "unknown";
  supportedApis: AccelerationBackendId[];
};

export type CodecSupport = {
  codec: HardwareCodec;
  encode: boolean;
  decode: boolean;
  backends: AccelerationBackendId[];
};

export type AccelerationApiStatus = {
  id: AccelerationBackendId;
  available: boolean;
  reason: string;
  optionalDependencyPresent: boolean;
};

export type ResourcePressure = {
  memoryUtilization: number;
  memoryPressure: PressureLevel;
  cpuLoadRatio: number;
  cpuPressure: PressureLevel;
  storageAvailableMB: number | null;
  storagePressure: PressureLevel | "unknown";
};

export type EditorCapability = {
  application: Application;
  platformSupported: boolean;
  automationInterface: string;
  detected: boolean;
  backendConfigured: boolean;
  liveConnectivityVerified: boolean;
};

export type CapabilityProfile = {
  schemaVersion: "1.0";
  platform: {
    os: OperatingSystem;
    nodePlatform: string;
    architecture: CpuArchitecture;
  };
  environment: {
    virtualized: boolean;
    virtualizationKind: VirtualizationProbe["kind"];
    cpuOnly: boolean;
    multiGpu: boolean;
  };
  cpu: {
    vendor: CpuVendor;
    architecture: CpuArchitecture;
    physicalCores: number | null;
    logicalCores: number;
  };
  memory: {
    totalMB: number;
    availableMB: number;
    tier: MemoryTier;
  };
  graphics: {
    deviceCount: number;
    discreteCount: number;
    integratedCount: number;
    multiGpu: boolean;
    devices: GraphicsDevice[];
  };
  codecs: CodecSupport[];
  accelerationApis: AccelerationApiStatus[];
  storage: {
    totalMB: number | null;
    availableMB: number | null;
  };
  pressure: ResourcePressure;
  editors: EditorCapability[];
  privacy: {
    hardwareIdentifiersOmitted: true;
    telemetryEnabled: false;
  };
};

export type StableHardwareSummary = {
  schemaVersion: "1.0";
  executionProfile: string;
  platform: {
    os: OperatingSystem;
    architecture: CpuArchitecture;
  };
  environment: {
    virtualized: boolean;
    virtualizationKind: VirtualizationProbe["kind"];
    cpuOnly: boolean;
    multiGpu: boolean;
  };
  cpu: {
    vendor: CpuVendor;
    architecture: CpuArchitecture;
    physicalCores: number | null;
    logicalCores: number;
  };
  memory: {
    totalMB: number;
    tier: MemoryTier;
  };
  graphics: {
    deviceCount: number;
    discreteCount: number;
    integratedCount: number;
    multiGpu: boolean;
    devices: GraphicsDevice[];
  };
  availableAccelerationApis: AccelerationBackendId[];
  privacy: {
    hardwareIdentifiersOmitted: true;
    telemetryEnabled: false;
  };
};

export type HardwareDiscoveryOptions = {
  platform?: string;
  arch?: string;
  cpuModelHint?: string;
  logicalCores?: number;
  physicalCores?: number | null;
  totalMemoryBytes?: number;
  freeMemoryBytes?: number;
  loadAverage1m?: number;
  adapter?: PlatformAdapter;
  exec?: ExecFn;
  env?: NodeJS.ProcessEnv;
  graphicsProbeOverride?: RawGpuProbeEntry[];
  virtualizationOverride?: VirtualizationProbe;
  storageOverride?: StorageProbe;
  discoveredApplications?: { application: Application; candidates: unknown[] }[];
  skipEditorDiscovery?: boolean;
  skipExternalProbes?: boolean;
  bypassCache?: boolean;
  optionalPackages?: { onnxruntime?: boolean };
};

// Static immutable host topology cache (never stores volatile free memory, load, or storage).
let cachedStaticProbe: { graphics: RawGpuProbeEntry[]; virtualization: VirtualizationProbe } | null = null;
let cachedFfmpegProbe: FfmpegProbeResult | null = null;

export function clearHardwareProbeCache() {
  cachedStaticProbe = null;
  cachedFfmpegProbe = null;
}

const MB = 1024 * 1024;

function bytesToMB(bytes: number | null | undefined): number | null {
  if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes < 0) return null;
  return Math.round(bytes / MB);
}

export function classifyCpuArchitecture(arch: string): CpuArchitecture {
  switch (arch) {
    case "x64":
    case "x86_64":
      return "x64";
    case "arm64":
    case "aarch64":
      return "arm64";
    case "ia32":
    case "x86":
      return "ia32";
    case "arm":
      return "arm";
    case "riscv64":
      return "riscv64";
    default:
      return "unknown";
  }
}

export function classifyCpuVendor(modelHint: string, arch: string, platform?: string): CpuVendor {
  const lower = modelHint.toLowerCase();
  if (/\bapple\b/.test(lower) || (platform === "darwin" && arch === "arm64")) return "apple";
  if (/\bamd\b|\bryzen\b|\bepyc\b|\bthreadripper\b|\bathlon\b/.test(lower)) return "amd";
  if (/\bintel\b|\bxeon\b|\bceleron\b|\bpentium\b|\bcore\b/.test(lower)) return "intel";
  if (/\barm\b|\bcortex\b|\bsnapdragon\b|\bqualcomm\b|\bneoverse\b|\bampere\b|\bapple\b/.test(lower)) return "arm";
  if (arch === "arm64" || arch === "arm") return "arm";
  return "unknown";
}

export function classifyGpuVendor(vendorHint: string, nameHint?: string): GpuVendor {
  const combined = `${vendorHint} ${nameHint ?? ""}`.toLowerCase();
  if (/ven_10de|0x10de|\bnvidia\b|\bgeforce\b|\bquadro\b|\btesla\b/.test(combined)) return "nvidia";
  if (/ven_1002|0x1002|\bamd\b|\bati\b|\bradeon\b|\badvanced micro devices\b/.test(combined)) return "amd";
  if (/ven_8086|0x8086|\bintel\b|\buhd\b|\biris\b|\barc\b/.test(combined)) return "intel";
  if (/\bapple\b/.test(combined)) return "apple";
  if (vendorHint.trim() && vendorHint.trim().toLowerCase() !== "unknown") return "other";
  return "unknown";
}

export function classifyGpuFormFactor(vendor: GpuVendor, raw: RawGpuProbeEntry, targetOs: OperatingSystem): GpuFormFactor {
  if (raw.virtual) return "virtual";
  if (raw.unifiedMemory || (vendor === "apple" && targetOs === "macos")) return "unified";
  const name = (raw.nameHint ?? "").toLowerCase();
  if (vendor === "intel") {
    if (/\barc\b/.test(name)) return "discrete";
    if (/\buhd\b|\biris\b|\bhd graphics\b|\bgraphics\b/.test(name)) return "integrated";
    const memMB = bytesToMB(raw.memoryBytes);
    if (memMB !== null && memMB >= 4096) return "discrete";
    return "integrated";
  }
  if (vendor === "amd") {
    if (/\bradeon\(tm\)\s*graphics\b|\bvega\b|\bapu\b/.test(name) && (bytesToMB(raw.memoryBytes) ?? 0) <= 2048) {
      return "integrated";
    }
    return "discrete";
  }
  if (vendor === "nvidia") return "discrete";
  if (vendor === "apple") return "unified";
  return "unknown";
}

export function classifyMemoryTier(totalMB: number): MemoryTier {
  if (totalMB < 8192) return "constrained";
  if (totalMB < 16384) return "standard";
  if (totalMB < 32768) return "high";
  return "workstation";
}

function ratioToPressure(ratio: number): PressureLevel {
  if (ratio >= 0.9) return "critical";
  if (ratio >= 0.75) return "high";
  if (ratio >= 0.55) return "moderate";
  return "low";
}

export function computePressure(
  totalMB: number,
  availableMB: number,
  cpuLoadRatio: number,
  storageAvailableMB: number | null,
): ResourcePressure {
  const safeTotal = Math.max(1, totalMB);
  const clampedAvail = Math.max(0, Math.min(safeTotal, availableMB));
  const memoryUtilization = Number(((safeTotal - clampedAvail) / safeTotal).toFixed(3));
  const clampedLoad = Number(Math.max(0, cpuLoadRatio).toFixed(3));
  let storagePressure: PressureLevel | "unknown" = "unknown";
  if (storageAvailableMB !== null) {
    if (storageAvailableMB < 1024) storagePressure = "critical";
    else if (storageAvailableMB < 5120) storagePressure = "high";
    else if (storageAvailableMB < 20480) storagePressure = "moderate";
    else storagePressure = "low";
  }
  return {
    memoryUtilization,
    memoryPressure: ratioToPressure(memoryUtilization),
    cpuLoadRatio: clampedLoad,
    cpuPressure: ratioToPressure(Math.min(1, clampedLoad)),
    storageAvailableMB,
    storagePressure,
  };
}

function hasOptionalPackage(name: string): boolean {
  try {
    require.resolve(name);
    return true;
  } catch {
    return false;
  }
}

type FfmpegProbeResult = {
  present: boolean;
  hwaccels: Set<string>;
  encoders: Set<string>;
};

async function probeFfmpeg(exec: ExecFn | undefined): Promise<FfmpegProbeResult> {
  const empty: FfmpegProbeResult = { present: false, hwaccels: new Set(), encoders: new Set() };
  try {
    const run = exec
      ? (args: string[]) => exec("ffmpeg", args, { timeout: 2500, windowsHide: true })
      : (args: string[]) => defaultExec("ffmpeg", args, { timeout: 2500, windowsHide: true, encoding: "utf8" });
    const [accelOut, encOut] = await Promise.all([
      run(["-hide_banner", "-hwaccels"]),
      run(["-hide_banner", "-encoders"]),
    ]);
    const hwaccels = new Set(
      accelOut.stdout
        .split(/\r?\n/)
        .map(line => line.trim().toLowerCase())
        .filter(line => line && !line.startsWith("hardware")),
    );
    const encoders = new Set<string>();
    for (const line of encOut.stdout.split(/\r?\n/)) {
      const match = line.match(/^\s*[VAS.][F.][S.][X.][B.][D.]\s+([a-z0-9_]+)\s/i);
      if (match) encoders.add(match[1].toLowerCase());
    }
    return { present: true, hwaccels, encoders };
  } catch {
    return empty;
  }
}

function apisForDevice(
  vendor: GpuVendor,
  formFactor: GpuFormFactor,
  targetOs: OperatingSystem,
  driverCompatible: boolean | "unknown",
  deviceNodePresent: boolean | undefined,
): AccelerationBackendId[] {
  if (formFactor === "virtual" || driverCompatible === false) return [];
  const apis = new Set<AccelerationBackendId>();

  if (vendor === "nvidia") {
    if (targetOs === "windows" || targetOs === "linux") {
      apis.add("cuda");
      apis.add("nvenc");
      apis.add("nvdec");
    }
    if (targetOs === "windows") apis.add("directml");
    if (targetOs === "linux" && deviceNodePresent) apis.add("vaapi");
    apis.add("vulkan");
    apis.add("opencl");
  } else if (vendor === "amd") {
    if (targetOs === "windows") {
      apis.add("amf");
      apis.add("directml");
    }
    if (targetOs === "linux" && deviceNodePresent) apis.add("vaapi");
    if (targetOs === "macos") {
      apis.add("metal");
      apis.add("videotoolbox");
    }
    apis.add("vulkan");
    apis.add("opencl");
  } else if (vendor === "intel") {
    if (targetOs === "windows") {
      apis.add("qsv");
      apis.add("directml");
    }
    if (targetOs === "linux") {
      apis.add("qsv");
      if (deviceNodePresent) apis.add("vaapi");
    }
    if (targetOs === "macos") {
      apis.add("videotoolbox");
      apis.add("metal");
    }
    apis.add("vulkan");
    apis.add("opencl");
  } else if (vendor === "apple" && targetOs === "macos") {
    apis.add("metal");
    apis.add("videotoolbox");
  } else if (vendor === "other") {
    if (targetOs === "windows") apis.add("directml");
    if (targetOs === "linux" && deviceNodePresent) apis.add("vaapi");
    apis.add("vulkan");
    apis.add("opencl");
  }

  return [...apis];
}

function buildAccelerationApis(
  targetOs: OperatingSystem,
  devices: GraphicsDevice[],
  ffmpeg: FfmpegProbeResult,
  onnxPresent: boolean,
): AccelerationApiStatus[] {
  const deviceApis = new Set<AccelerationBackendId>(devices.flatMap(device => device.supportedApis));
  const hasHardwareGpu = devices.some(device => device.formFactor !== "virtual" && device.driverCompatible !== false);

  return ALL_ACCELERATION_BACKENDS.map(id => {
    if (id === "cpu") {
      return { id, available: true, reason: "Universal CPU execution fallback.", optionalDependencyPresent: true };
    }
    if (id === "onnxruntime") {
      return {
        id,
        available: onnxPresent,
        reason: onnxPresent
          ? "Optional onnxruntime-node package detected locally."
          : "Optional onnxruntime-node package is not installed.",
        optionalDependencyPresent: onnxPresent,
      };
    }
    if (!hasHardwareGpu) {
      return { id, available: false, reason: "No compatible non-virtual GPU device detected.", optionalDependencyPresent: false };
    }
    if (id === "cuda" || id === "nvenc" || id === "nvdec") {
      const supported = deviceApis.has(id);
      if (!supported) {
        return { id, available: false, reason: "No compatible NVIDIA GPU detected for this OS.", optionalDependencyPresent: false };
      }
      const ffmpegHit = id === "nvenc"
        ? [...ffmpeg.encoders].some(enc => enc.includes("nvenc"))
        : ffmpeg.hwaccels.has("cuda") || ffmpeg.hwaccels.has("nvdec");
      return {
        id,
        available: true,
        reason: ffmpeg.present && ffmpegHit
          ? "NVIDIA hardware and matching FFmpeg acceleration detected."
          : "Compatible NVIDIA hardware detected; runtime SDK/driver verified on execution.",
        optionalDependencyPresent: ffmpegHit,
      };
    }
    if (id === "amf") {
      const supported = deviceApis.has("amf");
      const ffmpegHit = [...ffmpeg.encoders].some(enc => enc.includes("_amf"));
      return {
        id,
        available: supported,
        reason: supported
          ? (ffmpegHit ? "AMD AMF hardware and FFmpeg encoder detected." : "Compatible AMD GPU detected on Windows.")
          : targetOs === "windows" ? "No compatible AMD GPU detected." : "AMD AMF is supported only on Windows.",
        optionalDependencyPresent: ffmpegHit,
      };
    }
    if (id === "qsv") {
      const supported = deviceApis.has("qsv");
      const ffmpegHit = ffmpeg.hwaccels.has("qsv") || [...ffmpeg.encoders].some(enc => enc.includes("_qsv"));
      return {
        id,
        available: supported,
        reason: supported
          ? (ffmpegHit ? "Intel Quick Sync hardware and FFmpeg support detected." : "Compatible Intel GPU detected.")
          : "No compatible Intel GPU detected for Quick Sync.",
        optionalDependencyPresent: ffmpegHit,
      };
    }
    if (id === "vaapi") {
      const supported = deviceApis.has("vaapi");
      const ffmpegHit = ffmpeg.hwaccels.has("vaapi") || [...ffmpeg.encoders].some(enc => enc.includes("_vaapi"));
      return {
        id,
        available: supported,
        reason: supported
          ? (ffmpegHit ? "Linux VA-API render node and FFmpeg support detected." : "Linux DRM render node detected.")
          : targetOs === "linux" ? "No accessible Linux DRM render node detected." : "VA-API is supported only on Linux.",
        optionalDependencyPresent: ffmpegHit,
      };
    }
    if (id === "videotoolbox") {
      const supported = deviceApis.has("videotoolbox");
      const ffmpegHit = ffmpeg.hwaccels.has("videotoolbox") || [...ffmpeg.encoders].some(enc => enc.includes("_videotoolbox"));
      return {
        id,
        available: supported,
        reason: supported
          ? (ffmpegHit ? "Apple VideoToolbox and FFmpeg support detected." : "Apple VideoToolbox available on macOS.")
          : "VideoToolbox is supported only on macOS.",
        optionalDependencyPresent: ffmpegHit,
      };
    }
    if (id === "metal") {
      const supported = deviceApis.has("metal");
      return {
        id,
        available: supported,
        reason: supported ? "Metal-capable GPU detected on macOS." : "Metal is supported only on macOS.",
        optionalDependencyPresent: false,
      };
    }
    if (id === "directml") {
      const supported = deviceApis.has("directml");
      return {
        id,
        available: supported,
        reason: supported ? "DirectML-capable GPU detected on Windows." : "DirectML is supported only on Windows with a compatible GPU.",
        optionalDependencyPresent: false,
      };
    }
    if (id === "vulkan") {
      const supported = deviceApis.has("vulkan");
      const ffmpegHit = ffmpeg.hwaccels.has("vulkan");
      return {
        id,
        available: supported,
        reason: supported
          ? (ffmpegHit ? "Vulkan-capable GPU and FFmpeg hwaccel detected." : "GPU detected with potential Vulkan Compute support.")
          : "No compatible GPU detected for Vulkan Compute.",
        optionalDependencyPresent: ffmpegHit,
      };
    }
    // opencl
    const supported = deviceApis.has("opencl");
    const ffmpegHit = ffmpeg.hwaccels.has("opencl");
    return {
      id,
      available: supported,
      reason: supported
        ? (ffmpegHit ? "OpenCL-capable GPU and FFmpeg hwaccel detected." : "GPU detected with potential OpenCL support.")
        : "No compatible GPU detected for OpenCL.",
      optionalDependencyPresent: ffmpegHit,
    };
  });
}

function buildCodecSupport(apis: AccelerationApiStatus[]): CodecSupport[] {
  const available = new Set(apis.filter(api => api.available).map(api => api.id));
  const mediaBackends: Record<HardwareCodec, { encode: AccelerationBackendId[]; decode: AccelerationBackendId[] }> = {
    h264: {
      encode: ["nvenc", "videotoolbox", "qsv", "amf", "vaapi", "cpu"],
      decode: ["nvdec", "videotoolbox", "qsv", "amf", "vaapi", "cpu"],
    },
    hevc: {
      encode: ["nvenc", "videotoolbox", "qsv", "amf", "vaapi", "cpu"],
      decode: ["nvdec", "videotoolbox", "qsv", "amf", "vaapi", "cpu"],
    },
    av1: {
      encode: ["nvenc", "qsv", "amf", "vaapi", "cpu"],
      decode: ["nvdec", "videotoolbox", "qsv", "amf", "vaapi", "cpu"],
    },
    vp9: {
      encode: ["vaapi", "qsv", "cpu"],
      decode: ["nvdec", "videotoolbox", "qsv", "amf", "vaapi", "cpu"],
    },
    prores: {
      encode: ["videotoolbox", "cpu"],
      decode: ["videotoolbox", "cpu"],
    },
  };

  return ALL_HARDWARE_CODECS.map(codec => {
    const spec = mediaBackends[codec];
    const enc = spec.encode.filter(id => available.has(id));
    const dec = spec.decode.filter(id => available.has(id));
    const merged = [...new Set([...enc, ...dec])];
    return {
      codec,
      encode: enc.length > 0,
      decode: dec.length > 0,
      backends: merged,
    };
  });
}

export async function discoverHardwareCapabilities(options: HardwareDiscoveryOptions = {}): Promise<CapabilityProfile> {
  const nodePlatform = options.platform ?? process.platform;
  const adapter = options.adapter ?? getPlatformAdapter(nodePlatform);
  const arch = classifyCpuArchitecture(options.arch ?? process.arch);

  const cpus = os.cpus();
  const cpuModelHint = options.cpuModelHint ?? cpus[0]?.model ?? "";
  const logicalCores = Math.max(1, options.logicalCores ?? (cpus.length || 1));
  const physicalCores = options.physicalCores !== undefined ? options.physicalCores : null;
  const cpuVendor = classifyCpuVendor(cpuModelHint, arch, nodePlatform);

  const totalBytes = Math.max(0, options.totalMemoryBytes ?? os.totalmem());
  const probedFreeBytes = options.freeMemoryBytes === undefined && adapter.probeAvailableMemoryBytes
    ? await adapter.probeAvailableMemoryBytes(options.exec)
    : null;
  const freeBytes = Math.max(0, options.freeMemoryBytes ?? (probedFreeBytes !== null ? Math.min(totalBytes, probedFreeBytes) : os.freemem()));
  const totalMB = bytesToMB(totalBytes) ?? 0;
  const availableMB = bytesToMB(freeBytes) ?? 0;
  const memoryTier = classifyMemoryTier(totalMB);

  const load1m = options.loadAverage1m ?? (nodePlatform === "win32" ? 0 : (os.loadavg()[0] ?? 0));
  const cpuLoadRatio = logicalCores > 0 ? load1m / logicalCores : 0;

  const canUseStaticCache = !options.bypassCache
    && options.platform === undefined
    && options.adapter === undefined
    && options.exec === undefined
    && options.graphicsProbeOverride === undefined
    && options.virtualizationOverride === undefined;

  async function loadStaticProbe(): Promise<{ graphics: RawGpuProbeEntry[]; virtualization: VirtualizationProbe }> {
    if (options.graphicsProbeOverride !== undefined || options.virtualizationOverride !== undefined) {
      const [graphics, virtualization] = await Promise.all([
        options.graphicsProbeOverride !== undefined
          ? Promise.resolve(options.graphicsProbeOverride)
          : adapter.probeGraphicsDevices(options.exec),
        options.virtualizationOverride !== undefined
          ? Promise.resolve(options.virtualizationOverride)
          : adapter.probeVirtualization(options.exec),
      ]);
      return { graphics, virtualization };
    }
    if (canUseStaticCache && cachedStaticProbe) return cachedStaticProbe;
    const snapshot = adapter.probeHardwareSnapshot
      ? await adapter.probeHardwareSnapshot(options.exec)
      : {
          graphics: await adapter.probeGraphicsDevices(options.exec),
          virtualization: await adapter.probeVirtualization(options.exec),
        };
    if (canUseStaticCache) cachedStaticProbe = snapshot;
    return snapshot;
  }

  async function loadFfmpegProbe(): Promise<FfmpegProbeResult> {
    if (options.skipExternalProbes) {
      return { present: false, hwaccels: new Set(), encoders: new Set() };
    }
    if (canUseStaticCache && cachedFfmpegProbe) return cachedFfmpegProbe;
    const result = await probeFfmpeg(options.exec);
    if (canUseStaticCache) cachedFfmpegProbe = result;
    return result;
  }

  const [staticProbe, storage, ffmpeg, discovered] = await Promise.all([
    loadStaticProbe(),
    options.storageOverride !== undefined
      ? Promise.resolve(options.storageOverride)
      : adapter.probeStorage(),
    loadFfmpegProbe(),
    options.discoveredApplications !== undefined
      ? Promise.resolve(options.discoveredApplications)
      : options.skipEditorDiscovery
        ? Promise.resolve([])
        : adapter.discoverApplications(options.env, options.exec).then(result => result.applications),
  ]);
  const rawGpus = staticProbe.graphics;
  const virtualization = staticProbe.virtualization;

  const devices: GraphicsDevice[] = rawGpus.map((raw, index) => {
    const vendor = classifyGpuVendor(raw.vendorHint, raw.nameHint);
    const formFactor = classifyGpuFormFactor(vendor, raw, adapter.os);
    const driverCompatible: boolean | "unknown" =
      raw.driverStatus === "compatible" ? true : raw.driverStatus === "incompatible" ? false : "unknown";
    const unifiedMemory = Boolean(raw.unifiedMemory || formFactor === "unified");
    const dedicatedMemoryMB = unifiedMemory ? null : bytesToMB(raw.memoryBytes);
    const sharedMemoryMB = bytesToMB(raw.sharedMemoryBytes);
    const supportedApis = apisForDevice(vendor, formFactor, adapter.os, driverCompatible, raw.deviceNodePresent);
    return {
      index,
      vendor,
      formFactor,
      dedicatedMemoryMB,
      sharedMemoryMB,
      unifiedMemory,
      driverCompatible,
      supportedApis,
    };
  });

  const nonVirtualDevices = devices.filter(device => device.formFactor !== "virtual");
  const discreteCount = nonVirtualDevices.filter(device => device.formFactor === "discrete").length;
  const integratedCount = nonVirtualDevices.filter(
    device => device.formFactor === "integrated" || device.formFactor === "unified",
  ).length;
  const cpuOnly = nonVirtualDevices.length === 0;
  const multiGpu = nonVirtualDevices.length > 1;

  const onnxPresent = options.optionalPackages?.onnxruntime ?? hasOptionalPackage("onnxruntime-node");
  const accelerationApis = buildAccelerationApis(adapter.os, devices, ffmpeg, onnxPresent);
  const codecs = buildCodecSupport(accelerationApis);

  const storageTotalMB = bytesToMB(storage.totalBytes);
  const storageAvailableMB = bytesToMB(storage.availableBytes);
  const pressure = computePressure(totalMB, availableMB, cpuLoadRatio, storageAvailableMB);

  const editors: EditorCapability[] = applications.map(application => {
    const support = adapter.nativeEditorSupport(application);
    const entry = discovered.find(item => item.application === application);
    return {
      application,
      platformSupported: support.supported,
      automationInterface: support.automationInterface,
      detected: Boolean(entry && entry.candidates.length > 0),
      backendConfigured: Boolean(backendSpec(application)),
      liveConnectivityVerified: false,
    };
  });

  return {
    schemaVersion: "1.0",
    platform: {
      os: adapter.os,
      nodePlatform: adapter.nodePlatform,
      architecture: arch,
    },
    environment: {
      virtualized: virtualization.virtualized,
      virtualizationKind: virtualization.kind,
      cpuOnly,
      multiGpu,
    },
    cpu: {
      vendor: cpuVendor,
      architecture: arch,
      physicalCores,
      logicalCores,
    },
    memory: {
      totalMB,
      availableMB,
      tier: memoryTier,
    },
    graphics: {
      deviceCount: devices.length,
      discreteCount,
      integratedCount,
      multiGpu,
      devices,
    },
    codecs,
    accelerationApis,
    storage: {
      totalMB: storageTotalMB,
      availableMB: storageAvailableMB,
    },
    pressure,
    editors,
    privacy: {
      hardwareIdentifiersOmitted: true,
      telemetryEnabled: false,
    },
  };
}

export function stableHardwareSummary(
  profile: CapabilityProfile,
  executionProfile: string = "adaptive",
): StableHardwareSummary {
  return {
    schemaVersion: "1.0",
    executionProfile,
    platform: {
      os: profile.platform.os,
      architecture: profile.platform.architecture,
    },
    environment: { ...profile.environment },
    cpu: { ...profile.cpu },
    memory: {
      totalMB: profile.memory.totalMB,
      tier: profile.memory.tier,
    },
    graphics: {
      deviceCount: profile.graphics.deviceCount,
      discreteCount: profile.graphics.discreteCount,
      integratedCount: profile.graphics.integratedCount,
      multiGpu: profile.graphics.multiGpu,
      devices: profile.graphics.devices.map(device => ({
        ...device,
        supportedApis: [...device.supportedApis],
      })),
    },
    availableAccelerationApis: profile.accelerationApis.filter(api => api.available).map(api => api.id),
    privacy: {
      hardwareIdentifiersOmitted: true,
      telemetryEnabled: false,
    },
  };
}
