# Cross-Platform CI Report

## Configured Automated CI Matrix

Updated [.github/workflows/ci.yml](../../.github/workflows/ci.yml) to run on `workflow_dispatch`, `push`, and `pull_request` across:

| OS Runner | Architecture | Node.js Versions | Checks Executed |
|---|---|---|---|
| `windows-latest` | x64 | 22, 24 | `npm ci --ignore-scripts`, `npm test`, `npm audit --omit=dev`, `npm pack`, isolated global install outside repo, `--version`, `--help`, `doctor`, `hardware`, `benchmark --profile cpu-only`, `components list`, graceful `setup` failure without archives, `npm uninstall -g` |
| `windows-11-arm` | ARM64 | 24 | Same complete matrix |
| `ubuntu-latest` | x64 | 22, 24 | Same complete matrix |
| `ubuntu-24.04-arm` | ARM64 | 24 | Same complete matrix |
| `macos-latest` | Apple Silicon ARM64 | 22, 24 | Same complete matrix |
| `macos-15-intel` | Intel x64 | 24 | Same complete matrix |

All 9 jobs run on free standard GitHub-hosted runners for public repositories (₹0 CI expenditure). A separate `premiere-dependency-audit` job verifies `0` vulnerabilities on the hardened `runtime/premiere-package*.json` lockfile.

## Current Verification Evidence

| Target | Status | Evidence Type |
|---|---|---|
| Windows x64 / Node 24 | **PASS** (39/39 tests, `0` core + `0` Premiere audit vulnerabilities, isolated install + live FFmpeg/NVENC/NVDEC/QSV executed) | Local physical host verification |
| Windows x64 / Node 22 & ARM64 / Node 24 | Pending hosted CI run | Configured in CI matrix (not pushed) |
| Linux (`ubuntu-latest`, `ubuntu-24.04-arm`) / Node 22, 24 | Pending hosted CI run | Adapter + `resolve-posix.txt` unit-tested locally; hosted CI not yet executed |
| macOS (`macos-latest`, `macos-15-intel`) / Node 22, 24 | Pending hosted CI run | Adapter + `resolve-posix.txt` unit-tested locally; hosted CI not yet executed |
| Managed backend installer (Windows x64/ARM64, macOS x64/ARM64, Linux x64/ARM64) | Implemented & unit-tested | Live verified on Windows x64; Linux installs Resolve-only (Premiere skipped honestly) |

## Important Distinctions

- **No push was performed**: Because publication and remote sync require explicit authorization, the updated CI workflow has not yet executed on GitHub-hosted runners.
- **Hosted CI vs physical hardware**: Hosted CI runners validate package installation, CLI startup, CPU-only gateway execution, path handling, diagnostics, and removal; they do **not** certify physical GPU acceleration codecs or native video editor integrations.
- **Native editor availability**: Adobe Premiere Pro is unsupported on Linux; DaVinci Resolve external scripting requires compatible Resolve Studio installation on Windows, macOS, or Linux.
