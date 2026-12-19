export type CoreModuleDescriptor = {
  name: string;
  file: string;
  responsibility: string;
  mandatory: true;
};

export type OptionalComponentDescriptor = {
  id:
    | "premiere-connector"
    | "resolve-connector"
    | "media-processing-utilities"
    | "hardware-acceleration"
    | "media-intelligence"
    | "advanced-editing-skills";
  name: string;
  purpose: string;
  acquisitionMode: "explicit-operator-setup" | "optional-local-binary" | "optional-peer-package" | "deferred";
  bundledInCoreNpm: false;
  integrityVerified: boolean;
  versionPinned: boolean;
  licenseValidated: boolean;
  repairSupported: boolean;
  removalSupported: boolean;
};

export const CORE_MODULES: readonly CoreModuleDescriptor[] = Object.freeze([
  { name: "CLI", file: "dist/cli.js", responsibility: "Command-line interface and MCP server entrypoint", mandatory: true },
  { name: "MCP gateway", file: "dist/backends.js", responsibility: "STDIO routing, persistent backend lifecycle, and catalog caching", mandatory: true },
  { name: "Security engine", file: "dist/tool-policy.js", responsibility: "Exact operator grants, project pinning, redaction, and network guards", mandatory: true },
  { name: "Privacy guard", file: "dist/privacy.js", responsibility: "Response sanitization and safe failure reporting", mandatory: true },
  { name: "Capability registry", file: "dist/acceleration.js", responsibility: "Backend catalog, maturity audit, and graceful degradation", mandatory: true },
  { name: "Platform adapters", file: "dist/platform.js", responsibility: "Windows, macOS, Linux, and fallback OS adapters", mandatory: true },
  { name: "Hardware discovery", file: "dist/hardware.js", responsibility: "Sanitized runtime resource discovery and pressure calculation", mandatory: true },
  { name: "Execution profiles", file: "dist/profiles.js", responsibility: "Adaptive/Eco/Balanced/Performance/Quality/CPU-Only/Custom profiles", mandatory: true },
  { name: "Execution scheduler", file: "dist/scheduler.js", responsibility: "Bounded concurrency, prioritization, cancellation, and recovery", mandatory: true },
  { name: "Diagnostics & latency", file: "dist/latency.js", responsibility: "Stage-level dispatch latency profiling and p50/p95/p99 reporting", mandatory: true },
  { name: "Media verification", file: "dist/media.js", responsibility: "Deterministic Y4M/WAV generation, fidelity checks, and optional FFmpeg adapter", mandatory: true },
  { name: "Benchmarks", file: "dist/benchmark.js", responsibility: "Reproducible hardware-independent benchmarks with strict RSS tracking", mandatory: true },
]);

export const OPTIONAL_COMPONENTS: readonly OptionalComponentDescriptor[] = Object.freeze([
  {
    id: "premiere-connector",
    name: "Adobe Premiere Pro MCP connector",
    purpose: "Managed external Premiere Pro MCP server and CEP/UXP connector assets",
    acquisitionMode: "explicit-operator-setup",
    bundledInCoreNpm: false,
    integrityVerified: true,
    versionPinned: true,
    licenseValidated: true,
    repairSupported: true,
    removalSupported: true,
  },
  {
    id: "resolve-connector",
    name: "DaVinci Resolve MCP connector",
    purpose: "Managed external Resolve MCP server and hash-pinned Python environment",
    acquisitionMode: "explicit-operator-setup",
    bundledInCoreNpm: false,
    integrityVerified: true,
    versionPinned: true,
    licenseValidated: true,
    repairSupported: true,
    removalSupported: true,
  },
  {
    id: "media-processing-utilities",
    name: "FFmpeg / ffprobe utilities",
    purpose: "Optional portable media decoding, encoding, probing, and VMAF evaluation",
    acquisitionMode: "optional-local-binary",
    bundledInCoreNpm: false,
    integrityVerified: false,
    versionPinned: false,
    licenseValidated: false,
    repairSupported: false,
    removalSupported: false,
  },
  {
    id: "hardware-acceleration",
    name: "Vendor hardware acceleration runtimes",
    purpose: "Optional CUDA, NVENC/NVDEC, AMF, Quick Sync, VA-API, VideoToolbox, Metal, Vulkan, DirectML, OpenCL",
    acquisitionMode: "optional-local-binary",
    bundledInCoreNpm: false,
    integrityVerified: false,
    versionPinned: false,
    licenseValidated: false,
    repairSupported: false,
    removalSupported: false,
  },
  {
    id: "media-intelligence",
    name: "ONNX Runtime inference",
    purpose: "Optional portable ML inference runtime (onnxruntime-node)",
    acquisitionMode: "optional-peer-package",
    bundledInCoreNpm: false,
    integrityVerified: false,
    versionPinned: false,
    licenseValidated: false,
    repairSupported: false,
    removalSupported: false,
  },
  {
    id: "advanced-editing-skills",
    name: "Advanced editing skill libraries",
    purpose: "Deferred until live native editor certification passes",
    acquisitionMode: "deferred",
    bundledInCoreNpm: false,
    integrityVerified: false,
    versionPinned: false,
    licenseValidated: false,
    repairSupported: false,
    removalSupported: false,
  },
]);

export type ProvenanceComponent = {
  repository?: string;
  commit?: string;
  archiveSha256?: string;
  pinnedArchiveSha256?: string;
  pinnedArchiveUrl?: string;
  license?: string;
};

export type ProvenanceManifest = {
  components?: ProvenanceComponent[];
};

const APPROVED_LICENSES = new Set(["MIT", "Apache-2.0", "BSD-2-Clause", "BSD-3-Clause", "ISC"]);
const SHA256_HEX = /^[a-f0-9]{64}$/;
const GIT_SHA = /^[a-f0-9]{40}$/;

export function validateManagedProvenance(manifest: ProvenanceManifest): { valid: boolean; issues: string[] } {
  const issues: string[] = [];
  if (!Array.isArray(manifest.components) || manifest.components.length === 0) {
    return { valid: false, issues: ["Provenance manifest must declare at least one component."] };
  }
  for (let i = 0; i < manifest.components.length; i++) {
    const comp = manifest.components[i];
    const label = comp.repository ?? `component[${i}]`;
    if (!comp.commit || !GIT_SHA.test(comp.commit)) {
      issues.push(`${label}: missing or invalid 40-hex pinned commit.`);
    }
    if (!comp.archiveSha256 || !SHA256_HEX.test(comp.archiveSha256)) {
      issues.push(`${label}: missing or invalid archiveSha256.`);
    }
    if (!comp.pinnedArchiveSha256 || !SHA256_HEX.test(comp.pinnedArchiveSha256)) {
      issues.push(`${label}: missing or invalid pinnedArchiveSha256.`);
    }
    if (!comp.license || !APPROVED_LICENSES.has(comp.license)) {
      issues.push(`${label}: license '${comp.license ?? "missing"}' is not in the approved SPDX list.`);
    }
  }
  return { valid: issues.length === 0, issues };
}

export function packageArchitectureSummary() {
  return {
    architecture: "package-first-modular",
    corePackageIncludesCommercialEditors: false,
    corePackageIncludesResearchRepos: false,
    corePackageIncludesLargeModels: false,
    coreModules: CORE_MODULES,
    optionalComponents: OPTIONAL_COMPONENTS,
  };
}
