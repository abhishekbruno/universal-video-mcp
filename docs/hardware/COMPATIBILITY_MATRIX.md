# Hardware Compatibility Matrix

Universal Video MCP is designed as a hardware-agnostic, vendor-neutral, cross-platform gateway. It does **not** require a dedicated GPU, a specific CPU manufacturer, a fixed VRAM capacity, or any optional acceleration SDK in the core npm package.

No single workstation test certifies universal hardware compatibility. Every row below records its exact verification status.

## Verification Status Definitions

| Classification | Meaning |
|---|---|
| `live_hardware_verified` | Measured directly on real host hardware during execution. |
| `automated_compatibility_tested` | Verified via automated unit or integration tests with deterministic assertions. |
| `simulated_resource_constraints` | Verified using injected synthetic hardware, memory, or pressure profiles. |
| `implemented_unverified` | Code path implemented, but not yet verified on matching live physical hardware. |
| `unsupported` | Not available or intentionally unsupported on that operating system or configuration. |

## Operating Systems and Independent Native Editor Availability

Gateway compatibility is independent from native video editor availability.

| Operating System | Core Gateway | Managed Installer | Adobe Premiere Pro | DaVinci Resolve |
|---|---|---|---|---|
| Windows (x64) | `live_hardware_verified` | Windows x64 (`automated_compatibility_tested`) | Supported via CEP / UXP (`implemented_unverified` live) | Supported via `fusionscript.dll` (`implemented_unverified` live; Studio required for external scripting) |
| macOS (Intel / Apple Silicon) | `automated_compatibility_tested` (adapter) | `unsupported` | Supported via CEP / UXP (`implemented_unverified` live) | Supported via `fusionscript.so` (`implemented_unverified` live; Studio required for external scripting) |
| Linux (x64 / ARM64) | `automated_compatibility_tested` (adapter) | `unsupported` | `unsupported` (Adobe Premiere Pro is not available on Linux) | Supported via `fusionscript.so` (`implemented_unverified` live; Studio required for external scripting) |

## CPU Architectures and Vendors

| CPU Vendor / Architecture | Detection Support | Core Execution | Verification Status |
|---|---|---|---|
| Intel (`x64` / `ia32`) | Runtime classification (model strings omitted from output) | Universal CPU execution | `simulated_resource_constraints` / `live_hardware_verified` where tested |
| AMD (`x64`) | Runtime classification (model strings omitted from output) | Universal CPU execution | `simulated_resource_constraints` |
| ARM (`arm64` / `arm`) | Runtime classification | Universal CPU execution | `simulated_resource_constraints` |
| Apple Silicon (`arm64` on macOS) | Runtime classification (`apple` vendor + unified GPU) | Universal CPU execution | `simulated_resource_constraints` |
| Unknown / Generic | Safe fallback classification (`unknown`) | Universal CPU execution | `automated_compatibility_tested` |

## Graphics Hardware and Runtime Environments

| Environment / Hardware | Detection Support | Scheduling Behavior | Verification Status |
|---|---|---|---|
| NVIDIA discrete GPU | PCI vendor / adapter compatibility | NVENC/NVDEC/CUDA/Vulkan/OpenCL/DirectML(Win) eligible | `simulated_resource_constraints` (`implemented_unverified` live codec) |
| AMD integrated & discrete GPU | PCI vendor / adapter compatibility | AMF(Win)/VA-API(Linux)/Metal(macOS)/Vulkan/OpenCL/DirectML(Win) eligible | `simulated_resource_constraints` (`implemented_unverified` live codec) |
| Intel integrated & discrete (Arc) GPU | PCI vendor / adapter compatibility | Quick Sync/VA-API(Linux)/DirectML(Win)/Metal(macOS)/Vulkan/OpenCL eligible | `simulated_resource_constraints` (`implemented_unverified` live codec) |
| Apple integrated / unified GPU | macOS `system_profiler` unified memory | VideoToolbox & Metal eligible | `simulated_resource_constraints` (`implemented_unverified` live codec) |
| CPU-only environment | `environment.cpuOnly: true` | Full gateway operation; proxy hints on heavy previews | `automated_compatibility_tested` |
| Multi-GPU configuration | `environment.multiGpu: true` | Least-loaded device scheduling when profile allows | `simulated_resource_constraints` |
| Virtualized environment (VM / Container) | DMI / hypervisor / container marker probe | Marks `virtual` display adapters non-accelerated; safe CPU fallback | `simulated_resource_constraints` |

## Optional Acceleration Backends

All optional acceleration technologies are **outside** the mandatory core npm dependency tree (`@modelcontextprotocol/sdk` and `ajv` only).

| Backend ID | Purpose | Platforms | Vendors | Optional Dependency | License Class | Status |
|---|---|---|---|---|---|---|
| `cpu` | Universal software fallback | Windows, macOS, Linux, unknown | Any | None (built-in) | `built-in` | `live_hardware_verified` |
| `cuda` | Optional NVIDIA GPU computation | Windows, Linux | NVIDIA | CUDA Toolkit / driver | `proprietary-optional` | `implemented_unverified` |
| `nvenc` | NVIDIA hardware video encoding | Windows, Linux | NVIDIA | Video Codec SDK / FFmpeg `nvenc` | `proprietary-optional` | `implemented_unverified` |
| `nvdec` | NVIDIA hardware video decoding | Windows, Linux | NVIDIA | Video Codec SDK / FFmpeg `nvdec` | `proprietary-optional` | `implemented_unverified` |
| `amf` | AMD media acceleration | Windows | AMD | AMD AMF runtime / FFmpeg `amf` | `mit-sdk-proprietary-driver` | `implemented_unverified` |
| `qsv` | Intel Quick Sync media acceleration | Windows, Linux | Intel | oneVPL / Media SDK / FFmpeg `qsv` | `mit-open-optional` | `implemented_unverified` |
| `vaapi` | Linux media acceleration | Linux | Any | `libva` / DRM render node / FFmpeg `vaapi` | `mit-open-optional` | `implemented_unverified` |
| `videotoolbox` | Apple media acceleration | macOS | Apple, Intel, AMD | macOS VideoToolbox framework | `os-framework-optional` | `implemented_unverified` |
| `metal` | Apple GPU computation | macOS | Apple, Intel, AMD | macOS Metal framework | `os-framework-optional` | `implemented_unverified` |
| `vulkan` | Cross-vendor GPU computation | Windows, macOS, Linux | Any | Vulkan ICD loader / runtime | `apache-2.0-optional` | `implemented_unverified` |
| `directml` | Windows ML acceleration | Windows | Any | Windows DirectML runtime | `os-framework-optional` | `implemented_unverified` |
| `opencl` | Heterogeneous computation | Windows, macOS, Linux | Any | OpenCL ICD loader / runtime | `open-standard-optional` | `implemented_unverified` |
| `onnxruntime` | Portable ML inference | Windows, macOS, Linux | Any | `onnxruntime-node` (optional peer) | `mit-open-optional` | `implemented_unverified` |

## Execution Profiles

`adaptive` is the default profile. **Every** profile enforces an immutable output quality policy (`preserveOutputQuality: true`, `allowResolutionDowngrade: false`, `allowColorFidelityDowngrade: false`, `allowAudioQualityDowngrade: false`).

| Profile | Behavior | GPU Allowed | Multi-GPU | Default Concurrency |
|---|---|---|---|---|
| `adaptive` (default) | Scales workers, memory, cache, and proxies to runtime capabilities and pressure | Yes | Yes | Dynamic (1–4) |
| `eco` | Minimizes CPU, memory, and power draw; enables proxy previews for heavy timelines | Yes | No | 1 |
| `balanced` | Balances throughput and host responsiveness | Yes | No | 2 |
| `performance` | Maximizes safe parallel throughput and cache budget | Yes | Yes | 4 |
| `quality` | Prioritizes highest-fidelity paths and output verification | Yes | No | 2 |
| `cpu-only` | Disables optional GPU acceleration entirely | No | No | 2 |
| `custom` | Explicit validated resource settings (quality downgrade overrides rejected) | Configurable | Configurable | Configurable (1–32) |

## Privacy Guarantees

- Capability profiles omit raw CPU model strings, GPU device names, serial numbers, PCI bus addresses, UUIDs, usernames, hostnames, and file paths.
- `diagnostics-preview` and `diagnostics-export` include only a deterministic `hardware` summary (omitting live memory/load/storage pressure and timestamps).
- Telemetry is strictly disabled (`telemetryEnabled: false`).
