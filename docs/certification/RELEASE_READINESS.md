# Release Readiness Decision

## Decision: **READY FOR EXPERIMENTAL PRERELEASE (Pending Authorized Push & Publish)**

Core, security, standalone media, optional FFmpeg provisioning, dynamic capability registration, portable external certification harness, and simulated connector contract suites are verified. Native Adobe Premiere Pro and DaVinci Resolve live execution remains pending volunteer testing and is transparently disclosed via the `certify` harness and [EXPERIMENTAL_RELEASE_PLAN.md](EXPERIMENTAL_RELEASE_PLAN.md) (recommended version: **`0.2.0-experimental.0`** under `--tag experimental`).

Do **not** classify this package as production-stable until live native editor certification and hosted cross-platform CI runs pass.

## Updated Gate Checklist

| Gate | Status | Evidence |
|---|---|---|
| Core runtime dependencies (`@modelcontextprotocol/sdk`, `ajv` only; `0` vulns) | **PASS** | `package.json`, `npm audit --omit=dev` |
| Upstream Premiere dependency advisories & unused deps pruned (`0` vulns) | **PASS** | [PREMIERE_DEPENDENCY_AUDIT.md](PREMIERE_DEPENDENCY_AUDIT.md) (`prod: 5`, `284` tools verified) |
| Benchmark RSS peak & CPU accounting fixed | **PASS** | [PHASE_12_REMEDIATION.md](PHASE_12_REMEDIATION.md) |
| Warm dispatch latency optimized without weakening security | **PASS** | [DISPATCH_LATENCY_REPORT.md](DISPATCH_LATENCY_REPORT.md) (`1.531 ms` / `1.595 ms` p50) |
| Cross-platform managed installer (`win32`/`darwin`/`linux` × `x64`/`arm64`) | **PASS (local/unit)** | `resolve-windows-x64.txt`, `resolve-windows-arm64.txt`, `resolve-posix.txt`; hosted runs pending |
| Optional managed FFmpeg provisioning (`list`/`install`/`verify`/`remove`) | **PASS (live)** | [FFMPEG_PROVISIONING_AND_MEDIA_CERTIFICATION.md](FFMPEG_PROVISIONING_AND_MEDIA_CERTIFICATION.md) |
| Real media-processing matrix (H.264/H.265/AV1/AAC/PCM, 720p/1080p/4K, VMAF/PSNR/SSIM, cancel/recovery) | **PASS (live)** | [FFMPEG_PROVISIONING_AND_MEDIA_CERTIFICATION.md](FFMPEG_PROVISIONING_AND_MEDIA_CERTIFICATION.md) (`vp9` skipped honestly) |
| Real optional GPU acceleration (NVENC H.264/HEVC, NVDEC/CUDA, QSV H.264 + CPU fallback) | **PASS (live on host)** | [ACCELERATION_CAPABILITY_MATRIX.md](ACCELERATION_CAPABILITY_MATRIX.md) (`amf`/`vaapi`/`videotoolbox` unsupported on host) |
| Security, privacy, redaction, network-guard, & tarball integrity regressions | **PASS** | **39 / 39** tests passing |
| Clean isolated global npm install & public registry availability | **PASS** | [CLEAN_NPM_INSTALLATION_REPORT.md](CLEAN_NPM_INSTALLATION_REPORT.md) (`E404` available, unpublished) |
| Hosted CI run (`windows-latest`/`windows-11-arm`/`ubuntu-latest`/`ubuntu-24.04-arm`/`macos-latest`/`macos-15-intel`) | **PENDING** | Awaiting authorization to push ([CROSS_PLATFORM_CI_REPORT.md](CROSS_PLATFORM_CI_REPORT.md)) |
| Live Adobe Premiere Pro & DaVinci Resolve 9-step certification | **BLOCKED** | Neither editor installed on host ([NATIVE_EDITOR_CERTIFICATION.md](NATIVE_EDITOR_CERTIFICATION.md)) |

## Expenditure & Publication Controls

- **Additional expenditure**: **₹0**.
- **Git push performed**: **No** (awaiting explicit authorization to run hosted CI).
- **npm publish performed**: **No**.
- **Bundled binaries / editors / models / research repos**: **None**.
