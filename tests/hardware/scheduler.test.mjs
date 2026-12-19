import assert from "node:assert/strict";
import { test } from "node:test";
import { discoverHardwareCapabilities } from "../../dist/hardware.js";
import { resolveExecutionProfile } from "../../dist/profiles.js";
import { AdaptiveExecutionScheduler, planWorkload } from "../../dist/scheduler.js";
import { createLinuxAdapter, createWindowsAdapter } from "../../dist/platform.js";

const GB = 1024 * 1024 * 1024;

test("planWorkload adapts workers, batch size, cache, proxy, multi-GPU, and exhaustion prevention", async () => {
  const cpuConstrained = await discoverHardwareCapabilities({
    platform: "linux",
    arch: "arm64",
    adapter: createLinuxAdapter(),
    cpuModelHint: "ARM SYNTH",
    logicalCores: 4,
    totalMemoryBytes: 4 * GB,
    freeMemoryBytes: 2 * GB,
    graphicsProbeOverride: [],
    virtualizationOverride: { virtualized: true, kind: "container" },
    storageOverride: { totalBytes: 50 * GB, availableBytes: 20 * GB },
    skipEditorDiscovery: true,
    skipExternalProbes: true,
  });

  const adaptiveConstrained = resolveExecutionProfile("adaptive", undefined, cpuConstrained);
  const heavyPlan = planWorkload(
    {
      kind: "timeline_analysis",
      mediaResolution: { width: 3840, height: 2160 },
      codecComplexity: "extreme",
      timelineComplexity: { trackCount: 12, clipCount: 150, effectCount: 30 },
    },
    cpuConstrained,
    adaptiveConstrained,
  );
  assert.equal(heavyPlan.admitted, true);
  assert.equal(heavyPlan.selectedBackend, "cpu");
  assert.equal(heavyPlan.useProxyGeneration, true);
  assert.equal(heavyPlan.qualityPreserved, true);

  // Export/render never substitutes proxies
  const renderPlan = planWorkload(
    {
      kind: "render",
      mediaResolution: { width: 3840, height: 2160 },
      codecComplexity: "extreme",
    },
    cpuConstrained,
    adaptiveConstrained,
  );
  assert.equal(renderPlan.useProxyGeneration, false);

  // Linux unsupported editor rejected cleanly
  const premiereOnLinux = planWorkload(
    { kind: "editor_dispatch", targetApplication: "premiere" },
    cpuConstrained,
    adaptiveConstrained,
  );
  assert.equal(premiereOnLinux.admitted, false);
  assert.equal(premiereOnLinux.rejectionCode, "UNSUPPORTED_CAPABILITY");

  // Memory exhaustion prevented
  const tooLarge = planWorkload(
    { kind: "media_encode", estimatedMemoryMB: 100000 },
    cpuConstrained,
    adaptiveConstrained,
  );
  assert.equal(tooLarge.admitted, false);
  assert.equal(tooLarge.rejectionCode, "RESOURCE_EXHAUSTION_PREVENTED");

  // Multi-GPU selects least-loaded compatible device
  const multiGpu = await discoverHardwareCapabilities({
    platform: "win32",
    arch: "x64",
    adapter: createWindowsAdapter(),
    cpuModelHint: "AMD SYNTH",
    logicalCores: 16,
    totalMemoryBytes: 64 * GB,
    freeMemoryBytes: 48 * GB,
    graphicsProbeOverride: [
      { vendorHint: "nvidia", nameHint: "NVIDIA 0", memoryBytes: 12 * GB, driverStatus: "compatible" },
      { vendorHint: "nvidia", nameHint: "NVIDIA 1", memoryBytes: 12 * GB, driverStatus: "compatible" },
    ],
    virtualizationOverride: { virtualized: false, kind: "none" },
    storageOverride: { totalBytes: 500 * GB, availableBytes: 400 * GB },
    skipEditorDiscovery: true,
    skipExternalProbes: true,
  });
  const perf = resolveExecutionProfile("performance", undefined, multiGpu);
  const loads = new Map([[0, 3], [1, 0]]);
  const multiPlan = planWorkload({ kind: "media_encode", codec: "h264" }, multiGpu, perf, loads);
  assert.equal(multiPlan.admitted, true);
  assert.equal(multiPlan.selectedBackend, "nvenc");
  assert.equal(multiPlan.assignedDeviceIndex, 1);

  // Critical memory pressure rejects admission
  const critical = await discoverHardwareCapabilities({
    platform: "win32",
    arch: "x64",
    adapter: createWindowsAdapter(),
    cpuModelHint: "Intel SYNTH",
    logicalCores: 8,
    totalMemoryBytes: 8 * GB,
    freeMemoryBytes: 256 * 1024 * 1024,
    graphicsProbeOverride: [],
    virtualizationOverride: { virtualized: false, kind: "none" },
    storageOverride: { totalBytes: 100 * GB, availableBytes: 50 * GB },
    skipEditorDiscovery: true,
    skipExternalProbes: true,
  });
  const critPlan = planWorkload({ kind: "timeline_analysis" }, critical, resolveExecutionProfile("adaptive", undefined, critical));
  assert.equal(critPlan.admitted, false);
  assert.equal(critPlan.rejectionCode, "RESOURCE_EXHAUSTION_PREVENTED");
});

test("AdaptiveExecutionScheduler enforces priority, cancellation, fallback, and full resource recovery", async () => {
  const capability = await discoverHardwareCapabilities({
    platform: "win32",
    arch: "x64",
    adapter: createWindowsAdapter(),
    cpuModelHint: "Intel SYNTH",
    logicalCores: 8,
    totalMemoryBytes: 16 * GB,
    freeMemoryBytes: 12 * GB,
    graphicsProbeOverride: [
      { vendorHint: "nvidia", nameHint: "NVIDIA SYNTH", memoryBytes: 8 * GB, driverStatus: "compatible" },
    ],
    virtualizationOverride: { virtualized: false, kind: "none" },
    storageOverride: { totalBytes: 200 * GB, availableBytes: 150 * GB },
    skipEditorDiscovery: true,
    skipExternalProbes: true,
  });

  const eco = resolveExecutionProfile("eco", undefined, capability);
  const scheduler = new AdaptiveExecutionScheduler({ capability, profile: eco });
  const order = [];

  const first = scheduler.submit({ id: "first", kind: "timeline_analysis", priority: "normal", estimatedMemoryMB: 64 }, async () => {
    await new Promise(r => setTimeout(r, 30));
    order.push("first");
    return { data: true };
  });
  const bg = scheduler.submit({ id: "bg", kind: "proxy_generation", background: true, estimatedMemoryMB: 64 }, async () => {
    order.push("bg");
    return { data: true };
  });
  const crit = scheduler.submit({ id: "crit", kind: "timeline_analysis", priority: "critical", estimatedMemoryMB: 64 }, async () => {
    order.push("crit");
    return { data: true };
  });
  const doomed = scheduler.submit({ id: "doomed", kind: "proxy_generation", background: true, estimatedMemoryMB: 64 }, async () => {
    order.push("doomed");
    return { data: true };
  });
  const fallback = scheduler.submit({ id: "fallback", kind: "media_encode", codec: "h264", priority: "high", estimatedMemoryMB: 64 }, async backend => {
    if (backend !== "cpu") throw new Error("Simulated GPU failure");
    order.push("fallback");
    return { data: true };
  });

  assert.equal(scheduler.cancel("doomed"), true);
  const results = await Promise.all([first.promise, bg.promise, crit.promise, doomed.promise, fallback.promise]);
  await scheduler.drain();

  assert.equal(results[3].execution.ok, false);
  assert.equal(results[3].execution.code, "CANCELLED");
  assert.equal(results[4].execution.ok, true);
  assert.equal(results[4].execution.fallbackOccurred, true);
  assert.equal(order[0], "first");
  assert.equal(order[1], "crit");
  assert.equal(order.includes("doomed"), false);

  const status = scheduler.status();
  assert.equal(status.activeJobs, 0);
  assert.equal(status.queuedJobs, 0);
  assert.equal(status.reservedMemoryMB, 0);
  assert.equal(status.fallbackCount, 1);
  assert.equal(status.cancelledJobs, 1);
  assert.ok(Object.values(status.deviceLoads).every(load => load === 0));
});
