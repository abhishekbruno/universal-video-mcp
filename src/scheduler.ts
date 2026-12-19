import { randomUUID } from "node:crypto";
import type { Application } from "./backends.js";
import {
  executeWithGracefulDegradation,
  selectCandidateBackends,
  type AccelerationExecutionResult,
  type AccelerationWorkload,
  type BackendExecutor,
  type QualityContract,
  type WorkloadKind,
} from "./acceleration.js";
import type { AccelerationBackendId, CapabilityProfile, HardwareCodec } from "./hardware.js";
import { resolveExecutionProfile, type ExecutionProfileName, type ResolvedExecutionProfile } from "./profiles.js";

export type JobPriority = "critical" | "high" | "normal" | "background";

export type CodecComplexity = "low" | "medium" | "high" | "extreme";

export type TimelineComplexity = {
  trackCount: number;
  clipCount: number;
  effectCount: number;
};

export type WorkloadSpec = {
  id?: string;
  kind: WorkloadKind;
  mediaResolution?: { width: number; height: number };
  codec?: HardwareCodec;
  codecComplexity?: CodecComplexity;
  timelineComplexity?: TimelineComplexity;
  priority?: JobPriority;
  background?: boolean;
  qualityTarget?: QualityContract;
  requiredBackend?: AccelerationBackendId;
  allowSoftwareFallback?: boolean;
  estimatedMemoryMB?: number;
  targetApplication?: Application;
};

export type ExecutionPlan = {
  profile: ExecutionProfileName;
  selectedBackend: AccelerationBackendId | null;
  fallbackChain: AccelerationBackendId[];
  workerCount: number;
  maxConcurrentJobs: number;
  batchSize: number;
  cacheStrategy: "none" | "minimal" | "standard" | "aggressive";
  cacheBudgetMB: number;
  useProxyGeneration: boolean;
  proxyReason?: string;
  assignedDeviceIndex: number | null;
  qualityPreserved: true;
  admitted: boolean;
  rejectionCode?: "UNSUPPORTED_CAPABILITY" | "RESOURCE_EXHAUSTION_PREVENTED";
  rejectionReason?: string;
  editorLimitation?: string;
};

export type ScheduledJobResult = {
  jobId: string;
  priority: JobPriority;
  plan: ExecutionPlan;
  execution: AccelerationExecutionResult;
};

const PRIORITY_RANK: Record<JobPriority, number> = {
  critical: 0,
  high: 1,
  normal: 2,
  background: 3,
};

const CODEC_COMPLEXITY_FACTOR: Record<CodecComplexity, number> = {
  low: 1,
  medium: 2,
  high: 4,
  extreme: 8,
};

function computeWorkerCount(capability: CapabilityProfile, profile: ResolvedExecutionProfile): number {
  let count = Math.floor(capability.cpu.logicalCores * profile.workerRatio);
  if (profile.maxWorkersCap !== undefined) {
    count = Math.min(count, profile.maxWorkersCap);
  }
  if (capability.pressure.cpuPressure === "high" || capability.pressure.memoryPressure === "high") {
    count = Math.max(1, Math.floor(count * 0.5));
  } else if (capability.pressure.cpuPressure === "moderate" || capability.pressure.memoryPressure === "moderate") {
    count = Math.max(1, Math.floor(count * 0.75));
  }
  if (capability.pressure.memoryPressure === "critical") {
    count = 1;
  }
  return Math.max(1, count);
}

function computeBatchSize(
  workload: WorkloadSpec,
  capability: CapabilityProfile,
  profile: ResolvedExecutionProfile,
): number {
  const safeBudgetMB = Math.max(64, capability.memory.availableMB * profile.maxMemoryRatio);
  const pixels = workload.mediaResolution
    ? workload.mediaResolution.width * workload.mediaResolution.height
    : 1920 * 1080;
  const resolutionFactor = Math.max(1, pixels / (1920 * 1080));
  const complexityFactor = CODEC_COMPLEXITY_FACTOR[workload.codecComplexity ?? "medium"];
  const perItemMB = Math.max(16, 48 * resolutionFactor * complexityFactor);
  const raw = Math.floor(safeBudgetMB / perItemMB);
  return Math.max(1, Math.min(64, raw));
}

function computeCachePlan(
  capability: CapabilityProfile,
  profile: ResolvedExecutionProfile,
): { strategy: ExecutionPlan["cacheStrategy"]; budgetMB: number } {
  if (capability.pressure.memoryPressure === "critical" || profile.cacheStrategy === "none") {
    return { strategy: "none", budgetMB: 0 };
  }
  if (capability.pressure.memoryPressure === "high") {
    return { strategy: "minimal", budgetMB: Math.min(128, Math.round(capability.memory.availableMB * 0.03)) };
  }
  if (profile.explicitCacheBudgetMB !== undefined) {
    const clamped = Math.min(profile.explicitCacheBudgetMB, Math.round(capability.memory.availableMB * profile.maxMemoryRatio));
    return { strategy: clamped === 0 ? "none" : profile.cacheStrategy, budgetMB: Math.max(0, clamped) };
  }
  const budgetMB = Math.max(0, Math.round(capability.memory.availableMB * profile.cacheBudgetRatio));
  return { strategy: budgetMB === 0 ? "none" : profile.cacheStrategy, budgetMB };
}

function shouldUseProxy(
  workload: WorkloadSpec,
  capability: CapabilityProfile,
  profile: ResolvedExecutionProfile,
): { useProxy: boolean; reason?: string } {
  // Never substitute proxies for final render or export workloads.
  if (workload.kind === "render" || workload.kind === "media_encode") {
    return { useProxy: false };
  }

  const is4kOrHigher = Boolean(
    workload.mediaResolution && workload.mediaResolution.width * workload.mediaResolution.height >= 3840 * 2160,
  );
  const isComplexCodec = workload.codecComplexity === "high" || workload.codecComplexity === "extreme";
  const isHeavyTimeline = Boolean(
    workload.timelineComplexity &&
      (workload.timelineComplexity.trackCount > 8 ||
        workload.timelineComplexity.clipCount > 100 ||
        workload.timelineComplexity.effectCount > 20),
  );
  const heavyWorkload = is4kOrHigher || isComplexCodec || isHeavyTimeline;

  if (!heavyWorkload) return { useProxy: false };

  if (profile.enableProxyForHeavyTimelines) {
    return { useProxy: true, reason: `Profile '${profile.name}' enables proxy preview for heavy workloads.` };
  }
  if (capability.environment.cpuOnly) {
    return { useProxy: true, reason: "CPU-only environment benefits from proxy preview on heavy timelines." };
  }
  if (capability.memory.tier === "constrained") {
    return { useProxy: true, reason: "Constrained memory tier benefits from proxy preview on heavy timelines." };
  }
  return { useProxy: false };
}

function selectDeviceIndex(
  backend: AccelerationBackendId | null,
  capability: CapabilityProfile,
  profile: ResolvedExecutionProfile,
  deviceLoads?: Map<number, number>,
): number | null {
  if (!backend || backend === "cpu") return null;
  const compatible = capability.graphics.devices.filter(
    device => device.formFactor !== "virtual" && device.driverCompatible !== false && device.supportedApis.includes(backend),
  );
  if (!compatible.length) return null;
  if (!capability.graphics.multiGpu || !profile.allowMultiGpu || !deviceLoads) {
    return compatible[0].index;
  }
  let best = compatible[0];
  let bestLoad = deviceLoads.get(best.index) ?? 0;
  for (let i = 1; i < compatible.length; i++) {
    const candidate = compatible[i];
    const load = deviceLoads.get(candidate.index) ?? 0;
    if (load < bestLoad) {
      best = candidate;
      bestLoad = load;
    }
  }
  return best.index;
}

export function planWorkload(
  workload: WorkloadSpec,
  capability: CapabilityProfile,
  profile: ResolvedExecutionProfile,
  deviceLoads?: Map<number, number>,
): ExecutionPlan {
  const workerCount = computeWorkerCount(capability, profile);
  const batchSize = computeBatchSize(workload, capability, profile);
  const cache = computeCachePlan(capability, profile);
  const proxy = shouldUseProxy(workload, capability, profile);

  if (workload.targetApplication) {
    const editor = capability.editors.find(item => item.application === workload.targetApplication);
    if (editor && !editor.platformSupported) {
      return {
        profile: profile.name,
        selectedBackend: null,
        fallbackChain: [],
        workerCount: 0,
        maxConcurrentJobs: profile.maxConcurrentJobs,
        batchSize: 0,
        cacheStrategy: "none",
        cacheBudgetMB: 0,
        useProxyGeneration: false,
        assignedDeviceIndex: null,
        qualityPreserved: true,
        admitted: false,
        rejectionCode: "UNSUPPORTED_CAPABILITY",
        rejectionReason: `Native application '${workload.targetApplication}' is unsupported on '${capability.platform.os}'.`,
        editorLimitation: `Automation interface '${editor.automationInterface}' is unavailable on '${capability.platform.os}'.`,
      };
    }
  }

  const maxMemoryBudgetMB = Math.max(0, capability.memory.availableMB * profile.maxMemoryRatio);
  if (capability.pressure.memoryPressure === "critical") {
    return {
      profile: profile.name,
      selectedBackend: null,
      fallbackChain: [],
      workerCount: 0,
      maxConcurrentJobs: profile.maxConcurrentJobs,
      batchSize: 0,
      cacheStrategy: "none",
      cacheBudgetMB: 0,
      useProxyGeneration: false,
      assignedDeviceIndex: null,
      qualityPreserved: true,
      admitted: false,
      rejectionCode: "RESOURCE_EXHAUSTION_PREVENTED",
      rejectionReason: "Critical memory pressure detected; new workload deferred to prevent exhaustion.",
    };
  }
  if (workload.estimatedMemoryMB !== undefined && workload.estimatedMemoryMB > maxMemoryBudgetMB) {
    return {
      profile: profile.name,
      selectedBackend: null,
      fallbackChain: [],
      workerCount: 0,
      maxConcurrentJobs: profile.maxConcurrentJobs,
      batchSize: 0,
      cacheStrategy: "none",
      cacheBudgetMB: 0,
      useProxyGeneration: false,
      assignedDeviceIndex: null,
      qualityPreserved: true,
      admitted: false,
      rejectionCode: "RESOURCE_EXHAUSTION_PREVENTED",
      rejectionReason: `Estimated workload memory (${workload.estimatedMemoryMB} MB) exceeds safe budget (${Math.round(maxMemoryBudgetMB)} MB).`,
    };
  }

  const { candidates, rejected } = selectCandidateBackends(
    {
      kind: workload.kind,
      codec: workload.codec,
      qualityTarget: workload.qualityTarget,
      requiredBackend: workload.requiredBackend,
      allowSoftwareFallback: workload.allowSoftwareFallback,
    },
    capability,
    profile,
  );

  if (!candidates.length) {
    return {
      profile: profile.name,
      selectedBackend: null,
      fallbackChain: [],
      workerCount: 0,
      maxConcurrentJobs: profile.maxConcurrentJobs,
      batchSize: 0,
      cacheStrategy: cache.strategy,
      cacheBudgetMB: cache.budgetMB,
      useProxyGeneration: false,
      assignedDeviceIndex: null,
      qualityPreserved: true,
      admitted: false,
      rejectionCode: "UNSUPPORTED_CAPABILITY",
      rejectionReason: rejected.length
        ? rejected.map(item => `${item.id}: ${item.reason}`).join("; ")
        : "No compatible execution backend available.",
    };
  }

  const selectedBackend = candidates[0];
  const fallbackChain = candidates.slice(1);
  const assignedDeviceIndex = selectDeviceIndex(selectedBackend, capability, profile, deviceLoads);

  return {
    profile: profile.name,
    selectedBackend,
    fallbackChain,
    workerCount,
    maxConcurrentJobs: profile.maxConcurrentJobs,
    batchSize,
    cacheStrategy: cache.strategy,
    cacheBudgetMB: cache.budgetMB,
    useProxyGeneration: proxy.useProxy,
    ...(proxy.reason ? { proxyReason: proxy.reason } : {}),
    assignedDeviceIndex,
    qualityPreserved: true,
    admitted: true,
  };
}

type QueuedJob = {
  jobId: string;
  workload: WorkloadSpec;
  priority: JobPriority;
  sequence: number;
  plan: ExecutionPlan;
  executor: BackendExecutor;
  reservedMB: number;
  controller: AbortController;
  resolve: (result: ScheduledJobResult) => void;
};

const defaultExecutor: BackendExecutor = async (_backend, workload) => ({
  outputQuality: workload.qualityTarget,
  data: { completed: true },
});

export class AdaptiveExecutionScheduler {
  private capability: CapabilityProfile;
  private profile: ResolvedExecutionProfile;
  private executor: BackendExecutor;
  private queue: QueuedJob[] = [];
  private active = new Map<string, QueuedJob>();
  private deviceLoads = new Map<number, number>();
  private reservedMemoryMB = 0;
  private sequence = 0;
  private completedJobs = 0;
  private failedJobs = 0;
  private cancelledJobs = 0;
  private fallbackCount = 0;
  private drainWaiters: Array<() => void> = [];

  constructor(options: {
    capability: CapabilityProfile;
    profile?: ResolvedExecutionProfile;
    executor?: BackendExecutor;
  }) {
    this.capability = options.capability;
    this.profile = options.profile ?? resolveExecutionProfile("adaptive", undefined, options.capability);
    this.executor = options.executor ?? defaultExecutor;
  }

  updateCapability(capability: CapabilityProfile) {
    this.capability = capability;
  }

  setProfile(profile: ResolvedExecutionProfile) {
    this.profile = profile;
    this.pump();
  }

  plan(workload: WorkloadSpec): ExecutionPlan {
    return planWorkload(workload, this.capability, this.profile, this.deviceLoads);
  }

  submit(
    workload: WorkloadSpec,
    executor?: BackendExecutor,
  ): { jobId: string; plan: ExecutionPlan; promise: Promise<ScheduledJobResult> } {
    const jobId = workload.id ?? randomUUID();
    const priority: JobPriority = workload.priority ?? (workload.background ? "background" : "normal");
    const plan = this.plan(workload);

    if (!plan.admitted) {
      this.failedJobs++;
      const rejectedResult: ScheduledJobResult = {
        jobId,
        priority,
        plan,
        execution: {
          ok: false,
          code: plan.rejectionCode ?? "UNSUPPORTED_CAPABILITY",
          message: plan.rejectionReason ?? "Workload was not admitted by scheduler.",
          checkedBackends: [],
          fallbackOccurred: false,
          elapsedMs: 0,
        },
      };
      return { jobId, plan, promise: Promise.resolve(rejectedResult) };
    }

    const reservedMB = Math.max(0, workload.estimatedMemoryMB ?? 0);
    const controller = new AbortController();

    const promise = new Promise<ScheduledJobResult>(resolve => {
      const entry: QueuedJob = {
        jobId,
        workload,
        priority,
        sequence: this.sequence++,
        plan,
        executor: executor ?? this.executor,
        reservedMB,
        controller,
        resolve,
      };
      this.queue.push(entry);
      this.queue.sort((a, b) => {
        const diff = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
        return diff !== 0 ? diff : a.sequence - b.sequence;
      });
      this.pump();
    });

    return { jobId, plan, promise };
  }

  cancel(jobId: string): boolean {
    const queuedIndex = this.queue.findIndex(item => item.jobId === jobId);
    if (queuedIndex !== -1) {
      const [job] = this.queue.splice(queuedIndex, 1);
      job.controller.abort();
      this.cancelledJobs++;
      job.resolve({
        jobId: job.jobId,
        priority: job.priority,
        plan: job.plan,
        execution: {
          ok: false,
          code: "CANCELLED",
          message: "Queued job was cancelled.",
          checkedBackends: [],
          fallbackOccurred: false,
          elapsedMs: 0,
        },
      });
      this.checkDrain();
      return true;
    }

    const running = this.active.get(jobId);
    if (running) {
      running.controller.abort();
      return true;
    }

    return false;
  }

  status() {
    const loads: Record<string, number> = {};
    for (const [index, count] of this.deviceLoads.entries()) {
      loads[String(index)] = count;
    }
    return {
      profile: this.profile.name,
      activeJobs: this.active.size,
      queuedJobs: this.queue.length,
      completedJobs: this.completedJobs,
      failedJobs: this.failedJobs,
      cancelledJobs: this.cancelledJobs,
      fallbackCount: this.fallbackCount,
      reservedMemoryMB: this.reservedMemoryMB,
      deviceLoads: loads,
    };
  }

  drain(): Promise<void> {
    if (this.active.size === 0 && this.queue.length === 0) return Promise.resolve();
    return new Promise(resolve => {
      this.drainWaiters.push(resolve);
    });
  }

  private checkDrain() {
    if (this.active.size === 0 && this.queue.length === 0) {
      const waiters = this.drainWaiters.splice(0);
      for (const resolve of waiters) resolve();
    }
  }

  private pump() {
    const maxBudgetMB = Math.max(0, this.capability.memory.availableMB * this.profile.maxMemoryRatio);
    const maxJobs = Math.max(1, this.profile.maxConcurrentJobs);

    while (this.active.size < maxJobs && this.queue.length > 0) {
      const hasForeground = this.queue.some(item => item.priority !== "background");
      const nextIndex = this.queue.findIndex(item => {
        if (item.priority === "background" && hasForeground && this.active.size >= Math.max(1, maxJobs - 1)) {
          return false;
        }
        if (item.reservedMB > 0 && this.reservedMemoryMB + item.reservedMB > maxBudgetMB) {
          return this.active.size === 0;
        }
        return true;
      });
      if (nextIndex === -1) break;

      const [job] = this.queue.splice(nextIndex, 1);
      // Re-plan device assignment against live device loads for multi-GPU balancing.
      const livePlan = this.plan(job.workload);
      const effectivePlan = livePlan.admitted ? livePlan : job.plan;
      job.plan = effectivePlan;

      this.active.set(job.jobId, job);
      this.reservedMemoryMB += job.reservedMB;
      const deviceIndex = effectivePlan.assignedDeviceIndex;
      if (deviceIndex !== null) {
        this.deviceLoads.set(deviceIndex, (this.deviceLoads.get(deviceIndex) ?? 0) + 1);
      }

      void this.runJob(job, deviceIndex);
    }
  }

  private async runJob(job: QueuedJob, deviceIndex: number | null) {
    const accelWorkload: AccelerationWorkload = {
      kind: job.workload.kind,
      codec: job.workload.codec,
      qualityTarget: job.workload.qualityTarget,
      requiredBackend: job.workload.requiredBackend,
      allowSoftwareFallback: job.workload.allowSoftwareFallback,
    };

    try {
      const execution = await executeWithGracefulDegradation(
        accelWorkload,
        this.capability,
        this.profile,
        job.executor,
        job.controller.signal,
      );
      if (execution.fallbackOccurred) this.fallbackCount++;
      if (execution.ok) this.completedJobs++;
      else if (execution.code === "CANCELLED") this.cancelledJobs++;
      else this.failedJobs++;
      job.resolve({ jobId: job.jobId, priority: job.priority, plan: job.plan, execution });
    } catch {
      this.failedJobs++;
      job.resolve({
        jobId: job.jobId,
        priority: job.priority,
        plan: job.plan,
        execution: {
          ok: false,
          code: "EXECUTION_FAILED",
          message: "Unexpected scheduler job error contained safely.",
          checkedBackends: [],
          fallbackOccurred: false,
          elapsedMs: 0,
        },
      });
    } finally {
      this.active.delete(job.jobId);
      this.reservedMemoryMB = Math.max(0, this.reservedMemoryMB - job.reservedMB);
      if (deviceIndex !== null) {
        const next = Math.max(0, (this.deviceLoads.get(deviceIndex) ?? 1) - 1);
        this.deviceLoads.set(deviceIndex, next);
      }
      this.pump();
      this.checkDrain();
    }
  }
}
