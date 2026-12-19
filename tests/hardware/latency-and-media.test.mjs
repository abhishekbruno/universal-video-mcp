import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  auditAccelerationCapabilities,
  selectCandidateBackends,
} from "../../dist/acceleration.js";
import {
  packageArchitectureSummary,
  validateManagedProvenance,
} from "../../dist/components.js";
import { discoverHardwareCapabilities } from "../../dist/hardware.js";
import { runDispatchLatencyProfile, summarizeLatencies } from "../../dist/latency.js";
import { runCpuMediaVerification } from "../../dist/media.js";
import { createWindowsAdapter } from "../../dist/platform.js";
import { resolveExecutionProfile } from "../../dist/profiles.js";

const GB = 1024 * 1024 * 1024;

test("summarizeLatencies computes exact nearest-rank p50, p95, and p99", () => {
  const empty = summarizeLatencies([]);
  assert.equal(empty.count, 0);
  assert.equal(empty.p50Ms, 0);

  const values = Array.from({ length: 100 }, (_, i) => i + 1);
  const stats = summarizeLatencies(values);
  assert.equal(stats.count, 100);
  assert.equal(stats.minMs, 1);
  assert.equal(stats.maxMs, 100);
  assert.equal(stats.p50Ms, 50);
  assert.equal(stats.p95Ms, 95);
  assert.equal(stats.p99Ms, 99);
});

test("acceleration 7-state audit never conflates hardware detection with runtime execution", async () => {
  const cap = await discoverHardwareCapabilities({
    platform: "win32",
    arch: "x64",
    adapter: createWindowsAdapter(),
    cpuModelHint: "Intel SYNTH",
    logicalCores: 12,
    totalMemoryBytes: 16 * GB,
    freeMemoryBytes: 10 * GB,
    graphicsProbeOverride: [
      { vendorHint: "nvidia", nameHint: "NVIDIA SYNTH", memoryBytes: 4 * GB, driverStatus: "compatible" },
      { vendorHint: "intel", nameHint: "Intel UHD SYNTH", memoryBytes: 2 * GB, driverStatus: "compatible" },
    ],
    virtualizationOverride: { virtualized: false, kind: "none" },
    storageOverride: { totalBytes: 200 * GB, availableBytes: 100 * GB },
    skipEditorDiscovery: true,
    skipExternalProbes: true,
  });

  // Without FFmpeg installed, GPU backends must be DISCOVERABLE, never RUNTIME_AVAILABLE or VERIFIED.
  const withoutFfmpeg = auditAccelerationCapabilities(cap, {
    ffmpegAvailable: false,
    outputVerifiedBackends: ["cpu"],
  });
  assert.equal(withoutFfmpeg.length, 13);
  const byId = new Map(withoutFfmpeg.map(entry => [entry.id, entry]));
  assert.equal(byId.get("cpu").maturityState, "OUTPUT_VERIFIED");
  assert.equal(byId.get("nvenc").hardwareDetected, true);
  assert.equal(byId.get("nvenc").runtimeAvailable, false);
  assert.equal(byId.get("nvenc").maturityState, "DISCOVERABLE");
  assert.equal(byId.get("cuda").executionImplemented, false);
  assert.equal(byId.get("cuda").maturityState, "DISCOVERABLE");
  assert.equal(byId.get("vaapi").maturityState, "UNSUPPORTED");
  assert.equal(byId.get("videotoolbox").maturityState, "UNSUPPORTED");

  // With requireExecutableRuntime=true, selection skips unverified GPU runtimes and picks CPU.
  const adaptive = resolveExecutionProfile("adaptive", undefined, cap);
  const strictSelection = selectCandidateBackends(
    { kind: "media_encode", codec: "h264" },
    cap,
    adaptive,
    { requireExecutableRuntime: true, runtimeEvidence: { ffmpegAvailable: false } },
  );
  assert.deepEqual(strictSelection.candidates, ["cpu"]);
  assert.ok(strictSelection.rejected.some(r => r.id === "nvenc"));

  // With FFmpeg exposing h264_nvenc, nvenc transitions to EXECUTION_IMPLEMENTED / runtimeAvailable=true.
  const withFfmpeg = new Map(
    auditAccelerationCapabilities(cap, {
      ffmpegAvailable: true,
      ffmpegEncoders: ["h264_nvenc"],
      ffmpegHwaccels: ["cuda"],
    }).map(e => [e.id, e]),
  );
  assert.equal(withFfmpeg.get("nvenc").runtimeAvailable, true);
  assert.equal(withFfmpeg.get("nvenc").maturityState, "EXECUTION_IMPLEMENTED");
});

test("real reproducible Y4M/WAV CPU media verification distinguishes lossless from lossy", async () => {
  const dir = await mkdtemp(join(tmpdir(), "uvmc-media-test-"));
  try {
    const report = await runCpuMediaVerification(dir);
    assert.equal(report.backend, "cpu");
    assert.equal(report.executed, true);

    const lossless = report.lossless;
    assert.equal(lossless.mode, "lossless");
    assert.equal(lossless.passed, true);
    assert.equal(lossless.measuredMediaFidelity.video.bitExact, true);
    assert.equal(lossless.measuredMediaFidelity.video.psnrInfinite, true);
    assert.equal(lossless.measuredMediaFidelity.video.ssimY, 1);
    assert.equal(lossless.measuredMediaFidelity.video.frameLoss, 0);
    assert.equal(lossless.measuredMediaFidelity.audioClippingSamples, 0);
    assert.equal(lossless.measuredMediaFidelity.avSyncDeltaMs, 0);
    assert.equal(lossless.measuredMediaFidelity.decodeIntegrity, true);

    const lossy = report.lossyQuantized;
    assert.equal(lossy.mode, "lossy");
    assert.equal(lossy.passed, true);
    assert.equal(lossy.measuredMediaFidelity.video.bitExact, false);
    assert.equal(lossy.measuredMediaFidelity.video.psnrInfinite, false);
    assert.ok(lossy.measuredMediaFidelity.video.psnrOverallDb > 20);
    assert.ok(lossy.measuredMediaFidelity.video.ssimY >= 0.85 && lossy.measuredMediaFidelity.video.ssimY < 1);
    assert.equal(lossy.measuredMediaFidelity.video.frameLoss, 0);
    assert.equal(lossy.measuredMediaFidelity.resolutionMatched, true);
    assert.equal(lossy.measuredMediaFidelity.frameRateMatched, true);
    assert.equal(lossy.measuredMediaFidelity.decodeIntegrity, true);
    assert.equal(lossy.measuredMediaFidelity.video.vmaf.available, false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("dispatch latency profiler separates cold start, warm gateway, and persistent backend", async () => {
  const profile = await runDispatchLatencyProfile({ warmIterations: 8 });
  assert.equal(profile.warmIterations, 8);
  assert.ok(profile.gateway.coldStartupConnectMs > 0);
  assert.ok(profile.gateway.coldDoctorMs > 0);
  assert.equal(profile.gateway.warmExecutionPlan.count, 8);
  assert.equal(profile.gateway.warmHardwareProfile.count, 8);
  assert.equal(profile.backendFixture.warmCall.count, 8);
  assert.ok(profile.gateway.warmHardwareProfile.p50Ms < profile.gateway.coldHardwareProfileMs + 50);
  assert.match(profile.nativeEditorOperationLatency, /UNESTABLISHED/i);
  assert.equal(profile.backendFixture.stageBreakdown.nativeOperationMs, 0);
});

test("package architecture separates core from optional components and validates provenance manifest", async () => {
  const summary = packageArchitectureSummary();
  assert.equal(summary.corePackageIncludesCommercialEditors, false);
  assert.equal(summary.corePackageIncludesResearchRepos, false);
  assert.equal(summary.corePackageIncludesLargeModels, false);
  assert.ok(summary.optionalComponents.every(c => c.bundledInCoreNpm === false));

  const provenancePath = fileURLToPath(new URL("../../third-party/provenance.json", import.meta.url));
  const provenance = JSON.parse(await readFile(provenancePath, "utf8"));
  const result = validateManagedProvenance(provenance);
  assert.equal(result.valid, true, result.issues.join("; "));

  const invalid = validateManagedProvenance({ components: [{ commit: "bad", license: "GPL-3.0" }] });
  assert.equal(invalid.valid, false);
  assert.ok(invalid.issues.length >= 3);
});
