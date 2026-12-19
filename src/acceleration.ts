import { performance } from "node:perf_hooks";
import type { AccelerationBackendId, CapabilityProfile, GpuVendor, HardwareCodec } from "./hardware.js";
import type { OperatingSystem } from "./platform.js";
import type { ResolvedExecutionProfile } from "./profiles.js";

export type AccelerationCategory = "cpu" | "media" | "compute" | "inference";

export type AccelerationBackendMetadata = {
  id: AccelerationBackendId;
  purpose: string;
  category: AccelerationCategory;
  supportedPlatforms: OperatingSystem[];
  vendors: GpuVendor[] | "any";
  optionalDependency: string | null;
  licenseClass: string;
  mandatoryForCore: false;
  builtInFallback: boolean;
};

export const ACCELERATION_CATALOG: Record<AccelerationBackendId, AccelerationBackendMetadata> = {
  cpu: {
    id: "cpu",
    purpose: "Universal software fallback execution",
    category: "cpu",
    supportedPlatforms: ["windows", "macos", "linux", "unknown"],
    vendors: "any",
    optionalDependency: null,
    licenseClass: "built-in",
    mandatoryForCore: false,
    builtInFallback: true,
  },
  cuda: {
    id: "cuda",
    purpose: "Optional NVIDIA general-purpose GPU computation",
    category: "compute",
    supportedPlatforms: ["windows", "linux"],
    vendors: ["nvidia"],
    optionalDependency: "NVIDIA CUDA Toolkit / driver runtime",
    licenseClass: "proprietary-optional",
    mandatoryForCore: false,
    builtInFallback: false,
  },
  nvenc: {
    id: "nvenc",
    purpose: "NVIDIA hardware video encoding",
    category: "media",
    supportedPlatforms: ["windows", "linux"],
    vendors: ["nvidia"],
    optionalDependency: "NVIDIA Video Codec SDK / FFmpeg nvenc",
    licenseClass: "proprietary-optional",
    mandatoryForCore: false,
    builtInFallback: false,
  },
  nvdec: {
    id: "nvdec",
    purpose: "NVIDIA hardware video decoding",
    category: "media",
    supportedPlatforms: ["windows", "linux"],
    vendors: ["nvidia"],
    optionalDependency: "NVIDIA Video Codec SDK / FFmpeg nvdec",
    licenseClass: "proprietary-optional",
    mandatoryForCore: false,
    builtInFallback: false,
  },
  amf: {
    id: "amf",
    purpose: "AMD Advanced Media Framework encoding and decoding",
    category: "media",
    supportedPlatforms: ["windows"],
    vendors: ["amd"],
    optionalDependency: "AMD AMF runtime / FFmpeg amf",
    licenseClass: "mit-sdk-proprietary-driver",
    mandatoryForCore: false,
    builtInFallback: false,
  },
  qsv: {
    id: "qsv",
    purpose: "Intel Quick Sync Video encoding and decoding",
    category: "media",
    supportedPlatforms: ["windows", "linux"],
    vendors: ["intel"],
    optionalDependency: "Intel oneVPL / Media SDK / FFmpeg qsv",
    licenseClass: "mit-open-optional",
    mandatoryForCore: false,
    builtInFallback: false,
  },
  vaapi: {
    id: "vaapi",
    purpose: "Linux Video Acceleration API media acceleration",
    category: "media",
    supportedPlatforms: ["linux"],
    vendors: "any",
    optionalDependency: "libva / DRM render node / FFmpeg vaapi",
    licenseClass: "mit-open-optional",
    mandatoryForCore: false,
    builtInFallback: false,
  },
  videotoolbox: {
    id: "videotoolbox",
    purpose: "Apple VideoToolbox media acceleration",
    category: "media",
    supportedPlatforms: ["macos"],
    vendors: ["apple", "intel", "amd"],
    optionalDependency: "macOS VideoToolbox framework",
    licenseClass: "os-framework-optional",
    mandatoryForCore: false,
    builtInFallback: false,
  },
  metal: {
    id: "metal",
    purpose: "Apple Metal GPU computation",
    category: "compute",
    supportedPlatforms: ["macos"],
    vendors: ["apple", "intel", "amd"],
    optionalDependency: "macOS Metal framework",
    licenseClass: "os-framework-optional",
    mandatoryForCore: false,
    builtInFallback: false,
  },
  vulkan: {
    id: "vulkan",
    purpose: "Cross-vendor Vulkan GPU computation",
    category: "compute",
    supportedPlatforms: ["windows", "linux", "macos"],
    vendors: "any",
    optionalDependency: "Vulkan ICD loader / runtime",
    licenseClass: "apache-2.0-optional",
    mandatoryForCore: false,
    builtInFallback: false,
  },
  directml: {
    id: "directml",
    purpose: "Windows DirectML hardware ML acceleration",
    category: "inference",
    supportedPlatforms: ["windows"],
    vendors: "any",
    optionalDependency: "Windows DirectML runtime",
    licenseClass: "os-framework-optional",
    mandatoryForCore: false,
    builtInFallback: false,
  },
  opencl: {
    id: "opencl",
    purpose: "Optional heterogeneous OpenCL computation",
    category: "compute",
    supportedPlatforms: ["windows", "linux", "macos"],
    vendors: "any",
    optionalDependency: "OpenCL ICD loader / vendor runtime",
    licenseClass: "open-standard-optional",
    mandatoryForCore: false,
    builtInFallback: false,
  },
  onnxruntime: {
    id: "onnxruntime",
    purpose: "Portable ONNX Runtime ML inference execution",
    category: "inference",
    supportedPlatforms: ["windows", "linux", "macos"],
    vendors: "any",
    optionalDependency: "onnxruntime-node (optional peer)",
    licenseClass: "mit-open-optional",
    mandatoryForCore: false,
    builtInFallback: false,
  },
};

export type AccelerationMaturityState =
  | "CATALOGUED"
  | "DISCOVERABLE"
  | "RUNTIME_AVAILABLE"
  | "EXECUTION_IMPLEMENTED"
  | "EXECUTION_VERIFIED"
  | "OUTPUT_VERIFIED"
  | "UNSUPPORTED";

export type AccelerationAuditEntry = {
  id: AccelerationBackendId;
  purpose: string;
  category: AccelerationCategory;
  maturityState: AccelerationMaturityState;
  catalogued: true;
  discoverable: boolean;
  hardwareDetected: boolean;
  runtimeAvailable: boolean;
  executionImplemented: boolean;
  executionVerified: boolean;
  outputVerified: boolean;
  reason: string;
};

export type AccelerationRuntimeEvidence = {
  ffmpegAvailable?: boolean;
  ffmpegEncoders?: string[];
  ffmpegHwaccels?: string[];
  verifiedBackends?: AccelerationBackendId[];
  outputVerifiedBackends?: AccelerationBackendId[];
};

const FFMPEG_MEDIA_BACKENDS = new Set<AccelerationBackendId>([
  "nvenc", "nvdec", "amf", "qsv", "vaapi", "videotoolbox",
]);

function ffmpegMatchesBackend(
  id: AccelerationBackendId,
  encoders: Set<string>,
  hwaccels: Set<string>,
): boolean {
  if (id === "nvenc") return [...encoders].some(e => e.includes("nvenc"));
  if (id === "nvdec") return hwaccels.has("cuda") || hwaccels.has("nvdec");
  if (id === "amf") return [...encoders].some(e => e.includes("_amf"));
  if (id === "qsv") return hwaccels.has("qsv") || [...encoders].some(e => e.includes("_qsv"));
  if (id === "vaapi") return hwaccels.has("vaapi") || [...encoders].some(e => e.includes("_vaapi"));
  if (id === "videotoolbox") return hwaccels.has("videotoolbox") || [...encoders].some(e => e.includes("_videotoolbox"));
  return false;
}

export function auditAccelerationCapabilities(
  capability: CapabilityProfile,
  evidence: AccelerationRuntimeEvidence = {},
): AccelerationAuditEntry[] {
  const apiMap = new Map(capability.accelerationApis.map(api => [api.id, api]));
  const encoders = new Set((evidence.ffmpegEncoders ?? []).map(e => e.toLowerCase()));
  const hwaccels = new Set((evidence.ffmpegHwaccels ?? []).map(h => h.toLowerCase()));
  const verified = new Set<AccelerationBackendId>(evidence.verifiedBackends ?? []);
  const outputVerified = new Set<AccelerationBackendId>(evidence.outputVerifiedBackends ?? []);

  return (Object.keys(ACCELERATION_CATALOG) as AccelerationBackendId[]).map(id => {
    const meta = ACCELERATION_CATALOG[id];
    const status = apiMap.get(id);
    const platformSupported = meta.supportedPlatforms.includes(capability.platform.os);
    const hardwareDetected = id === "cpu" ? true : Boolean(status?.available && platformSupported);
    const isOutputVerified = outputVerified.has(id);
    const isExecutionVerified = verified.has(id) || isOutputVerified;

    if (id === "cpu") {
      const maturityState: AccelerationMaturityState = isOutputVerified
        ? "OUTPUT_VERIFIED"
        : isExecutionVerified
          ? "EXECUTION_VERIFIED"
          : "EXECUTION_IMPLEMENTED";
      return {
        id,
        purpose: meta.purpose,
        category: meta.category,
        maturityState,
        catalogued: true,
        discoverable: true,
        hardwareDetected: true,
        runtimeAvailable: true,
        executionImplemented: true,
        executionVerified: isExecutionVerified,
        outputVerified: isOutputVerified,
        reason: isOutputVerified
          ? "Built-in CPU Y4M/WAV processing executed and output fidelity verified."
          : "Built-in universal CPU fallback execution is implemented.",
      };
    }

    if (id === "onnxruntime") {
      const runtimeAvailable = Boolean(status?.optionalDependencyPresent);
      return {
        id,
        purpose: meta.purpose,
        category: meta.category,
        maturityState: runtimeAvailable ? "RUNTIME_AVAILABLE" : "DISCOVERABLE",
        catalogued: true,
        discoverable: true,
        hardwareDetected: true,
        runtimeAvailable,
        executionImplemented: false,
        executionVerified: false,
        outputVerified: false,
        reason: runtimeAvailable
          ? "Optional onnxruntime-node package detected locally; inference execution adapter is not implemented in core."
          : "Optional onnxruntime-node package is not installed.",
      };
    }

    if (!platformSupported) {
      return {
        id,
        purpose: meta.purpose,
        category: meta.category,
        maturityState: "UNSUPPORTED",
        catalogued: true,
        discoverable: true,
        hardwareDetected: false,
        runtimeAvailable: false,
        executionImplemented: FFMPEG_MEDIA_BACKENDS.has(id),
        executionVerified: false,
        outputVerified: false,
        reason: `Backend '${id}' is unsupported on operating system '${capability.platform.os}'.`,
      };
    }

    if (FFMPEG_MEDIA_BACKENDS.has(id)) {
      const ffmpegHit = Boolean(evidence.ffmpegAvailable) && ffmpegMatchesBackend(id, encoders, hwaccels);
      const runtimeAvailable = hardwareDetected && ffmpegHit;
      let maturityState: AccelerationMaturityState = "UNSUPPORTED";
      let reason: string;
      if (!hardwareDetected) {
        maturityState = "UNSUPPORTED";
        reason = status?.reason ?? `No compatible hardware detected for '${id}'.`;
      } else if (!runtimeAvailable) {
        maturityState = "DISCOVERABLE";
        reason = evidence.ffmpegAvailable
          ? `Hardware detected, but installed FFmpeg does not expose '${id}'.`
          : `Hardware detected, but optional FFmpeg runtime required for '${id}' execution is not installed.`;
      } else if (isOutputVerified) {
        maturityState = "OUTPUT_VERIFIED";
        reason = `Hardware, FFmpeg '${id}' runtime, execution, and output verification passed.`;
      } else if (isExecutionVerified) {
        maturityState = "EXECUTION_VERIFIED";
        reason = `Hardware and FFmpeg '${id}' execution verified.`;
      } else {
        maturityState = "EXECUTION_IMPLEMENTED";
        reason = `Hardware and FFmpeg '${id}' runtime detected; execution adapter implemented but unverified on live media.`;
      }
      return {
        id,
        purpose: meta.purpose,
        category: meta.category,
        maturityState,
        catalogued: true,
        discoverable: true,
        hardwareDetected,
        runtimeAvailable,
        executionImplemented: true,
        executionVerified: isExecutionVerified,
        outputVerified: isOutputVerified,
        reason,
      };
    }

    // Vendor compute/ML SDKs (cuda, metal, vulkan, directml, opencl): intentionally not bundled in core.
    return {
      id,
      purpose: meta.purpose,
      category: meta.category,
      maturityState: hardwareDetected ? "DISCOVERABLE" : "UNSUPPORTED",
      catalogued: true,
      discoverable: true,
      hardwareDetected,
      runtimeAvailable: false,
      executionImplemented: false,
      executionVerified: false,
      outputVerified: false,
      reason: hardwareDetected
        ? `Compatible GPU detected; optional '${id}' execution runtime is intentionally not bundled or implemented in core.`
        : status?.reason ?? `No compatible hardware detected for '${id}'.`,
    };
  });
}

export type QualityContract = {
  resolution?: { width: number; height: number };
  colorSpace?: string;
  bitDepth?: number;
  audioSampleRate?: number;
  audioChannels?: number;
};

export type WorkloadKind =
  | "media_decode"
  | "media_encode"
  | "timeline_analysis"
  | "proxy_generation"
  | "render"
  | "editor_dispatch"
  | "inference";

export type AccelerationWorkload = {
  kind: WorkloadKind;
  codec?: HardwareCodec;
  qualityTarget?: QualityContract;
  requiredBackend?: AccelerationBackendId;
  allowSoftwareFallback?: boolean;
};

export type AccelerationExecutionSuccess = {
  ok: true;
  backendUsed: AccelerationBackendId;
  accelerated: boolean;
  fallbackOccurred: boolean;
  fallbackReason?: string;
  outputVerified: boolean;
  outputQuality?: QualityContract;
  elapsedMs: number;
  result?: unknown;
};

export type AccelerationExecutionFailure = {
  ok: false;
  code:
    | "UNSUPPORTED_CAPABILITY"
    | "QUALITY_PRESERVATION_VIOLATION"
    | "RESOURCE_EXHAUSTION_PREVENTED"
    | "CANCELLED"
    | "EXECUTION_FAILED";
  message: string;
  checkedBackends: AccelerationBackendId[];
  fallbackOccurred: boolean;
  fallbackReason?: string;
  elapsedMs: number;
};

export type AccelerationExecutionResult = AccelerationExecutionSuccess | AccelerationExecutionFailure;

export type BackendExecutor = (
  backend: AccelerationBackendId,
  workload: AccelerationWorkload,
  signal?: AbortSignal,
) => Promise<{ outputQuality?: QualityContract; data?: unknown }>;

function defaultOrderForWorkload(kind: WorkloadKind): AccelerationBackendId[] {
  switch (kind) {
    case "media_encode":
      return ["nvenc", "videotoolbox", "qsv", "amf", "vaapi", "cpu"];
    case "media_decode":
      return ["nvdec", "videotoolbox", "qsv", "amf", "vaapi", "cpu"];
    case "proxy_generation":
    case "render":
      return ["nvenc", "videotoolbox", "qsv", "amf", "vaapi", "metal", "cuda", "vulkan", "opencl", "cpu"];
    case "inference":
      return ["onnxruntime", "directml", "metal", "cuda", "vulkan", "opencl", "cpu"];
    case "timeline_analysis":
    case "editor_dispatch":
    default:
      return ["cpu"];
  }
}

export function selectCandidateBackends(
  workload: AccelerationWorkload,
  capability: CapabilityProfile,
  profile: ResolvedExecutionProfile,
  options?: { requireExecutableRuntime?: boolean; runtimeEvidence?: AccelerationRuntimeEvidence },
): { candidates: AccelerationBackendId[]; rejected: { id: AccelerationBackendId; reason: string }[] } {
  const apiStatusMap = new Map(capability.accelerationApis.map(api => [api.id, api]));
  const auditMap = options?.requireExecutableRuntime
    ? new Map(auditAccelerationCapabilities(capability, options.runtimeEvidence).map(entry => [entry.id, entry]))
    : undefined;
  const rejected: { id: AccelerationBackendId; reason: string }[] = [];

  const allowFallback = workload.allowSoftwareFallback !== false;

  let ordered: AccelerationBackendId[];
  if (workload.requiredBackend) {
    ordered = [workload.requiredBackend];
  } else {
    const defaults = defaultOrderForWorkload(workload.kind);
    if (profile.preferredBackends?.length) {
      const preferredFiltered = profile.preferredBackends.filter(id => defaults.includes(id));
      const remaining = defaults.filter(id => !preferredFiltered.includes(id));
      ordered = [...preferredFiltered, ...remaining];
    } else {
      ordered = defaults;
    }
  }

  // Quality profile places higher-fidelity paths carefully while still permitting verified acceleration.
  if (profile.preferHighFidelityPath && !workload.requiredBackend && ordered.includes("cpu")) {
    ordered = [...ordered.filter(id => id !== "cpu"), "cpu"];
  }

  const codecInfo = workload.codec
    ? capability.codecs.find(entry => entry.codec === workload.codec)
    : undefined;

  const candidates: AccelerationBackendId[] = [];
  for (const id of ordered) {
    if (id === "cpu") {
      if (!workload.requiredBackend && !allowFallback) {
        rejected.push({ id, reason: "Software fallback disabled by workload." });
        continue;
      }
      candidates.push("cpu");
      continue;
    }

    if (!profile.allowGpu) {
      rejected.push({ id, reason: `GPU acceleration disabled by execution profile '${profile.name}'.` });
      continue;
    }

    const meta = ACCELERATION_CATALOG[id];
    if (!meta.supportedPlatforms.includes(capability.platform.os)) {
      rejected.push({ id, reason: `Backend '${id}' is not supported on '${capability.platform.os}'.` });
      continue;
    }

    const status = apiStatusMap.get(id);
    if (!status || !status.available) {
      rejected.push({ id, reason: status?.reason ?? `Backend '${id}' is unavailable on this host.` });
      continue;
    }

    if (auditMap) {
      const audit = auditMap.get(id);
      if (!audit || !audit.runtimeAvailable || !audit.executionImplemented) {
        rejected.push({
          id,
          reason: audit?.reason ?? `Backend '${id}' lacks a verified executable runtime on this host.`,
        });
        continue;
      }
    }

    if ((workload.kind === "media_encode" || workload.kind === "media_decode") && codecInfo) {
      if (!codecInfo.backends.includes(id)) {
        rejected.push({ id, reason: `Codec '${workload.codec}' is not mapped to backend '${id}'.` });
        continue;
      }
    }

    candidates.push(id);
  }

  return { candidates, rejected };
}

export function verifyOutputQuality(
  target: QualityContract | undefined,
  actual: QualityContract | undefined,
): { verified: boolean; violations: string[] } {
  if (!target) return { verified: true, violations: [] };
  if (!actual) {
    return { verified: false, violations: ["Missing output quality metadata required to verify target contract."] };
  }

  const violations: string[] = [];
  if (target.resolution) {
    if (!actual.resolution) {
      violations.push("Missing output resolution.");
    } else if (
      actual.resolution.width !== target.resolution.width ||
      actual.resolution.height !== target.resolution.height
    ) {
      violations.push(
        `Resolution mismatch: expected ${target.resolution.width}x${target.resolution.height}, got ${actual.resolution.width}x${actual.resolution.height}.`,
      );
    }
  }
  if (target.colorSpace && actual.colorSpace !== target.colorSpace) {
    violations.push(`Color space mismatch: expected '${target.colorSpace}', got '${actual.colorSpace ?? "missing"}'.`);
  }
  if (target.bitDepth !== undefined && (actual.bitDepth === undefined || actual.bitDepth < target.bitDepth)) {
    violations.push(`Bit depth downgraded: expected >= ${target.bitDepth}, got ${actual.bitDepth ?? "missing"}.`);
  }
  if (
    target.audioSampleRate !== undefined &&
    (actual.audioSampleRate === undefined || actual.audioSampleRate < target.audioSampleRate)
  ) {
    violations.push(
      `Audio sample rate downgraded: expected >= ${target.audioSampleRate}, got ${actual.audioSampleRate ?? "missing"}.`,
    );
  }
  if (
    target.audioChannels !== undefined &&
    (actual.audioChannels === undefined || actual.audioChannels < target.audioChannels)
  ) {
    violations.push(`Audio channels downgraded: expected >= ${target.audioChannels}, got ${actual.audioChannels ?? "missing"}.`);
  }

  return { verified: violations.length === 0, violations };
}

export async function executeWithGracefulDegradation(
  workload: AccelerationWorkload,
  capability: CapabilityProfile,
  profile: ResolvedExecutionProfile,
  executor: BackendExecutor,
  signal?: AbortSignal,
): Promise<AccelerationExecutionResult> {
  const start = performance.now();
  const elapsed = () => Number((performance.now() - start).toFixed(3));

  if (signal?.aborted) {
    return {
      ok: false,
      code: "CANCELLED",
      message: "Workload was cancelled before execution.",
      checkedBackends: [],
      fallbackOccurred: false,
      elapsedMs: elapsed(),
    };
  }

  const { candidates, rejected } = selectCandidateBackends(workload, capability, profile);
  if (!candidates.length) {
    const detail = rejected.length
      ? rejected.map(item => `${item.id}: ${item.reason}`).join("; ")
      : "No compatible execution backend available.";
    return {
      ok: false,
      code: "UNSUPPORTED_CAPABILITY",
      message: `No compatible execution backend exists for '${workload.kind}'. ${detail}`,
      checkedBackends: rejected.map(item => item.id),
      fallbackOccurred: false,
      elapsedMs: elapsed(),
    };
  }

  const checkedBackends: AccelerationBackendId[] = [];
  let fallbackOccurred = false;
  let fallbackReason: string | undefined;

  for (let i = 0; i < candidates.length; i++) {
    const backend = candidates[i];
    if (signal?.aborted) {
      return {
        ok: false,
        code: "CANCELLED",
        message: "Workload was cancelled during execution.",
        checkedBackends,
        fallbackOccurred,
        ...(fallbackReason ? { fallbackReason } : {}),
        elapsedMs: elapsed(),
      };
    }

    checkedBackends.push(backend);
    try {
      const outcome = await executor(backend, workload, signal);
      const verification = verifyOutputQuality(workload.qualityTarget, outcome.outputQuality);
      if (!verification.verified) {
        return {
          ok: false,
          code: "QUALITY_PRESERVATION_VIOLATION",
          message: `Output quality verification failed on backend '${backend}': ${verification.violations.join(" ")}`,
          checkedBackends,
          fallbackOccurred,
          ...(fallbackReason ? { fallbackReason } : {}),
          elapsedMs: elapsed(),
        };
      }
      return {
        ok: true,
        backendUsed: backend,
        accelerated: backend !== "cpu",
        fallbackOccurred,
        ...(fallbackReason ? { fallbackReason } : {}),
        outputVerified: verification.verified,
        ...(outcome.outputQuality ? { outputQuality: outcome.outputQuality } : {}),
        elapsedMs: elapsed(),
        result: outcome.data,
      };
    } catch (error) {
      if (signal?.aborted) {
        return {
          ok: false,
          code: "CANCELLED",
          message: "Workload was cancelled during execution.",
          checkedBackends,
          fallbackOccurred,
          ...(fallbackReason ? { fallbackReason } : {}),
          elapsedMs: elapsed(),
        };
      }
      const message = error instanceof Error ? error.message : "Execution backend error.";
      if (i < candidates.length - 1) {
        fallbackOccurred = true;
        fallbackReason = `Backend '${backend}' failed (${message}); degrading to '${candidates[i + 1]}'.`;
        continue;
      }
      return {
        ok: false,
        code: "EXECUTION_FAILED",
        message: `All compatible backends failed. Last error on '${backend}': ${message}`,
        checkedBackends,
        fallbackOccurred,
        ...(fallbackReason ? { fallbackReason } : {}),
        elapsedMs: elapsed(),
      };
    }
  }

  return {
    ok: false,
    code: "UNSUPPORTED_CAPABILITY",
    message: "No compatible execution backend succeeded.",
    checkedBackends,
    fallbackOccurred,
    ...(fallbackReason ? { fallbackReason } : {}),
    elapsedMs: elapsed(),
  };
}

const FORBIDDEN_CORE_DEP_PATTERN = /(?:cuda|nvidia|nvenc|nvdec|rocm|\bamf\b|directml|vulkan|opencl|onnxruntime|tensorrt|torch|cupy|metal-gpu|webgpu)/i;

export function verifyCoreDependencyIsolation(pkg: {
  dependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
}): { isolated: boolean; violations: string[] } {
  const violations: string[] = [];
  for (const name of Object.keys(pkg.dependencies ?? {})) {
    if (FORBIDDEN_CORE_DEP_PATTERN.test(name)) {
      violations.push(`Mandatory core dependency '${name}' appears hardware- or vendor-specific.`);
    }
  }
  return { isolated: violations.length === 0, violations };
}
