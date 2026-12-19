# npm Publication Dry-Run Report

**Package:** `universal-video-mcp`  
**Version:** `0.2.0-experimental.0`  
**Intended Dist-Tag:** `experimental` (never `latest`)  
**Actual Publication Performed:** **NO**

## Dry-Run Command & Result

```powershell
npm.cmd publish --dry-run --tag experimental
```

- **Exit code:** `0` (`PUBLISH_DRY_RUN_EXIT=0`)
- **Result:** **PASS** — lifecycle `prepack` (`npm run build` / `tsc`) succeeded, tarball built cleanly, and npm reported `+ universal-video-mcp@0.2.0-experimental.0` under tag `experimental`.
- **Expected warning (not a package defect):**

```text
npm warn publish This command requires you to be logged in to https://registry.npmjs.org/ (dry-run)
npm notice Publishing to https://registry.npmjs.org/ with tag experimental and default access (dry-run)
+ universal-video-mcp@0.2.0-experimental.0
```

## Authentication vs Package Defect Distinction

| Check | Command | Exit Code | Output / Finding |
|---|---|---|---|
| npm authentication | `npm.cmd whoami` | `1` | `ENEEDAUTH: This command requires you to be logged in.` — no local npm registry session configured |
| Registry name availability | `npm.cmd view universal-video-mcp version` | `1` | `E404 Not Found` — `universal-video-mcp` is available and unpublished on `https://registry.npmjs.org/` |
| Lockfile synchronization | `package.json`, `package-lock.json`, `npm-shrinkwrap.json` | `0` | All three match `name: "universal-video-mcp"` and `version: "0.2.0-experimental.0"` (root and top-level) |
| Lifecycle build (`prepack`) | `npm run build` (`tsc`) | `0` | Compiles cleanly from committed TypeScript sources |
| Security audit | `npm.cmd audit --omit=dev` | `0` | `found 0 vulnerabilities` |
| Tarball integrity | `tests/security/package-integrity.test.mjs` | `0` | Strict allowlist; zero secrets, keys, `.env`, `.audit`, `.map`, binaries, or developer paths |

### Why a Prior Dry Run May Appear to Exit 1 in Windows PowerShell

1. Invoking `npm` directly (`npm.ps1`) is blocked by Windows PowerShell execution policy unless `npm.cmd` is used.
2. In Windows PowerShell 5.1, `npm.cmd` emits `npm warn ...` and `npm notice ...` lines on stderr; when callers merge stderr with `2>&1` under `$ErrorActionPreference = "Stop"`, PowerShell converts benign stderr notices into terminating `NativeCommandError` records even when the process exit code is `0`.
3. `npm.cmd whoami` legitimately exits `1` (`ENEEDAUTH`) when unauthenticated, and `npm.cmd view` exits `1` (`E404`) when a package has not been published yet — neither indicates a package defect.

## Audited Tarball Metrics (Code Commit `b20a735`)

| Metric | Value |
|---|---|
| Filename | `universal-video-mcp-0.2.0-experimental.0.tgz` |
| Compressed Size | `138,219` bytes (`138.2 kB`) |
| Unpacked Size | `553,880` bytes (`553.9 kB`) |
| Entry Count | `70` files (`bundled: []`) |
| `shasum` (SHA-1) | `2879702b9df608e57b6ec74bb41f858600986478` |
| `integrity` (SHA-512) | `sha512-vK6C6kTHG+UGxpIkNNczOG18KNwnL+RN+g4TNATmUlZVu8qr3IIrDMvWnxbcQR81lSrRctAYAAipvii6vI/SFw==` |
| Tarball SHA-256 | `fb6537b2506990d76bd17f8d71951eb308c5d77fa49e616a8f006a9d9eef6169` |

> Note: Adding/updating documentation under `docs/certification/` changes the final post-docs tarball metrics because `docs/` is included in `package.json`'s `"files"` field. The final post-docs tarball checksum is computed and reported outside this document prior to authorized publication.
