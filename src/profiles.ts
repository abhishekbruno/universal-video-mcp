import { ALL_ACCELERATION_BACKENDS, type AccelerationBackendId, type CapabilityProfile } from "./hardware.js";

export type ExecutionProfileName =
  | "adaptive"
  | "eco"
  | "balanced"
  | "performance"
  | "quality"
  | "cpu-only"
  | "custom";

export const ALL_EXECUTION_PROFILES: readonly ExecutionProfileName[] = [
  "adaptive",
  "eco",
  "balanced",
  "performance",
  "quality",
  "cpu-only",
  "custom",
] as const;

export const DEFAULT_EXECUTION_PROFILE: ExecutionProfileName = "adaptive";

export type QualityPolicy = {
  readonly preserveOutputQuality: true;
  readonly allowResolutionDowngrade: false;
  readonly allowColorFidelityDowngrade: false;
  readonly allowAudioQualityDowngrade: false;
};

const IMMUTABLE_QUALITY_POLICY: QualityPolicy = Object.freeze({
  preserveOutputQuality: true as const,
  allowResolutionDowngrade: false as const,
  allowColorFidelityDowngrade: false as const,
  allowAudioQualityDowngrade: false as const,
});

export type CustomProfileOverrides = {
  maxWorkers?: number;
  maxMemoryRatio?: number;
  allowGpu?: boolean;
  allowMultiGpu?: boolean;
  preferredBackends?: AccelerationBackendId[];
  enableProxyGeneration?: boolean;
  maxConcurrentJobs?: number;
  cacheBudgetMB?: number;
};

export type ResolvedExecutionProfile = {
  name: ExecutionProfileName;
  description: string;
  workerRatio: number;
  maxWorkersCap?: number;
  maxMemoryRatio: number;
  maxConcurrentJobs: number;
  allowGpu: boolean;
  allowMultiGpu: boolean;
  preferHighFidelityPath: boolean;
  enableProxyForHeavyTimelines: boolean;
  cacheStrategy: "none" | "minimal" | "standard" | "aggressive";
  cacheBudgetRatio: number;
  explicitCacheBudgetMB?: number;
  preferredBackends?: AccelerationBackendId[];
  qualityPolicy: QualityPolicy;
};

export const PROFILE_DEFINITIONS: Record<ExecutionProfileName, Omit<ResolvedExecutionProfile, "qualityPolicy">> = {
  adaptive: {
    name: "adaptive",
    description: "Automatically selects appropriate resources based on discovered capabilities and live pressure.",
    workerRatio: 0.65,
    maxMemoryRatio: 0.65,
    maxConcurrentJobs: 2,
    allowGpu: true,
    allowMultiGpu: true,
    preferHighFidelityPath: false,
    enableProxyForHeavyTimelines: false,
    cacheStrategy: "standard",
    cacheBudgetRatio: 0.15,
  },
  eco: {
    name: "eco",
    description: "Minimizes CPU, memory, and power consumption while preserving output quality.",
    workerRatio: 0.25,
    maxWorkersCap: 2,
    maxMemoryRatio: 0.35,
    maxConcurrentJobs: 1,
    allowGpu: true,
    allowMultiGpu: false,
    preferHighFidelityPath: false,
    enableProxyForHeavyTimelines: true,
    cacheStrategy: "minimal",
    cacheBudgetRatio: 0.05,
  },
  balanced: {
    name: "balanced",
    description: "Balances throughput and system responsiveness without degrading output quality.",
    workerRatio: 0.55,
    maxMemoryRatio: 0.6,
    maxConcurrentJobs: 2,
    allowGpu: true,
    allowMultiGpu: false,
    preferHighFidelityPath: false,
    enableProxyForHeavyTimelines: false,
    cacheStrategy: "standard",
    cacheBudgetRatio: 0.12,
  },
  performance: {
    name: "performance",
    description: "Maximizes safe processing throughput across available hardware while preserving output quality.",
    workerRatio: 0.85,
    maxMemoryRatio: 0.8,
    maxConcurrentJobs: 4,
    allowGpu: true,
    allowMultiGpu: true,
    preferHighFidelityPath: false,
    enableProxyForHeavyTimelines: false,
    cacheStrategy: "aggressive",
    cacheBudgetRatio: 0.22,
  },
  quality: {
    name: "quality",
    description: "Prioritizes highest-fidelity processing paths and output verification.",
    workerRatio: 0.65,
    maxMemoryRatio: 0.75,
    maxConcurrentJobs: 2,
    allowGpu: true,
    allowMultiGpu: false,
    preferHighFidelityPath: true,
    enableProxyForHeavyTimelines: false,
    cacheStrategy: "standard",
    cacheBudgetRatio: 0.15,
  },
  "cpu-only": {
    name: "cpu-only",
    description: "Disables optional GPU acceleration and runs exclusively on CPU execution.",
    workerRatio: 0.6,
    maxMemoryRatio: 0.6,
    maxConcurrentJobs: 2,
    allowGpu: false,
    allowMultiGpu: false,
    preferHighFidelityPath: false,
    enableProxyForHeavyTimelines: true,
    cacheStrategy: "standard",
    cacheBudgetRatio: 0.1,
    preferredBackends: ["cpu"],
  },
  custom: {
    name: "custom",
    description: "Applies explicit validated resource configuration without allowing quality downgrades.",
    workerRatio: 0.6,
    maxMemoryRatio: 0.6,
    maxConcurrentJobs: 2,
    allowGpu: true,
    allowMultiGpu: false,
    preferHighFidelityPath: false,
    enableProxyForHeavyTimelines: false,
    cacheStrategy: "standard",
    cacheBudgetRatio: 0.12,
  },
};

const ALLOWED_CUSTOM_KEYS = new Set([
  "maxWorkers",
  "maxMemoryRatio",
  "allowGpu",
  "allowMultiGpu",
  "preferredBackends",
  "enableProxyGeneration",
  "maxConcurrentJobs",
  "cacheBudgetMB",
]);

const FORBIDDEN_QUALITY_KEYS = new Set([
  "preserveOutputQuality",
  "allowResolutionDowngrade",
  "allowColorFidelityDowngrade",
  "allowAudioQualityDowngrade",
  "qualityPolicy",
]);

const BACKEND_SET = new Set<string>(ALL_ACCELERATION_BACKENDS);

export function isExecutionProfileName(value: unknown): value is ExecutionProfileName {
  return typeof value === "string" && (ALL_EXECUTION_PROFILES as readonly string[]).includes(value);
}

export function validateCustomOverrides(raw: unknown): CustomProfileOverrides {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("Custom execution profile must be a JSON object.");
  }
  const obj = raw as Record<string, unknown>;
  for (const key of Object.keys(obj)) {
    if (FORBIDDEN_QUALITY_KEYS.has(key)) {
      throw new Error(`Custom profile cannot override quality preservation field '${key}'.`);
    }
    if (!ALLOWED_CUSTOM_KEYS.has(key)) {
      throw new Error(`Unknown custom profile field '${key}'.`);
    }
  }

  const out: CustomProfileOverrides = {};
  if (obj.maxWorkers !== undefined) {
    if (typeof obj.maxWorkers !== "number" || !Number.isInteger(obj.maxWorkers) || obj.maxWorkers < 1 || obj.maxWorkers > 256) {
      throw new Error("Custom maxWorkers must be an integer between 1 and 256.");
    }
    out.maxWorkers = obj.maxWorkers;
  }
  if (obj.maxMemoryRatio !== undefined) {
    if (typeof obj.maxMemoryRatio !== "number" || !Number.isFinite(obj.maxMemoryRatio) || obj.maxMemoryRatio < 0.1 || obj.maxMemoryRatio > 0.9) {
      throw new Error("Custom maxMemoryRatio must be between 0.1 and 0.9.");
    }
    out.maxMemoryRatio = obj.maxMemoryRatio;
  }
  if (obj.allowGpu !== undefined) {
    if (typeof obj.allowGpu !== "boolean") throw new Error("Custom allowGpu must be a boolean.");
    out.allowGpu = obj.allowGpu;
  }
  if (obj.allowMultiGpu !== undefined) {
    if (typeof obj.allowMultiGpu !== "boolean") throw new Error("Custom allowMultiGpu must be a boolean.");
    out.allowMultiGpu = obj.allowMultiGpu;
  }
  if (obj.enableProxyGeneration !== undefined) {
    if (typeof obj.enableProxyGeneration !== "boolean") throw new Error("Custom enableProxyGeneration must be a boolean.");
    out.enableProxyGeneration = obj.enableProxyGeneration;
  }
  if (obj.maxConcurrentJobs !== undefined) {
    if (typeof obj.maxConcurrentJobs !== "number" || !Number.isInteger(obj.maxConcurrentJobs) || obj.maxConcurrentJobs < 1 || obj.maxConcurrentJobs > 32) {
      throw new Error("Custom maxConcurrentJobs must be an integer between 1 and 32.");
    }
    out.maxConcurrentJobs = obj.maxConcurrentJobs;
  }
  if (obj.cacheBudgetMB !== undefined) {
    if (typeof obj.cacheBudgetMB !== "number" || !Number.isFinite(obj.cacheBudgetMB) || obj.cacheBudgetMB < 0 || obj.cacheBudgetMB > 16384) {
      throw new Error("Custom cacheBudgetMB must be between 0 and 16384.");
    }
    out.cacheBudgetMB = Math.round(obj.cacheBudgetMB);
  }
  if (obj.preferredBackends !== undefined) {
    if (!Array.isArray(obj.preferredBackends) || obj.preferredBackends.length === 0 ||
        obj.preferredBackends.some(item => typeof item !== "string" || !BACKEND_SET.has(item))) {
      throw new Error("Custom preferredBackends must be a non-empty array of valid acceleration backend IDs.");
    }
    out.preferredBackends = [...new Set(obj.preferredBackends as AccelerationBackendId[])];
  }
  return out;
}

export function resolveExecutionProfile(
  name: string = DEFAULT_EXECUTION_PROFILE,
  custom?: unknown,
  capability?: CapabilityProfile,
): ResolvedExecutionProfile {
  if (!isExecutionProfileName(name)) {
    throw new Error(`Unknown execution profile '${name}'.`);
  }

  const base = { ...PROFILE_DEFINITIONS[name] };

  if (name === "adaptive" && capability) {
    if (capability.memory.tier === "workstation") {
      base.maxConcurrentJobs = 4;
      base.workerRatio = 0.75;
      base.maxMemoryRatio = 0.7;
      base.cacheStrategy = "aggressive";
      base.cacheBudgetRatio = 0.18;
    } else if (capability.memory.tier === "high") {
      base.maxConcurrentJobs = 3;
      base.workerRatio = 0.7;
      base.maxMemoryRatio = 0.65;
    } else if (capability.memory.tier === "constrained") {
      base.maxConcurrentJobs = 1;
      base.workerRatio = 0.4;
      base.maxMemoryRatio = 0.45;
      base.enableProxyForHeavyTimelines = true;
      base.cacheStrategy = "minimal";
      base.cacheBudgetRatio = 0.06;
    }

    if (capability.environment.cpuOnly) {
      base.enableProxyForHeavyTimelines = true;
      base.allowMultiGpu = false;
    }

    if (capability.pressure.memoryPressure === "high" || capability.pressure.cpuPressure === "high") {
      base.maxConcurrentJobs = 1;
      base.workerRatio = Math.min(base.workerRatio, 0.35);
      base.maxMemoryRatio = Math.min(base.maxMemoryRatio, 0.4);
      base.cacheStrategy = "minimal";
      base.cacheBudgetRatio = Math.min(base.cacheBudgetRatio, 0.05);
    } else if (capability.pressure.memoryPressure === "moderate" || capability.pressure.cpuPressure === "moderate") {
      base.maxConcurrentJobs = Math.max(1, base.maxConcurrentJobs - 1);
      base.workerRatio = Math.min(base.workerRatio, 0.5);
    }

    if (capability.pressure.memoryPressure === "critical") {
      base.maxConcurrentJobs = 1;
      base.workerRatio = 0.25;
      base.maxMemoryRatio = 0.25;
      base.cacheStrategy = "none";
      base.cacheBudgetRatio = 0;
    }

    if (base.preferredBackends) base.preferredBackends = [...base.preferredBackends];
    return { ...base, qualityPolicy: IMMUTABLE_QUALITY_POLICY };
  }

  if (name === "custom") {
    const overrides = validateCustomOverrides(custom);
    return {
      ...base,
      ...(overrides.maxWorkers !== undefined ? { maxWorkersCap: overrides.maxWorkers, workerRatio: 1 } : {}),
      ...(overrides.maxMemoryRatio !== undefined ? { maxMemoryRatio: overrides.maxMemoryRatio } : {}),
      ...(overrides.allowGpu !== undefined ? { allowGpu: overrides.allowGpu } : {}),
      ...(overrides.allowMultiGpu !== undefined ? { allowMultiGpu: overrides.allowMultiGpu } : {}),
      ...(overrides.enableProxyGeneration !== undefined ? { enableProxyForHeavyTimelines: overrides.enableProxyGeneration } : {}),
      ...(overrides.maxConcurrentJobs !== undefined ? { maxConcurrentJobs: overrides.maxConcurrentJobs } : {}),
      ...(overrides.cacheBudgetMB !== undefined ? {
        explicitCacheBudgetMB: overrides.cacheBudgetMB,
        cacheStrategy: overrides.cacheBudgetMB === 0 ? "none" : base.cacheStrategy,
      } : {}),
      ...(overrides.preferredBackends !== undefined ? { preferredBackends: [...overrides.preferredBackends] } : {}),
      qualityPolicy: IMMUTABLE_QUALITY_POLICY,
    };
  }

  if (base.preferredBackends) base.preferredBackends = [...base.preferredBackends];
  return { ...base, qualityPolicy: IMMUTABLE_QUALITY_POLICY };
}

export function loadExecutionProfileFromEnv(
  env: NodeJS.ProcessEnv = process.env,
  capability?: CapabilityProfile,
): ResolvedExecutionProfile {
  const name = env.UVMC_EXECUTION_PROFILE?.trim() || DEFAULT_EXECUTION_PROFILE;
  let custom: unknown;
  if (name === "custom") {
    const raw = env.UVMC_CUSTOM_PROFILE;
    if (!raw) throw new Error("UVMC_CUSTOM_PROFILE JSON is required when UVMC_EXECUTION_PROFILE=custom.");
    custom = JSON.parse(raw);
  }
  return resolveExecutionProfile(name, custom, capability);
}
