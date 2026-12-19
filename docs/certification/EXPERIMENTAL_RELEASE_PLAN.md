# Experimental Public Release Plan

## Recommended Version

- Current package version: `0.1.0`
- **Recommended initial public experimental version**: **`0.2.0-experimental.0`**
- Recommended npm dist-tag (when authorized): `npm publish --tag experimental`

This prerelease semver clearly signals expanded Phase 12 + standalone + FFmpeg + certification capabilities over `0.1.0` while explicitly marking the release as **experimental, not production-stable**.

> **Publication status**: **Dry-run only. No `npm publish` and no `git push` performed.**

## Honest Verification Boundaries

| Category | Status | Scope |
|---|---|---|
| **Core MCP gateway, security engine, privacy guard, scheduler, hardware discovery, dynamic capability registry** | **VERIFIED (live local)** | Passing automated unit/integration/security tests and isolated global tarball install outside the repo |
| **Standalone media processing (built-in Y4M/WAV + optional managed FFmpeg)** | **VERIFIED (live local)** | Real CPU lossless & lossy Y4M/WAV fidelity; optional BtbN FFmpeg `libx264`/`libx265`/`libsvtav1`/`aac`/`pcm` with FFprobe, PSNR, SSIM, `libvmaf` VMAF, cancellation, and recovery (`vp9` skipped honestly on win64-gpl-8.1 build) |
| **Optional hardware acceleration** | **VERIFIED (host subset only)** | `h264_nvenc`, `hevc_nvenc`, `h264_qsv`, `nvdec` (`cuda` decode), and forced-failure CPU fallback verified on this host; `amf`/`vaapi`/`videotoolbox`/`metal` unverified/unsupported on host |
| **Editor connector contracts & timeline simulations** | **`SIMULATED_ONLY`** | Automated contract tests covering UXP v5 (`25.6+`), CEP CSXS, Resolve Studio/Free, timeline state, transactions/rollback, error injection, and connection recovery |
| **Live native Adobe Premiere Pro & DaVinci Resolve editing** | **UNVERIFIED (pending external testers)** | 0 external volunteer reports received; portable `universal-video-mcp certify` harness ready for licensed owners |
| **Hosted cross-platform CI (Windows/Linux/macOS × x64/ARM64 × Node 22/24)** | **PENDING** | Workflow configured across 9 free public runners; awaiting explicit authorization to push |

## Security & Licensing Summary

- Core runtime dependencies: `@modelcontextprotocol/sdk` (`1.32.3`), `ajv` (`8.20.0`) — **`0` audit vulnerabilities**.
- Optional hardened Premiere backend dependencies: `@modelcontextprotocol/server` (`2.6.0`), `zod` (`4.6.7`) — **`0` audit vulnerabilities** (`MIT` / `Apache-2.0` only).
- Gateway license: `MIT`. No commercial editors, FFmpeg binaries, research repos, or AI models bundled.
- Public npm registry check: `universal-video-mcp` returned `E404 Not Found` (available, unpublished).
- Additional expenditure: **₹0**.

## Publication Dry-Run Checklist (When Authorized)

1. Bump `package.json` version to `0.2.0-experimental.0` (and regenerate `npm-shrinkwrap.json`).
2. Run `npm test` and confirm 100% pass (including `package-integrity.test.mjs`).
3. Run `npm audit --omit=dev` (confirm `0` vulnerabilities).
4. Commit and push to run all 9 hosted CI jobs in `.github/workflows/ci.yml`.
5. Run `npm publish --dry-run --tag experimental` and inspect tarball contents.
6. With explicit owner authorization, execute `npm publish --tag experimental`.
