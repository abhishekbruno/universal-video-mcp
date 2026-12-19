# Universal Video MCP

Universal Video MCP is a **hardware-agnostic, model-agnostic, editor-independent** Model Context Protocol (MCP) gateway for video production workflows across Adobe Premiere Pro, DaVinci Resolve Studio, and standalone media pipelines.

> **Experimental release status (`0.2.0-experimental.0`)**: Prepared locally for public experimental testing—**not production-stable** and **not yet published to npm**. Live native editing in Adobe Premiere Pro and DaVinci Resolve remains unverified pending external volunteer certification.

## Architecture

```mermaid
flowchart LR
  A[AI assistant or local agent runtime] -->|MCP over STDIO| G[Universal Video MCP Core]
  G --> H[Hardware Discovery & Adaptive Scheduler]
  G --> F[Optional FFmpeg Media Engine]
  G --> P[Conditional Premiere Connector]
  G --> R[Conditional Resolve Connector]
  P --> C[CEP / UXP panel]
  R --> S[Resolve Studio Scripting API]
```

The core package ships only `@modelcontextprotocol/sdk` and `ajv` (`0` vulnerabilities). It contains **no** commercial editors, FFmpeg binaries, GPU drivers, vendor SDKs, research repositories, or AI models.

## Verification Boundaries

| Area | Status | Notes |
|---|---|---|
| Core gateway, security policy, privacy mode, dynamic capability registry | **Verified (local)** | 43 automated tests passing; isolated tarball install verified |
| Standalone media processing (built-in Y4M/WAV + optional FFmpeg) | **Verified (local)** | Real CPU lossless/lossy checks; optional FFmpeg `libx264`/`libx265`/`libsvtav1`/`aac`/`pcm` with FFprobe, PSNR, SSIM, and `libvmaf` VMAF (`vp9` skipped on pinned `win64-gpl-8.1` build) |
| Optional hardware acceleration | **Verified (host subset)** | `h264_nvenc`, `hevc_nvenc`, `h264_qsv`, `nvdec` (`cuda` decode), and CPU fallback verified on host; `amf`, `vaapi`, `videotoolbox`, and `metal` remain unverified/unsupported on host |
| Editor connector contracts & timeline simulations | **`SIMULATED_ONLY`** | Automated UXP v5 (`25.6+`), CEP CSXS, Resolve Studio/Free, rollback, error injection, and recovery tests |
| Live native Adobe Premiere Pro & DaVinci Resolve editing | **Unverified** | 0 external volunteer certification reports received |
| Cross-platform hosted CI | **Configured (pending run)** | 9 free GitHub-hosted OS/arch/Node jobs + hardened Premiere audit job |

## Installation

> Note: Public npm distribution under `universal-video-mcp@experimental` is **pending publication authorization**. Until published, build and test from source:

```bash
git clone https://github.com/abhishekbruno/universal-video-mcp.git
cd universal-video-mcp
npm ci --ignore-scripts
npm test
node dist/cli.js setup
node dist/cli.js doctor
```

Intended public installation command once published:

```bash
npm install -g universal-video-mcp@experimental
universal-video-mcp setup
universal-video-mcp doctor
```

`setup` succeeds standalone without Premiere Pro, DaVinci Resolve, FFmpeg, or a dedicated GPU.

## Hardware Independence & Optional Acceleration

- Supports Intel, AMD, ARM, and Apple Silicon CPUs; NVIDIA, AMD, Intel (integrated/Arc), and Apple unified GPUs; CPU-only, multi-GPU, and virtualized environments.
- 7 immutable-quality execution profiles: `adaptive` (default), `eco`, `balanced`, `performance`, `quality`, `cpu-only`, and `custom`.
- Optional FFmpeg provisioning (no mandatory bundling):

```bash
universal-video-mcp components list
universal-video-mcp components install ffmpeg --variant lgpl   # or --variant gpl
universal-video-mcp components verify ffmpeg
universal-video-mcp components remove ffmpeg
```

See [Hardware Compatibility Matrix](docs/hardware/COMPATIBILITY_MATRIX.md) and [Acceleration Capability Matrix](docs/certification/ACCELERATION_CAPABILITY_MATRIX.md).

## Supported Editors & External Testing Program

- **Adobe Premiere Pro**: Windows & macOS (UXP `manifest_version: 5` on `25.6.0+`, or approved CEP `CSXS >= 10.0`). **Unsupported on Linux.**
- **DaVinci Resolve Studio**: Windows, macOS, and Linux (`18.0+` with local external scripting enabled; Resolve Free is unsupported for this path).

If you own a licensed copy of Premiere Pro or DaVinci Resolve Studio, you can run the portable certification harness without cloning the repository:

```bash
universal-video-mcp certify --status
universal-video-mcp certify --editor premiere --output ./cert-out --confirm
universal-video-mcp certify --editor resolve --output ./cert-out --confirm
```

Reports omit local paths and identifiers, are never transmitted automatically, and can be submitted via the [Premiere certification](.github/ISSUE_TEMPLATE/premiere-certification.md) or [Resolve certification](.github/ISSUE_TEMPLATE/resolve-certification.md) issue templates. See the [External Testing Program](docs/certification/EXTERNAL_TESTING_PROGRAM.md).

## MCP Client Configuration

Managed client registration is supported for `codex`, `antigravity`, `claude-code`, and `gemini` (with timestamped backups and rollback):

```bash
universal-video-mcp setup --client codex
universal-video-mcp setup --client antigravity
universal-video-mcp setup --client claude-code
universal-video-mcp setup --client gemini
```

Any other standards-based STDIO MCP client can launch the gateway with `node <absolute-path-to-dist/cli.js>`.

## Security, Privacy & Governance

- Privacy mode by default: editor responses are redacted to fixed status codes; zero telemetry; hardware serials, names, hostnames, and paths are omitted from diagnostics.
- Exact operator grants (`UVMC_EDIT_POLICY`) and project identity pins are required for project inspection and mutations.
- Runtime JS/Python guards deny unexpected outbound DNS, socket, and fetch calls inside private backends.
- See [SECURITY.md](SECURITY.md), [PRIVACY.md](PRIVACY.md), [COMPATIBILITY.md](COMPATIBILITY.md), [INSTALLATION.md](INSTALLATION.md), [CONTRIBUTING.md](CONTRIBUTING.md), [CHANGELOG.md](CHANGELOG.md), [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md), and [LICENSE](LICENSE) (MIT).
