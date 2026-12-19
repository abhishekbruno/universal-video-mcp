# Final Package Audit

**Package Name:** `universal-video-mcp`  
**Version:** `0.2.0-experimental.0`  
**Intended npm Dist-Tag:** `experimental`  
**License:** `MIT`  
**Node Engines:** `^22.0.0 || ^24.0.0`  
**Registry Availability (`npm view universal-video-mcp version`):** `E404 Not Found` (available, unpublished)

## Tarball Metrics (Audited Code Artifact — Commit `36ff66b`)

| Metric | Value |
|---|---|
| Filename | `universal-video-mcp-0.2.0-experimental.0.tgz` |
| Compressed Size | `130,869` bytes (`130.9 kB`) |
| Unpacked Size | `530,859` bytes (`530.9 kB`) |
| Entry Count | `65` files |
| Bundled Dependencies | `[]` (none) |
| Bundled Commercial Editors / Binaries / Models | None |
| `shasum` (SHA-1) | `d72595ddc4a0a1f98dc13edc2ce2d59a0a66d8cd` |
| `integrity` (SHA-512) | `sha512-hEg+irF7s2UKBFbT5aTCRMi63NtJ2r+p2RQ+YIBf4Q86a6AWWtuhoqXn+ye66nmV4EeEg+qFwSV9puvUT67cGw==` |
| Tarball SHA-256 | `98fa5610eec63a2d3f7532f2ea96454e00317f1233fb724506bbdf076f51d8ba` |

> Note: Because `docs/` is included in `package.json`'s `"files"` list, adding these final certification markdown reports updates the final published-candidate tarball entry count, size, and checksum. The final post-docs tarball metrics are computed outside this document prior to authorized publication.

## Security Audit Results

| Scope | Command / Source | Result |
|---|---|---|
| Core runtime dependencies | `npm.cmd audit --omit=dev` | **`found 0 vulnerabilities`** |
| Hardened optional Premiere backend | CI job `premiere-dependency-audit` + [PREMIERE_DEPENDENCY_AUDIT.md](PREMIERE_DEPENDENCY_AUDIT.md) | **`0 vulnerabilities`** (`prod: 5`, `total: 7`, unused `ws`/`fs-extra`/`path` removed) |
| Tarball integrity & secret scan | `tests/security/package-integrity.test.mjs` | **PASS** — strict file allowlist; zero `.env`, `.git`, `.audit`, `.map`, keys, tokens, or local user paths |
| Network guard | `tests/security/network-policy.test.mjs` | **PASS** — outbound JS DNS/HTTP/sockets blocked before connecting |
| Client config & backup hygiene | `tests/security/` suite | **PASS** — owner-only POSIX backup mode, no temp files, strict redaction |

## Software Bill of Materials (SBOM)

### Core npm Package (`package-lock.json` / `npm-shrinkwrap.json`)

- **Direct runtime dependencies (2):**
  - `@modelcontextprotocol/sdk@1.32.3`
  - `ajv@8.20.0`
- **Dev-only dependencies (not shipped in runtime install):**
  - `@types/node@24.19.5`
  - `typescript@5.9.3`
- **Lockfile package counts:** `98` total (`95` prod, `3` dev)
- **Production license distribution (zero copyleft/GPL/AGPL):**
  - `MIT`: `85`
  - `ISC`: `7`
  - `BSD-3-Clause`: `2`
  - `BSD-2-Clause`: `1`

### Optional Managed Components (Not Bundled in Tarball)

| Component | Source / Pin | Counts & Licenses |
|---|---|---|
| Premiere Pro backend | `runtime/premiere-package.json` + `runtime/premiere-package-lock.json` (`Adobe_Premiere_Pro_MCP` `66931f5eb0481dcb36633adaa244e8b9114874d0`, MIT) | `prod: 5`, `dev: 3`, `total: 7`; `MIT`/`Apache-2.0` only; `0` vulns |
| DaVinci Resolve Python lock | `runtime/resolve-windows-x64.txt` (31 pkgs), `runtime/resolve-windows-arm64.txt` (31 pkgs), `runtime/resolve-posix.txt` (30 pkgs) | Installed only when operator sets up Resolve |
| FFmpeg media engine | `runtime/ffmpeg-manifest.json` (`BtbN/FFmpeg-Builds` `autobuild-2026-12-18-12-47`, `n8.1.4-43-gfc652537fd`) | Optional; user chooses `lgpl` (`LGPL-2.1-or-later`) or `gpl` (`GPL-3.0-or-later`); official SHA-256 verified |

## Release Notes — `0.2.0-experimental.0`

**Highlights:**
- First public experimental prerelease candidate of **Universal Video MCP**, a hardware-agnostic, model-agnostic, modular MCP gateway.
- Cross-platform support verified on hosted CI across Windows x64/ARM64, Linux x64/ARM64, and macOS Intel/Apple Silicon (Node.js 22 & 24) — **10 / 10 jobs passing**.
- Standalone installation succeeds with no Adobe Premiere Pro, DaVinci Resolve, FFmpeg, or dedicated GPU installed.
- Runtime hardware discovery (with macOS `vm_stat` reclaimable-memory accuracy fix), adaptive scheduler, execution profiles, 7-state acceleration audit, and benchmark instrumentation with strict RSS peak invariants.
- Optional checksum-pinned FFmpeg provisioning (`components list|install|verify|remove`) and verified real media encoding/decoding & hardware acceleration test suite.
- Hardened optional Premiere backend lockfile (`0` advisories, unused deps pruned).
- Portable external native editor certification harness (`certify --status`, `certify --editor premiere|resolve`) producing sanitized local JSON/Markdown reports.

**Known Limitations:**
- Native Adobe Premiere Pro and DaVinci Resolve Studio live editing have **not** been certified on real installations yet (`0` external volunteer reports received).
- Adobe Premiere Pro is unsupported on Linux; DaVinci Resolve Free is unsupported for external scripting.
- Optional FFmpeg BtbN `win64-gpl-8.1` build omits `libvpx-vp9`.
- Experimental prerelease (`--tag experimental`); **not** production-stable.

## Intended Post-Authorization Installation Flow

*(Do not advertise as live until after `npm publish --tag experimental` is authorized and completes.)*

```bash
npm install -g universal-video-mcp@experimental
universal-video-mcp setup
universal-video-mcp doctor
```
