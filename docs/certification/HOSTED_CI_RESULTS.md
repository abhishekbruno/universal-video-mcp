# Hosted Cross-Platform CI Results

**Repository:** `https://github.com/abhishekbruno/universal-video-mcp`  
**Workflow:** `.github/workflows/ci.yml` + `.github/workflows/verify-package.mjs`  
**Cost:** **₹0** (free public-repository GitHub Actions hosted runners only)

> Hosted CI verifies cross-platform compilation, unit/security/contract tests, dependency audits, npm tarball creation, isolated global installation outside the repo, CLI startup, hardware discovery, standalone setup, diagnostics, CPU-only benchmarking, and clean uninstall. It does **not** certify physical GPU acceleration or live Adobe Premiere Pro / DaVinci Resolve execution.

## Final Certified Run — **10 / 10 PASSED**

- **Run ID:** [`50494091004`](https://github.com/abhishekbruno/universal-video-mcp/actions/runs/50494091004)
- **Commit:** `36ff66b6519d0692779d2d18cf92fb228963adf8` (`fix(macos): compute available memory via vm_stat to avoid false critical pressure`)
- **Branch:** `main`
- **Overall Conclusion:** **`success`** (10 completed, 10 succeeded, 0 failed, 0 skipped)

| Job | Runner OS / Arch | Node.js | Job ID | Status | Conclusion |
|---|---|---|---|---|---|
| `premiere-dependency-audit` | Ubuntu x64 | Audit | `155802931444` | completed | **success** |
| `gateway (windows-latest, 22)` | Windows x64 | 22 | `155802931727` | completed | **success** |
| `gateway (windows-latest, 24)` | Windows x64 | 24 | `155802931792` | completed | **success** |
| `gateway (windows-11-arm, 24)` | Windows ARM64 | 24 | `155802931719` | completed | **success** |
| `gateway (ubuntu-latest, 22)` | Linux x64 | 22 | `155802931807` | completed | **success** |
| `gateway (ubuntu-latest, 24)` | Linux x64 | 24 | `155802931753` | completed | **success** |
| `gateway (ubuntu-24.04-arm, 24)` | Linux ARM64 | 24 | `155802931699` | completed | **success** |
| `gateway (macos-15-intel, 24)` | macOS Intel (x64) | 24 | `155802931720` | completed | **success** |
| `gateway (macos-latest, 22)` | macOS Apple Silicon (ARM64) | 22 | `155802931770` | completed | **success** |
| `gateway (macos-latest, 24)` | macOS Apple Silicon (ARM64) | 24 | `155802931828` | completed | **success** |

## Iteration History & Targeted Fixes

| Run ID | Commit | Result | Root Cause & Targeted Fix |
|---|---|---|---|
| [`50493192406`](https://github.com/abhishekbruno/universal-video-mcp/actions/runs/50493192406) | `8cab0f8d0746ffd9ea5022322c54d43ff77d2572` | 1 / 10 passed (`premiere-dependency-audit` only) | 7 matrix jobs failed `Package and verify isolated global installation` due to missing `mkdirSync` for temp subdirs and PowerShell quote-stripping on inline `node -e`. `macos-latest` (22 & 24) also failed `Run npm test`. **Fix (`249b744`):** Extracted portable cross-platform `.github/workflows/verify-package.mjs` with explicit `mkdirSync`. |
| [`50493699465`](https://github.com/abhishekbruno/universal-video-mcp/actions/runs/50493699465) | `249b744314192fd2214c28f142b4e6f6b7138168` | 8 / 10 passed | All Windows, Linux, and `macos-15-intel` jobs passed (including isolated global install). `macos-latest` (22 & 24) failed `Run npm test`. Root cause hypothesis: macOS `os.freemem()` excludes reclaimable inactive, speculative, and purgeable pages, triggering false `memoryPressure === "critical"`. **Fix (`36ff66b`):** Added `probeAvailableMemoryBytes()` using `vm_stat` in `src/platform.ts` and wired it into `src/hardware.ts` (clamped to `totalBytes`, with `os.freemem()` fallback). |
| [`50494091004`](https://github.com/abhishekbruno/universal-video-mcp/actions/runs/50494091004) | `36ff66b6519d0692779d2d18cf92fb228963adf8` | **10 / 10 passed** | Both `macos-latest` (Node 22 and 24) jobs passed without disabling or weakening any tests. |

## Verification Scope Notes

- All 6 target OS/architecture combinations are covered on free GitHub-hosted runners: Windows x64, Windows ARM64, Linux x64, Linux ARM64, macOS Intel, and macOS Apple Silicon.
- Node.js 22 and 24 are tested on Windows x64, Linux x64, and macOS Apple Silicon; Node.js 24 is tested on Windows ARM64, Linux ARM64, and macOS Intel.
- Native Adobe Premiere Pro and DaVinci Resolve execution are **not** run in hosted CI because commercial editors are absent on hosted runners.
