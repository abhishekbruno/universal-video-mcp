import assert from "node:assert/strict";
import { test } from "node:test";
import {
  classifyCpuArchitecture,
  classifyCpuVendor,
  classifyGpuFormFactor,
  classifyGpuVendor,
  classifyMemoryTier,
  computePressure,
  discoverHardwareCapabilities,
  stableHardwareSummary,
} from "../../dist/hardware.js";
import {
  createLinuxAdapter,
  createMacOSAdapter,
  createWindowsAdapter,
} from "../../dist/platform.js";

const MB = 1024 * 1024;
const GB = 1024 * MB;

test("classifies Intel, AMD, ARM, and Apple Silicon CPUs and architectures without retaining model strings", () => {
  assert.equal(classifyCpuVendor("Intel(R) Core(TM) i7-12700", "x64", "win32"), "intel");
  assert.equal(classifyCpuVendor("AMD Ryzen 9 7950X 16-Core Processor", "x64", "win32"), "amd");
  assert.equal(classifyCpuVendor("Apple M3 Pro", "arm64", "darwin"), "apple");
  assert.equal(classifyCpuVendor("ARM Cortex-A78", "arm64", "linux"), "arm");
  assert.equal(classifyCpuVendor("Unknown Generic CPU", "x64", "linux"), "unknown");

  assert.equal(classifyCpuArchitecture("x64"), "x64");
  assert.equal(classifyCpuArchitecture("arm64"), "arm64");
  assert.equal(classifyCpuArchitecture("x86_64"), "x64");
  assert.equal(classifyCpuArchitecture("aarch64"), "arm64");
  assert.equal(classifyCpuArchitecture("ia32"), "ia32");
  assert.equal(classifyCpuArchitecture("mips64"), "unknown");
});

test("classifies GPU vendors, form factors, memory tiers, and pressure levels", () => {
  assert.equal(classifyGpuVendor("nvidia", "GeForce RTX"), "nvidia");
  assert.equal(classifyGpuVendor("0x1002", "Radeon"), "amd");
  assert.equal(classifyGpuVendor("VEN_8086", "Intel Iris Xe"), "intel");
  assert.equal(classifyGpuVendor("apple", "Apple M2"), "apple");
  assert.equal(classifyGpuVendor("unknown", ""), "unknown");

  assert.equal(
    classifyGpuFormFactor("intel", { vendorHint: "intel", nameHint: "Intel Arc A770", memoryBytes: 16 * GB }, "windows"),
    "discrete",
  );
  assert.equal(
    classifyGpuFormFactor("intel", { vendorHint: "intel", nameHint: "Intel UHD Graphics 770", memoryBytes: 128 * MB }, "windows"),
    "integrated",
  );
  assert.equal(
    classifyGpuFormFactor("apple", { vendorHint: "apple", unifiedMemory: true }, "macos"),
    "unified",
  );
  assert.equal(
    classifyGpuFormFactor("nvidia", { vendorHint: "nvidia", virtual: true }, "linux"),
    "virtual",
  );

  assert.equal(classifyMemoryTier(4096), "constrained");
  assert.equal(classifyMemoryTier(8192), "standard");
  assert.equal(classifyMemoryTier(16384), "high");
  assert.equal(classifyMemoryTier(65536), "workstation");

  const lowPressure = computePressure(16384, 12000, 0.2, 50000);
  assert.equal(lowPressure.memoryPressure, "low");
  assert.equal(lowPressure.cpuPressure, "low");
  assert.equal(lowPressure.storagePressure, "low");

  const criticalPressure = computePressure(16384, 1000, 0.95, 500);
  assert.equal(criticalPressure.memoryPressure, "critical");
  assert.equal(criticalPressure.cpuPressure, "critical");
  assert.equal(criticalPressure.storagePressure, "critical");
});

test("discovers diverse hardware topologies via injected probes with zero sensitive identifiers", async () => {
  const cases = [
    {
      name: "Intel CPU + integrated GPU (Windows)",
      options: {
        platform: "win32",
        arch: "x64",
        adapter: createWindowsAdapter(),
        cpuModelHint: "Intel(R) Core(TM) i5-SYNTH-SERIAL-123",
        logicalCores: 8,
        totalMemoryBytes: 16 * GB,
        freeMemoryBytes: 10 * GB,
        graphicsProbeOverride: [
          { vendorHint: "intel", nameHint: "Intel UHD Graphics SYNTH", memoryBytes: 128 * MB, driverStatus: "compatible" },
        ],
        virtualizationOverride: { virtualized: false, kind: "none" },
      },
      expect: { cpuVendor: "intel", cpuOnly: false, multiGpu: false, apis: ["cpu", "qsv", "directml", "vulkan"] },
    },
    {
      name: "AMD CPU + discrete GPU (Windows)",
      options: {
        platform: "win32",
        arch: "x64",
        adapter: createWindowsAdapter(),
        cpuModelHint: "AMD Ryzen SYNTH-SERIAL-456",
        logicalCores: 16,
        totalMemoryBytes: 32 * GB,
        freeMemoryBytes: 24 * GB,
        graphicsProbeOverride: [
          { vendorHint: "amd", nameHint: "AMD Radeon RX SYNTH", memoryBytes: 8 * GB, driverStatus: "compatible" },
        ],
        virtualizationOverride: { virtualized: false, kind: "none" },
      },
      expect: { cpuVendor: "amd", cpuOnly: false, multiGpu: false, apis: ["cpu", "amf", "directml", "vulkan"] },
    },
    {
      name: "Apple Silicon unified GPU (macOS)",
      options: {
        platform: "darwin",
        arch: "arm64",
        adapter: createMacOSAdapter(),
        cpuModelHint: "Apple M-SYNTH-SERIAL",
        logicalCores: 10,
        totalMemoryBytes: 24 * GB,
        freeMemoryBytes: 16 * GB,
        graphicsProbeOverride: [
          { vendorHint: "apple", nameHint: "Apple SYNTH GPU", sharedMemoryBytes: 24 * GB, unifiedMemory: true, driverStatus: "compatible" },
        ],
        virtualizationOverride: { virtualized: false, kind: "none" },
      },
      expect: { cpuVendor: "apple", cpuOnly: false, multiGpu: false, apis: ["cpu", "metal", "videotoolbox"] },
    },
    {
      name: "ARM64 CPU-only container (Linux)",
      options: {
        platform: "linux",
        arch: "arm64",
        adapter: createLinuxAdapter(),
        cpuModelHint: "ARM Neoverse SYNTH",
        logicalCores: 4,
        totalMemoryBytes: 4 * GB,
        freeMemoryBytes: 3 * GB,
        graphicsProbeOverride: [],
        virtualizationOverride: { virtualized: true, kind: "container" },
      },
      expect: { cpuVendor: "arm", cpuOnly: true, multiGpu: false, virtualized: true, apis: ["cpu"] },
    },
    {
      name: "Multi-GPU NVIDIA + Intel (Linux VA-API)",
      options: {
        platform: "linux",
        arch: "x64",
        adapter: createLinuxAdapter(),
        cpuModelHint: "Intel Xeon SYNTH",
        logicalCores: 32,
        totalMemoryBytes: 64 * GB,
        freeMemoryBytes: 48 * GB,
        graphicsProbeOverride: [
          { vendorHint: "nvidia", nameHint: "NVIDIA SYNTH GPU 0", memoryBytes: 12 * GB, driverStatus: "compatible", deviceNodePresent: true },
          { vendorHint: "intel", nameHint: "Intel UHD SYNTH GPU 1", memoryBytes: 256 * MB, driverStatus: "compatible", deviceNodePresent: true },
        ],
        virtualizationOverride: { virtualized: false, kind: "none" },
        optionalPackages: { onnxruntime: true },
      },
      expect: { cpuVendor: "intel", cpuOnly: false, multiGpu: true, apis: ["cpu", "cuda", "nvenc", "nvdec", "qsv", "vaapi", "onnxruntime"] },
    },
    {
      name: "Virtualized VM with virtual adapter (Windows)",
      options: {
        platform: "win32",
        arch: "x64",
        adapter: createWindowsAdapter(),
        cpuModelHint: "Intel SYNTH",
        logicalCores: 2,
        totalMemoryBytes: 6 * GB,
        freeMemoryBytes: 4 * GB,
        graphicsProbeOverride: [
          { vendorHint: "other", nameHint: "Microsoft Basic Display Adapter", virtual: true, driverStatus: "compatible" },
        ],
        virtualizationOverride: { virtualized: true, kind: "vm" },
      },
      expect: { cpuVendor: "intel", cpuOnly: true, multiGpu: false, virtualized: true, apis: ["cpu"] },
    },
  ];

  for (const testCase of cases) {
    const profile = await discoverHardwareCapabilities({
      ...testCase.options,
      storageOverride: { totalBytes: 200 * GB, availableBytes: 100 * GB },
      skipEditorDiscovery: true,
      skipExternalProbes: true,
    });
    assert.equal(profile.cpu.vendor, testCase.expect.cpuVendor, testCase.name);
    assert.equal(profile.environment.cpuOnly, testCase.expect.cpuOnly, testCase.name);
    assert.equal(profile.environment.multiGpu, testCase.expect.multiGpu, testCase.name);
    if (testCase.expect.virtualized !== undefined) {
      assert.equal(profile.environment.virtualized, testCase.expect.virtualized, testCase.name);
    }
    const available = profile.accelerationApis.filter(api => api.available).map(api => api.id);
    for (const expectedApi of testCase.expect.apis) {
      assert.ok(available.includes(expectedApi), `${testCase.name}: expected API '${expectedApi}' in ${available.join(",")}`);
    }
    assert.equal(profile.privacy.hardwareIdentifiersOmitted, true);
    assert.equal(profile.privacy.telemetryEnabled, false);

    // Ensure raw model/name hints and synthetic serial tokens never leak.
    const serialized = JSON.stringify(profile);
    assert.equal(serialized.includes("SYNTH"), false, `${testCase.name}: raw hardware hint leaked`);
    assert.equal(serialized.includes("SERIAL"), false, `${testCase.name}: serial token leaked`);

    const summary = stableHardwareSummary(profile, "adaptive");
    const summaryText = JSON.stringify(summary);
    assert.equal(summaryText.includes("availableMB"), false);
    assert.equal(summaryText.includes("pressure"), false);
    assert.equal(summaryText.includes("executable"), false);
    assert.equal(summaryText.includes("processEnvironment"), false);
  }
});

test("live runtime hardware discovery succeeds cleanly on current host", async () => {
  const profile = await discoverHardwareCapabilities({ skipEditorDiscovery: true, skipExternalProbes: true });
  assert.equal(profile.schemaVersion, "1.0");
  assert.ok(profile.cpu.logicalCores >= 1);
  assert.ok(profile.memory.totalMB > 0);
  assert.ok(profile.accelerationApis.some(api => api.id === "cpu" && api.available));
  assert.equal(profile.privacy.telemetryEnabled, false);
});
