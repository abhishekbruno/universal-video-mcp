# Media Quality Report

Evaluates real, reproducible, legally generated synthetic test media without external downloads or proprietary clips ([src/media.ts](../../src/media.ts)).

## Reproducible Test Media Specification

| Stream | Format | Parameters |
|---|---|---|
| Video reference | YUV4MPEG2 (`.y4m`) | `320x180`, `24 fps`, `24 frames`, `1.000 s`, `yuv420p`, `8-bit`, `bt709` color space/transfer, 8-bar SMPTE-style color bars + moving luminance marker for frame-drop detection |
| Audio reference | RIFF PCM WAV (`.wav`) | `48,000 Hz`, stereo (2 channels), `16-bit PCM`, `1.000 s`, -12 dBFS sine tones (`1000 Hz` L, `500 Hz` R), `0` clipped samples |

## Measured Media Fidelity (Built-In CPU Backend)

Configuration-level quality guarantees (`preserveOutputQuality: true`, `allowResolutionDowngrade: false`, `allowColorFidelityDowngrade: false`, `allowAudioQualityDowngrade: false`) are explicitly separated from measured output fidelity.

| Metric | Lossless CPU Pass | Controlled Lossy Quantized CPU Pass (`step=8`) |
|---|---|---|
| Classification | `lossless` | `lossy` |
| Resolution matched | `true` (`320x180`) | `true` (`320x180`) |
| Frame rate matched | `true` (`24 fps`) | `true` (`24 fps`) |
| Duration delta | `0 ms` | `0 ms` |
| Pixel format | `yuv420p` | `yuv420p` |
| Bit depth | `8` | `8` |
| Color space / transfer | `bt709` / `bt709` | `bt709` / `bt709` |
| Audio sample rate / channels | `48000 Hz` / `2` | `48000 Hz` / `2` |
| A/V sync delta | `0 ms` | `0 ms` |
| Audio loudness (RMS) | `-15.01 dBFS` | `-15.01 dBFS` |
| Audio peak | `-12.00 dBFS` | `-12.00 dBFS` |
| Estimated loudness | `-14.32 LUFS` | `-14.32 LUFS` |
| Audio clipping samples | `0` | `0` |
| Decode integrity | `true` | `true` |
| Bit-exact equality | `true` | `false` (expected for lossy) |
| PSNR (Y / U / V / overall) | `∞` (MSE = 0) | `41.127` / `38.131` / `38.131` / `39.884 dB` |
| SSIM (Y plane) | `1.000000` | `0.996901` |
| Frame loss | `0 / 24` | `0 / 24` |
| VMAF | Unavailable (requires optional FFmpeg with `libvmaf`) | Unavailable (requires optional FFmpeg with `libvmaf`) |
| Verification result | **PASS** | **PASS** |

## Optional FFmpeg / Hardware Codec Status

- **FFmpeg / ffprobe**: Not installed on this host (`available: false`).
- **H.264 / HEVC / AV1 hardware codec output verification**: Blocked pending installation of optional FFmpeg runtime and matching physical hardware.
- **VMAF**: Unavailable without optional FFmpeg compiled with `libvmaf`.

## Fidelity Statement

Lossy codecs and quantization alter pixel values and are **never** claimed to produce bit-exact outputs identical to the reference stream. The controlled lossy pass above explicitly verifies `bitExact: false` with finite PSNR (`39.884 dB`) and `SSIM = 0.996901` while preserving geometry, frame count, timing, audio integrity, and zero clipping.
