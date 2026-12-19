# Changelog

## 0.2.0-experimental.0 (Unreleased — experimental)

### Verified locally (Windows x64, Node.js 24)

- Added hardware-agnostic runtime discovery (`src/hardware.ts`), cross-platform OS adapters (`src/platform.ts`), 7 immutable-quality execution profiles (`adaptive` default), adaptive execution scheduler (`src/scheduler.ts`), and 10-stage dispatch latency profiler (`src/latency.ts`).
- Optimized warm `bridge_hardware_profile` and `bridge_execution_plan` dispatch (436× / 410× faster via consolidated CIM probe, static topology cache, and per-connection tool catalog cache) without weakening AJV, grant, project-pin, or redaction checks.
- Fixed benchmark RSS peak tracking invariant (`peak >= baseline`, `peak >= final`, `peak >= every sample`) and separated synthetic buffer benchmarks from real media fidelity checks.
- Added dynamic capability registration (`bridge_capabilities`, conditional editor & FFmpeg tool exposure) and standalone `universal-video-mcp setup` (succeeds cleanly with no editors, no FFmpeg, and no dedicated GPU installed).
- Hardened optional upstream Premiere dependency lockfile: removed unused/abandoned `ws`, `fs-extra`, `path`, `process`, `util`, and `inherits`; `0` vulnerabilities across both core and Premiere manifests.
- Added cross-platform managed installer adapters and SHA-256 hash-locked Python requirements for Windows (`x64`/`arm64`), macOS (`x64`/`arm64`), and Linux (`x64`/`arm64`, Resolve-only).
- Added optional managed FFmpeg/FFprobe provisioning (`components list|install|verify|remove`), verified live with pinned `BtbN/FFmpeg-Builds` (`n8.1.4-43-gfc652537fd`), real `libvmaf`/PSNR/SSIM media tests (`h264`, `h265`, `av1`, `aac`, `pcm`, 720p/1080p/4K), real `h264_nvenc`/`hevc_nvenc`/`h264_qsv`/`nvdec` execution, and forced-failure CPU fallback (`vp9` skipped on `win64-gpl-8.1` build).
- Added portable external certification harness (`certify --status`, `certify --editor premiere|resolve`) and volunteer testing issue templates.
- Added strict privacy mode (status-only redaction, zero telemetry, JS/Python outbound network guards, deterministic diagnostics export).

### Simulated / Unverified

- Editor connector contracts and timeline state/rollback/error-injection tests run in `SIMULATED_ONLY` mode.
- Live native Adobe Premiere Pro and DaVinci Resolve editing certification remains **unverified** (0 external tester reports received).
- Hosted multi-OS/multi-architecture CI matrix is configured and pending GitHub Actions run.
- Package is **experimental**, not production-stable.

## 0.1.0 (Development preview)

- Unified private Premiere and Resolve MCP backends behind one STDIO gateway.
- Added managed Windows runtime setup, repair, removal, client configuration, and permission-aware editing dispatch.
- Remediated the audited Premiere runtime dependencies and verified the original upstream suite.
- Added isolated connector and client configuration preparation. Native editing and rendering certification remain open.
