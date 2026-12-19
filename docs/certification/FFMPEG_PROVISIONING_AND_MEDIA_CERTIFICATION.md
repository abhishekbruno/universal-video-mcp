# FFmpeg Provisioning, Real Media, and Hardware Acceleration Certification

Verified live on Windows x64 (`Node.js v24.21.0`, Intel integrated GPU + NVIDIA discrete GPU) inside an isolated temporary `UVMC_BACKEND_HOME` (removed cleanly after verification). Zero FFmpeg binaries are bundled in the npm package or repository.

## Optional Managed FFmpeg Provisioning

- **Pinned release source**: Official `BtbN/FFmpeg-Builds` (`autobuild-2026-12-18-12-47`, `ffmpeg n8.1.4-43-gfc652537fd`)
- **Manifest**: [runtime/ffmpeg-manifest.json](../../runtime/ffmpeg-manifest.json) covering Windows (`x64`/`arm64`) and Linux (`x64`/`arm64`) in both **LGPL** (`LGPL-2.1-or-later`) and **GPL** (`GPL-3.0-or-later`) variants with exact official SHA-256 checksums.
- **macOS guidance**: Detects authorized existing installations (e.g., Homebrew or `UVMC_FFMPEG_PATH`/`UVMC_FFPROBE_PATH`) or accepts verified offline archives (`--archive <file> --sha256 <hex>`).
- **CLI interface**:
  - `universal-video-mcp components list`
  - `universal-video-mcp components install ffmpeg [--variant lgpl|gpl] [--archive <file>] [--sha256 <hex>] [--force]`
  - `universal-video-mcp components verify ffmpeg`
  - `universal-video-mcp components remove ffmpeg`
- **Live provisioning defect discovered & fixed**: Windows Defender briefly locks newly extracted `.exe` files immediately after running `-version`, causing `rename(staging, target)` to throw `EPERM`. Added `renameWithRetry()` in [src/ffmpeg-manager.ts](../../src/ffmpeg-manager.ts) (8 retries, 350 ms backoff on `EPERM`/`EBUSY`/`EACCES`).
- **Live install / verify / remove result**:
  - Installed `win32-x64-gpl` (`archiveSha256: f7127b252fbcc3459b98633a28f674afd6ba5501ce30e16e3cedb47890dabc30`)
  - Verified `checksumVerified: true`, `233` encoders, `hwaccels: [cuda, vaapi, dxva2, qsv, d3d11va, opencl, vulkan, d3d12va, amf]`, filters `psnr: true`, `ssim: true`, `libvmaf: true`, `volumedetect: true`
  - Removed cleanly (`{"removed": true}`)

## Real Media-Processing Matrix Results (`src/media-suite.ts`)

| Workload | Container / Codecs | Res / FPS / Dur | Encode (fps) | Decode (fps) | Frame Loss | A/V Sync Δ | PSNR (dB) | SSIM | VMAF | Audio Mean / Max (dB) | Status |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `720p30_h264_aac_mp4` | MP4 / `libx264` + `aac` | `1280x720` / 30 / 2s | 170.65 | 469.40 | 0 | 0 ms | 29.976 | 0.979996 | 76.191 | -33.1 / -29.3 | **PASS** |
| `1080p30_h264_aac_mov` | MOV / `libx264` + `aac` | `1920x1080` / 30 / 2s | 143.30 | 437.41 | 0 | 0 ms | 30.360 | 0.983004 | 76.066 | -33.1 / -29.3 | **PASS** |
| `1080p30_h265_aac_mp4` | MP4 / `libx265` + `aac` | `1920x1080` / 30 / 1s | 83.67 | 248.34 | 0 | 0 ms | 30.533 | 0.976524 | 73.093 | -33.1 / -29.3 | **PASS** |
| `720p30_vp9_pcm_mkv` | MKV / `vp9` + `pcm` | `1280x720` / 30 / 1s | — | — | — | — | — | — | — | — | **SKIPPED** (`libvpx-vp9` absent in BtbN win64-gpl 8.1 build) |
| `720p30_av1_pcm_mkv` | MKV / `libsvtav1` + `pcm_s16le` | `1280x720` / 30 / 1s | 121.04 | 331.76 | 0 | — | 43.159 | 0.991578 | 96.140 | -33.1 / -30.1 | **PASS** |
| `4k24_h264_aac_mp4` | MP4 / `libx264` + `aac` | `3840x2160` / 24 / 1s | 55.59 (15.874 MB/s) | 134.91 | 0 | 0 ms | 32.973 | 0.988503 | 80.290 | -33.1 / -29.3 | **PASS** |
| `audio_pcm_wav` | WAV / `pcm_s16le` | audio-only / 2s | 49.526 ms | 67.159 ms | — | 0 ms | — | — | — | -33.1 / -30.1 | **PASS** |

- **Cancellation test**: Real mid-flight `SIGTERM` killed a 30s 1080p encode cleanly (`cancelledCleanly: true`, `elapsedMs: 231.866`, `tempCleaned: true`).
- **Resource recovery**: `peakRssMB: 392.87`, `finalRssMB: 64.04`, `cpuUserMs: 172`, `cpuSystemMs: 172`, `wallMs: 17,092.995`, `tempDirRemoved: true`.
- **VP9 note**: Because `libvpx-vp9` is not compiled into the pinned BtbN `win64-gpl-8.1` build, VP9 is reported as `SKIPPED` rather than claimed as verified.

## Live Hardware Acceleration Verification (This Host)

| Backend | Mode / Encoder | Elapsed (ms) | Decode Integrity | PSNR (dB) | SSIM | VMAF | Frame Loss | Status |
|---|---|---|---|---|---|---|---|---|
| `nvenc` | `h264_nvenc` | 420.700 | `true` | 30.248 | 0.981021 | 77.519 | 0 | **`OUTPUT_VERIFIED`** |
| `nvenc` | `hevc_nvenc` | 324.088 | `true` | 30.251 | 0.980747 | 77.004 | 0 | **`OUTPUT_VERIFIED`** |
| `qsv` | `h264_qsv` | 699.647 | `true` | 30.227 | 0.979731 | 76.530 | 0 | **`OUTPUT_VERIFIED`** |
| `nvdec` | `cuda_hwaccel_decode` | 226.166 | `true` | — | — | — | — | **`OUTPUT_VERIFIED`** |
| `amf` | `h264_amf` | — | — | — | — | — | — | **`UNSUPPORTED`** (no AMD GPU on host) |
| `vaapi` | `h264_vaapi` | — | — | — | — | — | — | **`UNSUPPORTED`** (Linux only) |
| `videotoolbox` | `h264_videotoolbox` | — | — | — | — | — | — | **`UNSUPPORTED`** (macOS only) |

- **Safe CPU fallback test**: **PASS** (`backendUsed: "cpu"`, `fallbackOccurred: true`, simulated `qsv` failure degraded cleanly to software `libx264`).
- Hardware acceleration remains **100% optional** and is not required for package installation or core gateway operation.
