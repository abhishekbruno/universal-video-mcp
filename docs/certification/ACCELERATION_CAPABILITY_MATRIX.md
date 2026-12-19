# Acceleration Capability Matrix

Evaluated on Windows x64 (`Node.js v24.21.0`, Intel integrated GPU + NVIDIA discrete GPU). A catalog entry, installed driver, or detected PCI device is **never** treated as a functioning or verified acceleration backend.

## Live Host Audit Results (13 Backends)

Live results reflect **both** default core operation (no optional FFmpeg installed) and verified execution **with optional managed FFmpeg (`n8.1.4-43-gfc652537fd`, GPL-3.0-or-later)** installed into an isolated temp directory (see [FFMPEG_PROVISIONING_AND_MEDIA_CERTIFICATION.md](FFMPEG_PROVISIONING_AND_MEDIA_CERTIFICATION.md)).

| Backend ID | Category | Core State (No FFmpeg) | With Optional Managed FFmpeg | Notes |
|---|---|---|---|---|
| `cpu` | `cpu` | `OUTPUT_VERIFIED` | `OUTPUT_VERIFIED` | Built-in Y4M/WAV + FFmpeg `libx264`/`libx265`/`libsvtav1`/`aac`/`pcm` verified |
| `nvenc` | `media` | `DISCOVERABLE` | **`OUTPUT_VERIFIED`** | `h264_nvenc` (VMAF 77.519) & `hevc_nvenc` (VMAF 77.004) verified live |
| `nvdec` | `media` | `DISCOVERABLE` | **`OUTPUT_VERIFIED`** | `cuda` hwaccel hardware decode verified live (`0` errors) |
| `qsv` | `media` | `DISCOVERABLE` | **`OUTPUT_VERIFIED`** | `h264_qsv` (VMAF 76.530) verified live; forced-failure CPU fallback passed |
| `amf` | `media` | `UNSUPPORTED` | `UNSUPPORTED` | No compatible AMD GPU on this host |
| `vaapi` | `media` | `UNSUPPORTED` | `UNSUPPORTED` | Linux only |
| `videotoolbox` | `media` | `UNSUPPORTED` | `UNSUPPORTED` | macOS only |
| `metal` | `compute` | `UNSUPPORTED` | `UNSUPPORTED` | macOS only |
| `cuda` | `compute` | `DISCOVERABLE` | `DISCOVERABLE` | Optional general-purpose CUDA SDK not bundled in core |
| `vulkan` | `compute` | `DISCOVERABLE` | `DISCOVERABLE` | Optional Vulkan Compute SDK not bundled in core |
| `directml` | `inference` | `DISCOVERABLE` | `DISCOVERABLE` | Optional DirectML runtime not bundled in core |
| `opencl` | `compute` | `DISCOVERABLE` | `DISCOVERABLE` | Optional OpenCL runtime not bundled in core |
| `onnxruntime` | `inference` | `DISCOVERABLE` | `DISCOVERABLE` | Optional `onnxruntime-node` peer package not installed |

Unavailable hardware configurations (`amf`, `vaapi`, `videotoolbox`, `metal`) remain `UNSUPPORTED` / unverified — single-machine testing does not certify universal hardware compatibility.
