# Phase 12 Remediation Report

## Issues Discovered

1. **Benchmark RSS accounting bug**: `finalRssMB` (`73.79 MB`) exceeded recorded `peakRssMB` (`73.78 MB`) because the final memory reading was taken after the last `samplePeak()` call.
2. **Redundant OS subprocesses in warm dispatch**: `bridge_hardware_profile` and `bridge_execution_plan` called `discoverHardwareCapabilities()` without `skipEditorDiscovery: true`, spawning PowerShell (~653–668 ms) on every warm call. Additionally, `discoverHardwareCapabilities()` previously ran two separate PowerShell CIM processes, and `report()` ran editor and hardware discovery sequentially.
3. **Backend catalog re-fetching**: `Backends` re-requested `listTools` over STDIO on every backend call instead of caching the catalog per live connection.
4. **Synthetic vs real media conflation**: Earlier synthetic JS buffer microbenchmarks reported the scheduler's preferred hardware backend ID (`nvenc`/`nvdec`) rather than `cpu`.
5. **Acceleration maturity conflation**: Detected GPU hardware needed explicit separation from runtime availability, implemented execution, and verified media output.
6. **Missing standard CLI flags & narrow CI matrix**: `--version`/`-v`, `--help`/`-h`, and `components` were absent, and `.github/workflows/ci.yml` tested only Windows Node 24.

## Issues Resolved

- **Strict `MemoryTracker`** ([src/benchmark.ts](../../src/benchmark.ts)): Records every sample including `"baseline"`, each benchmark phase, and `"final"`, mathematically enforcing `peakRssMB >= baselineRssMB`, `peakRssMB >= finalRssMB`, and `peakRssMB >= every sample`. Verified live (`baseline: 71.77 MB`, `peak: 99.05 MB`, `final: 99.05 MB`).
- **Clear CPU accounting**: Reports `processCpuPercent`, `normalizedSystemCpuPercent`, and `utilizationPercent`.
- **10-stage latency profiler** ([src/latency.ts](../../src/latency.ts)) + **security-preserving optimizations**:
  - Single consolidated Windows CIM probe (`probeHardwareSnapshot()` in [src/platform.ts](../../src/platform.ts)).
  - Static host topology cache in [src/hardware.ts](../../src/hardware.ts) (volatile metrics always refreshed live).
  - Parallel discovery in `report()` and `skipEditorDiscovery: true` on warm `bridge_hardware_profile` / `bridge_execution_plan` ([src/cli.ts](../../src/cli.ts)).
  - Per-connection `WeakMap<Client, Tool[]>` catalog cache in [src/backends.ts](../../src/backends.ts).
  - Measured warm p50 improved from `668.176 ms` to `1.531 ms` (`bridge_hardware_profile`, 436×) and `653.416 ms` to `1.595 ms` (`bridge_execution_plan`, 410×).
- **7-state acceleration audit** ([src/acceleration.ts](../../src/acceleration.ts)): Explicitly classifies all 13 backends across `CATALOGUED`, `DISCOVERABLE`, `RUNTIME_AVAILABLE`, `EXECUTION_IMPLEMENTED`, `EXECUTION_VERIFIED`, `OUTPUT_VERIFIED`, and `UNSUPPORTED`.
- **Real reproducible media fidelity suite** ([src/media.ts](../../src/media.ts)): Generates legal Y4M + WAV reference media, verifies lossless (`bitExact: true`, `SSIM: 1.0`, `0` frame loss, `0` clipping, `0 ms` A/V sync) and controlled lossy (`bitExact: false`, `PSNR: 39.884 dB`, `SSIM: 0.996901`) CPU passes, and keeps optional FFmpeg/VMAF adapters isolated.
- **Package-first architecture manifest** ([src/components.ts](../../src/components.ts)) with provenance manifest validation.
- **CLI flags & cross-platform CI**: Added `--version`/`-v`, `--help`/`-h`, `components`, and updated [.github/workflows/ci.yml](../../.github/workflows/ci.yml) to cover Windows, macOS, and Linux on Node 22 and 24.
- **Tests**: Full suite expanded to **35 / 35 passing** (zero skipped, zero failures), including `package-integrity.test.mjs`, privacy, redaction, and network guard regressions.

## Remaining Blockers

1. **Native editor certification**: Adobe Premiere Pro and DaVinci Resolve are not installed on this host.
2. **Optional FFmpeg & hardware codec verification**: `ffmpeg`/`ffprobe` (and `libvmaf`) are not installed on this host.
3. **Hosted cross-platform CI execution**: Updated CI matrix has not yet been pushed to GitHub-hosted runners.
4. **Managed installer OS scope**: Managed backend setup currently targets Windows x64 only (macOS and Linux managed installers remain unsupported).
5. **Upstream Premiere dependency audit**: Prior continuation notes documented high-severity advisories inside the upstream pinned Premiere dependency tree; keep public release gated on remediation/review.

## Additional Expenditure

**₹0** (zero paid services, APIs, cloud runners, or commercial software acquired).
