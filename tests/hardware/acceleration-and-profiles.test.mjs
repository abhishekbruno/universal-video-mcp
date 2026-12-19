import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import {
  ACCELERATION_CATALOG,
  executeWithGracefulDegradation,
  verifyCoreDependencyIsolation,
} from "../../dist/acceleration.js";
import { discoverHardwareCapabilities } from "../../dist/hardware.js";
import {
  ALL_EXECUTION_PROFILES,
  DEFAULT_EXECUTION_PROFILE,
  resolveExecutionProfile,
} from "../../dist/profiles.js";
import { createWindowsAdapter } from "../../dist/platform.js";

const GB = 1024 * 1024 * 1024;

async function nvidiaCapability() {
  return discoverHardwareCapabilities({
    platform: "win32",
    arch: "x64",
    adapter: createWindowsAdapter(),
    cpuModelHint: "Intel SYNTH",
    logicalCores: 12,
    totalMemoryBytes: 32 * GB,
    freeMemoryBytes: 24 * GB,
    graphicsProbeOverride: [
      { vendorHint: "nvidia", nameHint: "NVIDIA SYNTH", memoryBytes: 8 * GB, driverStatus: "compatible" },
    ],
    virtualizationOverride: { virtualized: false, kind: "none" },
    storageOverride: { totalBytes: 500 * GB, availableBytes: 250 * GB },
    skipEditorDiscovery: true,
    skipExternalProbes: true,
  });
}

test("acceleration catalog covers all required backends and core package has zero GPU dependencies", async () => {
  const required = [
    "cpu", "cuda", "nvenc", "nvdec", "amf", "qsv", "vaapi",
    "videotoolbox", "metal", "vulkan", "directml", "opencl", "onnxruntime",
  ];
  for (const id of required) {
    assert.ok(ACCELERATION_CATALOG[id], `Missing backend ${id}`);
    assert.equal(ACCELERATION_CATALOG[id].mandatoryForCore, false);
  }
  assert.equal(ACCELERATION_CATALOG.cpu.builtInFallback, true);

  const pkgPath = fileURLToPath(new URL("../../package.json", import.meta.url));
  const pkg = JSON.parse(await readFile(pkgPath, "utf8"));
  const check = verifyCoreDependencyIsolation(pkg);
  assert.equal(check.isolated, true, check.violations.join("; "));

  const badCheck = verifyCoreDependencyIsolation({
    dependencies: { "node-cuda-runtime": "1.0.0", "onnxruntime-node": "1.0.0" },
  });
  assert.equal(badCheck.isolated, false);
  assert.equal(badCheck.violations.length, 2);
});

test("all execution profiles preserve output quality and validate custom overrides strictly", async () => {
  assert.equal(DEFAULT_EXECUTION_PROFILE, "adaptive");
  const cap = await nvidiaCapability();

  for (const name of ALL_EXECUTION_PROFILES) {
    const profile = resolveExecutionProfile(
      name,
      name === "custom" ? { maxWorkers: 4, maxMemoryRatio: 0.5, allowGpu: true, cacheBudgetMB: 512 } : undefined,
      cap,
    );
    assert.equal(profile.qualityPolicy.preserveOutputQuality, true);
    assert.equal(profile.qualityPolicy.allowResolutionDowngrade, false);
    assert.equal(profile.qualityPolicy.allowColorFidelityDowngrade, false);
    assert.equal(profile.qualityPolicy.allowAudioQualityDowngrade, false);
  }

  assert.equal(resolveExecutionProfile("cpu-only", undefined, cap).allowGpu, false);
  assert.equal(resolveExecutionProfile("eco", undefined, cap).maxConcurrentJobs, 1);
  assert.throws(() => resolveExecutionProfile("nonexistent", undefined, cap));
  assert.throws(() => resolveExecutionProfile("custom", { allowResolutionDowngrade: true }, cap));
  assert.throws(() => resolveExecutionProfile("custom", { preserveOutputQuality: false }, cap));
  assert.throws(() => resolveExecutionProfile("custom", { maxMemoryRatio: 0.99 }, cap));
  assert.throws(() => resolveExecutionProfile("custom", { preferredBackends: ["invalid-api"] }, cap));
});

test("graceful degradation runs accelerated, falls back safely, and rejects unsupported or downgraded output", async () => {
  const cap = await nvidiaCapability();
  const adaptive = resolveExecutionProfile("adaptive", undefined, cap);
  const cpuOnly = resolveExecutionProfile("cpu-only", undefined, cap);
  const targetQuality = {
    resolution: { width: 3840, height: 2160 },
    colorSpace: "rec709",
    bitDepth: 10,
    audioSampleRate: 48000,
    audioChannels: 2,
  };

  // Accelerated success
  const accelOk = await executeWithGracefulDegradation(
    { kind: "media_encode", codec: "h264", qualityTarget: targetQuality },
    cap,
    adaptive,
    async () => ({ outputQuality: targetQuality, data: { ok: true } }),
  );
  assert.equal(accelOk.ok, true);
  assert.equal(accelOk.backendUsed, "nvenc");
  assert.equal(accelOk.accelerated, true);
  assert.equal(accelOk.fallbackOccurred, false);
  assert.equal(accelOk.outputVerified, true);

  // Accelerated failure -> transparent CPU fallback
  const fallbackOk = await executeWithGracefulDegradation(
    { kind: "media_encode", codec: "h264", qualityTarget: targetQuality },
    cap,
    adaptive,
    async backend => {
      if (backend !== "cpu") throw new Error("Simulated driver failure");
      return { outputQuality: targetQuality, data: { ok: true } };
    },
  );
  assert.equal(fallbackOk.ok, true);
  assert.equal(fallbackOk.backendUsed, "cpu");
  assert.equal(fallbackOk.accelerated, false);
  assert.equal(fallbackOk.fallbackOccurred, true);
  assert.match(fallbackOk.fallbackReason ?? "", /driver failure/i);

  // Unsupported capability (GPU backend required under cpu-only profile)
  const unsupported = await executeWithGracefulDegradation(
    { kind: "media_encode", codec: "h264", requiredBackend: "nvenc" },
    cap,
    cpuOnly,
    async () => ({ data: { ok: true } }),
  );
  assert.equal(unsupported.ok, false);
  assert.equal(unsupported.code, "UNSUPPORTED_CAPABILITY");

  // Silent quality downgrade rejected
  const downgraded = await executeWithGracefulDegradation(
    { kind: "media_encode", codec: "h264", qualityTarget: targetQuality },
    cap,
    adaptive,
    async () => ({
      outputQuality: { ...targetQuality, resolution: { width: 1920, height: 1080 } },
    }),
  );
  assert.equal(downgraded.ok, false);
  assert.equal(downgraded.code, "QUALITY_PRESERVATION_VIOLATION");
});
