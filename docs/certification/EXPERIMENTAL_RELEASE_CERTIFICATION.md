# Experimental Release Certification

**Package:** `universal-video-mcp`  
**Version:** `0.2.0-experimental.0`  
**Distribution Tag:** `experimental` (never `latest`)  
**Repository:** `https://github.com/abhishekbruno/universal-video-mcp`  
**Branch:** `main`  
**Certified Code Commit:** `36ff66b6519d0692779d2d18cf92fb228963adf8`  
**Release Classification:** Experimental prerelease — **NOT** production-stable  
**Publication Status:** **NOT published** (awaiting explicit user authorization for `npm publish --tag experimental`)  
**Additional Expenditure:** **₹0**

## Summary Verdict

The `universal-video-mcp@0.2.0-experimental.0` package satisfies all experimental release gates for core MCP gateway operation, security, privacy, standalone media processing, optional FFmpeg provisioning, dynamic capability registration, portable external certification harness, and cross-platform hosted GitHub Actions CI (**10 / 10 jobs green** on commit `36ff66b`).

Live native video editor execution for **Adobe Premiere Pro** and **DaVinci Resolve Studio** remains **unverified** because neither commercial application is installed on the developer's workstation and **0** external volunteer certification reports have been received to date. This limitation is accepted for the experimental release and explicitly disclosed to users.

## Verification Matrix

| Area | Status | Evidence |
|---|---|---|
| Core gateway build & automated test suite | **PASS (43 / 43)** | `npm.cmd test` (`0` failed, `0` skipped) including security, hardware, connector contract, and tarball integrity suites |
| Hosted cross-platform GitHub Actions CI | **PASS (10 / 10)** | Run [`50494091004`](https://github.com/abhishekbruno/universal-video-mcp/actions/runs/50494091004) on commit `36ff66b` ([HOSTED_CI_RESULTS.md](HOSTED_CI_RESULTS.md)) |
| Core npm security audit (`--omit=dev`) | **PASS (0 vulns)** | `npm.cmd audit --omit=dev` ([FINAL_PACKAGE_AUDIT.md](FINAL_PACKAGE_AUDIT.md)) |
| Hardened optional Premiere backend audit | **PASS (0 vulns)** | CI job `premiere-dependency-audit` & [PREMIERE_DEPENDENCY_AUDIT.md](PREMIERE_DEPENDENCY_AUDIT.md) (`prod: 5`, `total: 7`) |
| Isolated global tarball install & CLI lifecycle | **PASS** | Verified on Windows x64 locally and across all 9 CI platform/Node jobs via `.github/workflows/verify-package.mjs` |
| Standalone setup without editors, FFmpeg, or GPU | **PASS** | `setup` → `READY_STANDALONE` (`mode: standalone`), `doctor`, `hardware`, `components list`, `benchmark --profile cpu-only`, `certify --status` |
| Registry name availability | **AVAILABLE (`E404`)** | `npm view universal-video-mcp version` returned `404 Not Found` |
| Benchmark RSS peak invariant | **PASS** | `peakRssMB >= baselineRssMB`, `peakRssMB >= finalRssMB`, and `>=` every sample ([PHASE_12_REMEDIATION.md](PHASE_12_REMEDIATION.md)) |
| Warm dispatch latency | **PASS** | `bridge_hardware_profile` p50 `1.531 ms` (436× faster); `bridge_execution_plan` p50 `1.595 ms` (410× faster) ([DISPATCH_LATENCY_REPORT.md](DISPATCH_LATENCY_REPORT.md)) |
| Optional managed FFmpeg & real media matrix | **PASS (live host)** | `win32-x64-gpl` `n8.1.4-43-gfc652537fd`: H.264/H.265/AV1/AAC/PCM verified; VP9 skipped (`libvpx-vp9` absent) ([FFMPEG_PROVISIONING_AND_MEDIA_CERTIFICATION.md](FFMPEG_PROVISIONING_AND_MEDIA_CERTIFICATION.md)) |
| Optional hardware acceleration | **PARTIAL (host-scoped)** | `nvenc` (H.264/HEVC), `nvdec`/`cuda`, `qsv` (H.264) `OUTPUT_VERIFIED` on host + CPU fallback; `amf`/`vaapi`/`videotoolbox`/`metal` `UNSUPPORTED` on host ([ACCELERATION_CAPABILITY_MATRIX.md](ACCELERATION_CAPABILITY_MATRIX.md)) |
| Simulated connector contract tests | **PASS (`SIMULATED_ONLY`)** | Official API schema validators & simulated lifecycle tests; **not** live native editor verification |
| Live Adobe Premiere Pro certification | **UNVERIFIED** | Not installed on host; `0` external reports ([EXTERNAL_TESTING_STATUS.md](EXTERNAL_TESTING_STATUS.md)) |
| Live DaVinci Resolve Studio certification | **UNVERIFIED** | Not installed on host; `0` external reports ([EXTERNAL_TESTING_STATUS.md](EXTERNAL_TESTING_STATUS.md)) |

## Key Experimental Disclosures

1. **Simulated tests are not live editing evidence.** Passing contract tests verify gateway validation, dynamic capability registration, transport isolation, and rollback semantics—not real Adobe Premiere Pro or DaVinci Resolve rendering.
2. **Hardware acceleration is optional and host-dependent.** Single-workstation verification does not certify universal GPU compatibility.
3. **Optional FFmpeg binaries are never bundled.** Users can run the core gateway without FFmpeg or opt into checksum-pinned provisioning via `universal-video-mcp components install ffmpeg`.
4. **Do not advertise `npm install -g universal-video-mcp@experimental` as live until after authorized publication completes.**

## Related Reports

- [HOSTED_CI_RESULTS.md](HOSTED_CI_RESULTS.md)
- [FINAL_PACKAGE_AUDIT.md](FINAL_PACKAGE_AUDIT.md)
- [EXTERNAL_TESTING_STATUS.md](EXTERNAL_TESTING_STATUS.md)
- [PUBLICATION_READINESS.md](PUBLICATION_READINESS.md)
- [PREMIERE_DEPENDENCY_AUDIT.md](PREMIERE_DEPENDENCY_AUDIT.md)
- [FFMPEG_PROVISIONING_AND_MEDIA_CERTIFICATION.md](FFMPEG_PROVISIONING_AND_MEDIA_CERTIFICATION.md)
- [DISPATCH_LATENCY_REPORT.md](DISPATCH_LATENCY_REPORT.md)
- [ACCELERATION_CAPABILITY_MATRIX.md](ACCELERATION_CAPABILITY_MATRIX.md)
