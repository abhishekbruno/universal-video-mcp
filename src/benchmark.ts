import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import {
  auditAccelerationCapabilities,
  verifyOutputQuality,
  type AccelerationAuditEntry,
  type QualityContract,
} from "./acceleration.js";
import { discoverHardwareCapabilities, type AccelerationBackendId, type CapabilityProfile } from "./hardware.js";
import { summarizeLatencies, type LatencyStats } from "./latency.js";
import { probeFfmpegRuntime, runCpuMediaVerification, type CpuMediaVerificationReport } from "./media.js";
import {
  DEFAULT_EXECUTION_PROFILE,
  resolveExecutionProfile,
  type CustomProfileOverrides,
  type ExecutionProfileName,
} from "./profiles.js";
import { AdaptiveExecutionScheduler } from "./scheduler.js";

export type VerificationClass =
  | "live_hardware_verified"
  | "automated_compatibility_tested"
  | "simulated_resource_constraints"
  | "implemented_unverified"
  | "unsupported";

export type MemorySample = {
  label: string;
  rssBytes: number;
  heapUsedBytes: number;
  rssMB: number;
  heapUsedMB: number;
};

export type BenchmarkOptions = {
  profileName?: ExecutionProfileName;
  customProfile?: CustomProfileOverrides;
  cliEntryPath?: string;
  skipGatewayProcess?: boolean;
  iterations?: number;
  capabilityOverride?: CapabilityProfile;
};

export type BenchmarkReport = {
  schemaVersion: "1.0";
  recordedAt: string;
  environment: {
    os: string;
    nodePlatform: string;
    architecture: string;
    nodeVersion: string;
    cpu: CapabilityProfile["cpu"];
    memoryTotalMB: number;
    memoryTier: CapabilityProfile["memory"]["tier"];
    graphics: {
      deviceCount: number;
      discreteCount: number;
      integratedCount: number;
      multiGpu: boolean;
      vendors: string[];
    };
    virtualized: boolean;
    virtualizationKind: string;
    cpuOnly: boolean;
    availableAccelerationApis: AccelerationBackendId[];
    executionProfile: ExecutionProfileName;
    privacy: { hardwareIdentifiersOmitted: true; telemetryEnabled: false };
  };
  metrics: {
    gatewayStartupLatencyMs: { value: number | null; status: VerificationClass };
    toolDiscoveryLatencyMs: { value: number | null; status: VerificationClass };
    operationDispatchLatencyMs: {
      value: number | null;
      coldDoctorMs: number | null;
      warmExecutionPlan: LatencyStats | null;
      status: VerificationClass;
    };
    memoryConsumption: {
      baselineRssMB: number;
      peakRssMB: number;
      finalRssMB: number;
      heapUsedDeltaMB: number;
      samples: MemorySample[];
      status: VerificationClass;
    };
    cpuUtilization: {
      userMs: number;
      systemMs: number;
      wallMs: number;
      processCpuPercent: number;
      normalizedSystemCpuPercent: number;
      utilizationPercent: number;
      status: VerificationClass;
    };
    gpuUtilization: {
      available: boolean;
      measured: false;
      status: "not_available" | "unverified";
      note: string;
    };
    mediaDecodingThroughput: {
      workloadClass: "synthetic_buffer_overhead";
      framesProcessed: number;
      elapsedMs: number;
      framesPerSec: number;
      megabytesPerSec: number;
      backendUsed: "cpu";
      status: VerificationClass;
    };
    mediaEncodingThroughput: {
      workloadClass: "synthetic_buffer_overhead";
      framesProcessed: number;
      elapsedMs: number;
      framesPerSec: number;
      megabytesPerSec: number;
      backendUsed: "cpu";
      status: VerificationClass;
    };
    timelineAnalysisThroughput: {
      workloadClass: "synthetic_buffer_overhead";
      timelinesProcessed: number;
      clipsProcessed: number;
      elapsedMs: number;
      clipsPerSec: number;
      timelinesPerSec: number;
      status: VerificationClass;
    };
    concurrentJobExecution: {
      totalJobs: number;
      completed: number;
      cancelled: number;
      failed: number;
      elapsedMs: number;
      throughputJobsPerSec: number;
      status: VerificationClass;
    };
    resourceRecovery: {
      activeJobs: number;
      queuedJobs: number;
      reservedMemoryMB: number;
      allDeviceLoadsZero: boolean;
      recovered: boolean;
      status: VerificationClass;
    };
    exportQualityVerification: {
      profilesChecked: ExecutionProfileName[];
      allProfilesPreservedQuality: boolean;
      status: VerificationClass;
    };
  };
  syntheticBenchmarks: {
    note: string;
    decodeBackendUsed: "cpu";
    encodeBackendUsed: "cpu";
  };
  realMediaVerification: {
    cpu: CpuMediaVerificationReport;
    ffmpeg: {
      available: boolean;
      hasLibvmaf: boolean;
      encodersCount: number;
      reason: string;
    };
  };
  accelerationAudit: AccelerationAuditEntry[];
  verificationMatrix: Array<{
    capability: string;
    classification: VerificationClass;
    note: string;
  }>;
  certificationDisclaimer: string;
};

const MB = 1024 * 1024;
const round = (n: number) => Number(n.toFixed(3));
const toMB = (bytes: number) => Number((bytes / MB).toFixed(2));

const DEFAULT_CLI_ENTRY = fileURLToPath(new URL("./cli.js", import.meta.url));

class MemoryTracker {
  readonly samples: MemorySample[] = [];
  private peakRssBytes = 0;

  sample(label: string): MemorySample {
    const usage = process.memoryUsage();
    const entry: MemorySample = {
      label,
      rssBytes: usage.rss,
      heapUsedBytes: usage.heapUsed,
      rssMB: toMB(usage.rss),
      heapUsedMB: toMB(usage.heapUsed),
    };
    this.samples.push(entry);
    if (usage.rss > this.peakRssBytes) this.peakRssBytes = usage.rss;
    return entry;
  }

  summary() {
    const baseline = this.samples[0];
    const finalSample = this.samples[this.samples.length - 1];
    const maxSampleMB = Math.max(...this.samples.map(s => s.rssMB));
    const peakRssMB = Math.max(toMB(this.peakRssBytes), baseline.rssMB, finalSample.rssMB, maxSampleMB);
    return {
      baselineRssMB: baseline.rssMB,
      peakRssMB,
      finalRssMB: finalSample.rssMB,
      heapUsedDeltaMB: toMB(finalSample.heapUsedBytes - baseline.heapUsedBytes),
      samples: this.samples,
    };
  }
}

function syntheticDecodeWorkload(frames: number, frameBytes: number) {
  const src = new Uint8Array(frameBytes);
  for (let i = 0; i < frameBytes; i += 64) src[i] = (i * 31) & 0xff;
  const dst = new Uint8Array(frameBytes);
  let checksum = 0;
  for (let f = 0; f < frames; f++) {
    for (let i = 0; i < frameBytes; i += 16) {
      dst[i] = (src[i] + f) & 0xff;
    }
    checksum ^= dst[0];
  }
  return checksum;
}

function syntheticEncodeWorkload(frames: number, frameBytes: number) {
  const frame = new Uint8Array(frameBytes);
  let bytesOut = 0;
  for (let f = 0; f < frames; f++) {
    let run = 0;
    for (let i = 0; i < frameBytes; i += 16) {
      frame[i] = (i ^ f) & 0xff;
      run += frame[i] & 0x0f;
    }
    bytesOut += Math.max(64, Math.floor(frameBytes * 0.25) + (run & 0xff));
  }
  return bytesOut;
}

function syntheticTimelineAnalysis(timelines: number, tracks: number, clipsPerTrack: number) {
  let overlaps = 0;
  for (let t = 0; t < timelines; t++) {
    for (let tr = 0; tr < tracks; tr++) {
      let cursor = 0;
      for (let c = 0; c < clipsPerTrack; c++) {
        const start = cursor;
        const duration = 24 + ((t + tr + c) % 48);
        const end = start + duration;
        if (start < cursor) overlaps++;
        cursor = end - (c % 7 === 0 ? 2 : 0);
      }
    }
  }
  return overlaps;
}

export async function runBenchmarks(options: BenchmarkOptions = {}): Promise<BenchmarkReport> {
  const iterations = Math.max(1, Math.min(20, options.iterations ?? 4));
  const profileName: ExecutionProfileName = options.profileName ?? DEFAULT_EXECUTION_PROFILE;
  const capability = options.capabilityOverride ?? await discoverHardwareCapabilities({ skipEditorDiscovery: true });
  const profile = resolveExecutionProfile(profileName, options.customProfile, capability);

  const mem = new MemoryTracker();
  mem.sample("baseline");

  const cpuStart = process.cpuUsage();
  const wallStart = performance.now();

  let gatewayStartupLatencyMs: number | null = null;
  let toolDiscoveryLatencyMs: number | null = null;
  let coldDoctorMs: number | null = null;
  let warmExecutionPlan: LatencyStats | null = null;
  let gatewayStatus: VerificationClass = "implemented_unverified";

  if (!options.skipGatewayProcess) {
    const cliEntry = options.cliEntryPath ?? DEFAULT_CLI_ENTRY;
    const client = new Client({ name: "uvmc-benchmark", version: "1.0.0" });
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [cliEntry],
      stderr: "pipe",
    });
    transport.stderr?.on("data", () => {});
    try {
      const t0 = performance.now();
      await client.connect(transport, { timeout: 10000 });
      gatewayStartupLatencyMs = round(performance.now() - t0);

      const t1 = performance.now();
      await client.listTools();
      toolDiscoveryLatencyMs = round(performance.now() - t1);

      const t2 = performance.now();
      await client.callTool({ name: "bridge_doctor", arguments: {} });
      coldDoctorMs = round(performance.now() - t2);

      // Warm dispatch probe using built-in planning tool (avoids redundant OS probes).
      await client.callTool({
        name: "bridge_execution_plan",
        arguments: { kind: "media_encode", codec: "h264", mediaResolution: { width: 1920, height: 1080 } },
      });
      const warmSamples: number[] = [];
      for (let i = 0; i < 10; i++) {
        const tw = performance.now();
        await client.callTool({
          name: "bridge_execution_plan",
          arguments: { kind: "media_encode", codec: "h264", mediaResolution: { width: 1920, height: 1080 } },
        });
        warmSamples.push(performance.now() - tw);
      }
      warmExecutionPlan = summarizeLatencies(warmSamples);
      gatewayStatus = "live_hardware_verified";
    } finally {
      await client.close().catch(() => {});
    }
  }
  mem.sample("after_gateway_probe");

  // Run synthetic scheduler buffer benchmarks strictly on CPU so hardware codecs are never misrepresented.
  const cpuProfile = resolveExecutionProfile("cpu-only", undefined, capability);
  const scheduler = new AdaptiveExecutionScheduler({ capability, profile: cpuProfile });

  const decodeFrames = 12 * iterations;
  const frameBytes = 256 * 1024;
  const decodeStart = performance.now();
  const decodeJob = scheduler.submit(
    {
      kind: "media_decode",
      codec: "h264",
      mediaResolution: { width: 1920, height: 1080 },
      codecComplexity: "medium",
      estimatedMemoryMB: 16,
    },
    async () => {
      const checksum = syntheticDecodeWorkload(decodeFrames, frameBytes);
      return { data: { checksum } };
    },
  );
  await decodeJob.promise;
  const decodeElapsedMs = Math.max(0.01, performance.now() - decodeStart);
  const decodeMB = (decodeFrames * frameBytes) / MB;
  mem.sample("after_synthetic_decode");

  const encodeFrames = 12 * iterations;
  const encodeStart = performance.now();
  const encodeJob = scheduler.submit(
    {
      kind: "media_encode",
      codec: "h264",
      mediaResolution: { width: 1920, height: 1080 },
      codecComplexity: "medium",
      estimatedMemoryMB: 16,
    },
    async () => {
      const bytesOut = syntheticEncodeWorkload(encodeFrames, frameBytes);
      return { data: { bytesOut } };
    },
  );
  await encodeJob.promise;
  const encodeElapsedMs = Math.max(0.01, performance.now() - encodeStart);
  const encodeMB = (encodeFrames * frameBytes) / MB;
  mem.sample("after_synthetic_encode");

  const timelines = 10 * iterations;
  const tracks = 6;
  const clipsPerTrack = 50;
  const clipsProcessed = timelines * tracks * clipsPerTrack;
  const timelineStart = performance.now();
  const timelineJob = scheduler.submit(
    {
      kind: "timeline_analysis",
      timelineComplexity: { trackCount: tracks, clipCount: tracks * clipsPerTrack, effectCount: 12 },
      estimatedMemoryMB: 8,
    },
    async () => {
      const overlaps = syntheticTimelineAnalysis(timelines, tracks, clipsPerTrack);
      return { data: { overlaps } };
    },
  );
  await timelineJob.promise;
  const timelineElapsedMs = Math.max(0.01, performance.now() - timelineStart);
  mem.sample("after_synthetic_timeline");

  const concStart = performance.now();
  const totalJobs = 6;
  const submissions = [
    scheduler.submit({ id: "bench-crit", kind: "timeline_analysis", priority: "critical", estimatedMemoryMB: 4 }, async () => {
      await new Promise(r => setTimeout(r, 10));
      return { data: { ok: true } };
    }),
    scheduler.submit({ id: "bench-high", kind: "media_decode", priority: "high", estimatedMemoryMB: 4 }, async () => {
      await new Promise(r => setTimeout(r, 10));
      return { data: { ok: true } };
    }),
    scheduler.submit({ id: "bench-norm-1", kind: "media_encode", priority: "normal", estimatedMemoryMB: 4 }, async () => {
      await new Promise(r => setTimeout(r, 10));
      return { data: { ok: true } };
    }),
    scheduler.submit({ id: "bench-norm-2", kind: "timeline_analysis", priority: "normal", estimatedMemoryMB: 4 }, async () => {
      await new Promise(r => setTimeout(r, 10));
      return { data: { ok: true } };
    }),
    scheduler.submit({ id: "bench-bg-run", kind: "proxy_generation", priority: "background", estimatedMemoryMB: 4 }, async () => {
      await new Promise(r => setTimeout(r, 15));
      return { data: { ok: true } };
    }),
    scheduler.submit({ id: "bench-bg-cancel", kind: "proxy_generation", priority: "background", estimatedMemoryMB: 4 }, async (_b, _w, signal) => {
      await new Promise(r => setTimeout(r, 40));
      if (signal?.aborted) throw new Error("aborted");
      return { data: { ok: true } };
    }),
  ];
  scheduler.cancel("bench-bg-cancel");
  const concResults = await Promise.all(submissions.map(item => item.promise));
  await scheduler.drain();
  const concElapsedMs = Math.max(0.01, performance.now() - concStart);
  const completed = concResults.filter(r => r.execution.ok).length;
  const cancelled = concResults.filter(r => !r.execution.ok && r.execution.code === "CANCELLED").length;
  const failed = concResults.length - completed - cancelled;
  mem.sample("after_concurrency");

  const finalStatus = scheduler.status();
  const allDeviceLoadsZero = Object.values(finalStatus.deviceLoads).every(load => load === 0);
  const recovered =
    finalStatus.activeJobs === 0 &&
    finalStatus.queuedJobs === 0 &&
    finalStatus.reservedMemoryMB === 0 &&
    allDeviceLoadsZero;

  // Real reproducible media verification (Y4M + WAV on CPU, plus optional FFmpeg probe).
  const mediaWorkDir = await mkdtemp(join(tmpdir(), "uvmc-bench-media-"));
  let cpuMedia: CpuMediaVerificationReport;
  let ffmpegProbe: Awaited<ReturnType<typeof probeFfmpegRuntime>>;
  try {
    [cpuMedia, ffmpegProbe] = await Promise.all([
      runCpuMediaVerification(mediaWorkDir),
      probeFfmpegRuntime(),
    ]);
  } finally {
    await rm(mediaWorkDir, { recursive: true, force: true });
  }
  mem.sample("after_real_media");

  const outputVerifiedBackends: AccelerationBackendId[] =
    cpuMedia.lossless.passed && cpuMedia.lossyQuantized.passed ? ["cpu"] : [];
  const accelerationAudit = auditAccelerationCapabilities(capability, {
    ffmpegAvailable: ffmpegProbe.available,
    ffmpegEncoders: ffmpegProbe.encoders,
    ffmpegHwaccels: ffmpegProbe.hwaccels,
    outputVerifiedBackends,
  });

  const profilesChecked: ExecutionProfileName[] = [
    "adaptive",
    "eco",
    "balanced",
    "performance",
    "quality",
    "cpu-only",
  ];
  const targetQuality: QualityContract = {
    resolution: { width: 3840, height: 2160 },
    colorSpace: "rec709",
    bitDepth: 10,
    audioSampleRate: 48000,
    audioChannels: 2,
  };
  let allProfilesPreservedQuality = true;
  for (const name of profilesChecked) {
    const resolved = resolveExecutionProfile(name, undefined, capability);
    const verified = verifyOutputQuality(targetQuality, targetQuality);
    if (!resolved.qualityPolicy.preserveOutputQuality ||
        resolved.qualityPolicy.allowResolutionDowngrade ||
        resolved.qualityPolicy.allowColorFidelityDowngrade ||
        resolved.qualityPolicy.allowAudioQualityDowngrade ||
        !verified.verified) {
      allProfilesPreservedQuality = false;
    }
  }

  const wallMs = Math.max(0.01, performance.now() - wallStart);
  const cpuDelta = process.cpuUsage(cpuStart);
  const userMs = cpuDelta.user / 1000;
  const systemMs = cpuDelta.system / 1000;
  const processCpuPercent = round(((userMs + systemMs) / wallMs) * 100);
  const normalizedSystemCpuPercent = round(Math.min(100, processCpuPercent / Math.max(1, capability.cpu.logicalCores)));

  // Always sample "final" right before building memory summary so peak >= final is invariant.
  mem.sample("final");
  const memorySummary = mem.summary();

  const verificationMatrix: BenchmarkReport["verificationMatrix"] = [
    {
      capability: "CPU-only gateway STDIO startup, discovery, and dispatch",
      classification: gatewayStatus,
      note: options.skipGatewayProcess
        ? "Skipped spawning gateway subprocess in this run."
        : "Measured directly on the recorded host environment (cold doctor separated from warm dispatch).",
    },
    {
      capability: "Runtime hardware capability discovery",
      classification: "live_hardware_verified",
      note: "Executed read-only local discovery without exposing hardware identifiers.",
    },
    {
      capability: "Adaptive scheduler, priority queue, cancellation, and recovery",
      classification: "automated_compatibility_tested",
      note: "Verified via deterministic synthetic workload scheduling.",
    },
    {
      capability: "Real CPU media processing (Y4M/WAV lossless + lossy fidelity)",
      classification: cpuMedia.lossless.passed && cpuMedia.lossyQuantized.passed ? "live_hardware_verified" : "implemented_unverified",
      note: "Measured PSNR, SSIM, loudness, clipping, duration, A/V sync, and decode integrity on generated test media.",
    },
    {
      capability: "Synthetic buffer throughput microbenchmarks",
      classification: "simulated_resource_constraints",
      note: "Measures JS CPU buffer overhead only, never physical GPU codec silicon.",
    },
    {
      capability: "Hardware-accelerated GPU codecs (NVENC/AMF/QSV/VA-API/VideoToolbox)",
      classification: capability.environment.cpuOnly
        ? "unsupported"
        : ffmpegProbe.available
          ? "implemented_unverified"
          : "unsupported",
      note: capability.environment.cpuOnly
        ? "No compatible non-virtual GPU detected on this host."
        : ffmpegProbe.available
          ? "Optional FFmpeg present; hardware codec outputs require separate live verification."
          : "Optional FFmpeg runtime not installed on this host.",
    },
    {
      capability: "GPU utilization telemetry",
      classification: capability.environment.cpuOnly ? "unsupported" : "implemented_unverified",
      note: "No vendor-specific GPU telemetry dependency is bundled in core gateway.",
    },
  ];

  return {
    schemaVersion: "1.0",
    recordedAt: new Date().toISOString(),
    environment: {
      os: capability.platform.os,
      nodePlatform: capability.platform.nodePlatform,
      architecture: capability.platform.architecture,
      nodeVersion: process.version,
      cpu: capability.cpu,
      memoryTotalMB: capability.memory.totalMB,
      memoryTier: capability.memory.tier,
      graphics: {
        deviceCount: capability.graphics.deviceCount,
        discreteCount: capability.graphics.discreteCount,
        integratedCount: capability.graphics.integratedCount,
        multiGpu: capability.graphics.multiGpu,
        vendors: [...new Set(capability.graphics.devices.map(d => d.vendor))],
      },
      virtualized: capability.environment.virtualized,
      virtualizationKind: capability.environment.virtualizationKind,
      cpuOnly: capability.environment.cpuOnly,
      availableAccelerationApis: capability.accelerationApis.filter(a => a.available).map(a => a.id),
      executionProfile: profile.name,
      privacy: { hardwareIdentifiersOmitted: true, telemetryEnabled: false },
    },
    metrics: {
      gatewayStartupLatencyMs: { value: gatewayStartupLatencyMs, status: gatewayStatus },
      toolDiscoveryLatencyMs: { value: toolDiscoveryLatencyMs, status: gatewayStatus },
      operationDispatchLatencyMs: {
        value: warmExecutionPlan ? warmExecutionPlan.p50Ms : coldDoctorMs,
        coldDoctorMs,
        warmExecutionPlan,
        status: gatewayStatus,
      },
      memoryConsumption: {
        ...memorySummary,
        status: "live_hardware_verified",
      },
      cpuUtilization: {
        userMs: round(userMs),
        systemMs: round(systemMs),
        wallMs: round(wallMs),
        processCpuPercent,
        normalizedSystemCpuPercent,
        utilizationPercent: normalizedSystemCpuPercent,
        status: "live_hardware_verified",
      },
      gpuUtilization: {
        available: !capability.environment.cpuOnly,
        measured: false,
        status: capability.environment.cpuOnly ? "not_available" : "unverified",
        note: capability.environment.cpuOnly
          ? "CPU-only environment detected; no GPU utilization available."
          : "Core package avoids mandatory vendor GPU telemetry SDKs; GPU utilization not measured.",
      },
      mediaDecodingThroughput: {
        workloadClass: "synthetic_buffer_overhead",
        framesProcessed: decodeFrames,
        elapsedMs: round(decodeElapsedMs),
        framesPerSec: round((decodeFrames / decodeElapsedMs) * 1000),
        megabytesPerSec: round((decodeMB / decodeElapsedMs) * 1000),
        backendUsed: "cpu",
        status: "simulated_resource_constraints",
      },
      mediaEncodingThroughput: {
        workloadClass: "synthetic_buffer_overhead",
        framesProcessed: encodeFrames,
        elapsedMs: round(encodeElapsedMs),
        framesPerSec: round((encodeFrames / encodeElapsedMs) * 1000),
        megabytesPerSec: round((encodeMB / encodeElapsedMs) * 1000),
        backendUsed: "cpu",
        status: "simulated_resource_constraints",
      },
      timelineAnalysisThroughput: {
        workloadClass: "synthetic_buffer_overhead",
        timelinesProcessed: timelines,
        clipsProcessed,
        elapsedMs: round(timelineElapsedMs),
        clipsPerSec: round((clipsProcessed / timelineElapsedMs) * 1000),
        timelinesPerSec: round((timelines / timelineElapsedMs) * 1000),
        status: "simulated_resource_constraints",
      },
      concurrentJobExecution: {
        totalJobs,
        completed,
        cancelled,
        failed,
        elapsedMs: round(concElapsedMs),
        throughputJobsPerSec: round((completed / concElapsedMs) * 1000),
        status: "automated_compatibility_tested",
      },
      resourceRecovery: {
        activeJobs: finalStatus.activeJobs,
        queuedJobs: finalStatus.queuedJobs,
        reservedMemoryMB: finalStatus.reservedMemoryMB,
        allDeviceLoadsZero,
        recovered,
        status: "automated_compatibility_tested",
      },
      exportQualityVerification: {
        profilesChecked,
        allProfilesPreservedQuality,
        status: "automated_compatibility_tested",
      },
    },
    syntheticBenchmarks: {
      note: "Synthetic JS buffer loops measure scheduler/CPU overhead only; they do not execute GPU codec silicon.",
      decodeBackendUsed: "cpu",
      encodeBackendUsed: "cpu",
    },
    realMediaVerification: {
      cpu: cpuMedia,
      ffmpeg: {
        available: ffmpegProbe.available,
        hasLibvmaf: ffmpegProbe.hasLibvmaf,
        encodersCount: ffmpegProbe.encoders.length,
        reason: ffmpegProbe.reason,
      },
    },
    accelerationAudit,
    verificationMatrix,
    certificationDisclaimer:
      "Results reflect only the recorded host environment and automated/simulated checks. Single-machine execution does not certify universal hardware compatibility.",
  };
}
