# Hosted Cross-Platform CI Results

**Repository:** `https://github.com/abhishekbruno/universal-video-mcp`  
**Workflow:** `.github/workflows/ci.yml` + `.github/workflows/verify-package.mjs`  
**Cost:** **₹0** (free public-repository GitHub Actions hosted runners only)

> Hosted CI verifies cross-platform compilation, unit/security/contract/regression tests, dependency audits, npm tarball creation, isolated global installation outside the repo, CLI startup, hardware discovery, standalone setup, diagnostics, CPU-only benchmarking, and clean uninstall. It does **not** certify physical GPU acceleration or live Adobe Premiere Pro / DaVinci Resolve execution.

## Final Certified Code Run — **10 / 10 PASSED**

- **Run ID:** [`50495505638`](https://github.com/abhishekbruno/universal-video-mcp/actions/runs/50495505638)
- **Commit:** `b20a735a088c6463802b38eb334697e623aa50e2` (`ci: use YAML block scalars for diagnostic node commands`)
- **Branch:** `main`
- **Overall Conclusion:** **`success`** (10 completed, 10 succeeded, 0 failed, 0 skipped)

| Job | Runner OS / Arch | Node.js | Job ID | Status | Conclusion |
|---|---|---|---|---|---|
| `premiere-dependency-audit` | Windows x64 (`windows-latest`) | 24 | `155807267791` | completed | **success** |
| `gateway (windows-latest, 22)` | Windows x64 | 22 | `155807268020` | completed | **success** |
| `gateway (windows-latest, 24)` | Windows x64 | 24 | `155807268197` | completed | **success** |
| `gateway (windows-11-arm, 24)` | Windows ARM64 | 24 | `155807268068` | completed | **success** |
| `gateway (ubuntu-latest, 22)` | Linux x64 | 22 | `155807268147` | completed | **success** |
| `gateway (ubuntu-latest, 24)` | Linux x64 | 24 | `155807268047` | completed | **success** |
| `gateway (ubuntu-24.04-arm, 24)` | Linux ARM64 | 24 | `155807268151` | completed | **success** |
| `gateway (macos-15-intel, 24)` | macOS Intel (x64) | 24 | `155807268164` | completed | **success** |
| `gateway (macos-latest, 22)` | macOS Apple Silicon (ARM64) | 22 | `155807268125` | completed | **success** |
| `gateway (macos-latest, 24)` | macOS Apple Silicon (ARM64) | 24 | `155807268097` | completed | **success** |

## Complete Hosted CI Run History

| Run ID | Commit | Result | Details |
|---|---|---|---|
| [`50493192406`](https://github.com/abhishekbruno/universal-video-mcp/actions/runs/50493192406) | `8cab0f8d0746ffd9ea5022322c54d43ff77d2572` | `1 / 10` passed | Initial run: 7 jobs failed `Package and verify isolated global installation` (`mkdirSync` missing + PowerShell quote stripping); `macos-latest` (22, 24) failed `Run npm test`; `premiere-dependency-audit` passed. See [CI_FAILURE_ROOT_CAUSE.md](CI_FAILURE_ROOT_CAUSE.md). |
| [`50493699465`](https://github.com/abhishekbruno/universal-video-mcp/actions/runs/50493699465) | `249b744314192fd2214c28f142b4e6f6b7138168` | `8 / 10` passed | Extracted `.github/workflows/verify-package.mjs` with `mkdirSync`. All Windows, Linux, and `macos-15-intel` jobs passed; `macos-latest` (22, 24) still failed `Run npm test`. |
| [`50494091004`](https://github.com/abhishekbruno/universal-video-mcp/actions/runs/50494091004) | `36ff66b6519d0692779d2d18cf92fb228963adf8` | **`10 / 10` passed** | Added macOS `vm_stat` `probeAvailableMemoryBytes()` fix in `src/platform.ts` & `src/hardware.ts`. Both `macos-latest` jobs turned green. |
| [`50494446341`](https://github.com/abhishekbruno/universal-video-mcp/actions/runs/50494446341) | `3a40375e901e312976ec8a9bf1c0ad41e103ea07` | **`10 / 10` passed** | Initial experimental certification documentation commit. |
| [`50495457797`](https://github.com/abhishekbruno/universal-video-mcp/actions/runs/50495457797) | `855a44d30095546db85569c69ef92d4eb2e0c683` | `0` jobs (failure) | Workflow YAML parse failure due to `: ` inside unquoted `run: node -e "..."` diagnostic lines. |
| [`50495505638`](https://github.com/abhishekbruno/universal-video-mcp/actions/runs/50495505638) | `b20a735a088c6463802b38eb334697e623aa50e2` | **`10 / 10` passed** | Switched diagnostic commands to YAML block scalars (`run: \|`), added regression tests (`45 / 45`), dynamic version read, and sanitized failure artifact upload. |

## Verification Scope Notes

- All 6 target OS/architecture combinations are covered on free GitHub-hosted runners: Windows x64, Windows ARM64, Linux x64, Linux ARM64, macOS Intel, and macOS Apple Silicon.
- Node.js 22 and 24 are tested on Windows x64, Linux x64, and macOS Apple Silicon; Node.js 24 is tested on Windows ARM64, Linux ARM64, and macOS Intel.
- `premiere-dependency-audit` runs on `windows-latest` (`Windows x64`, Node.js 24). *(Corrected from an earlier report typo that listed `Ubuntu x64`.)*
- Native Adobe Premiere Pro and DaVinci Resolve execution are **not** run in hosted CI because commercial editors are absent on hosted runners.
