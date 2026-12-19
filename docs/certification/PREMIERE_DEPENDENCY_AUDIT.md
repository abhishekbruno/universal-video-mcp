# Upstream Premiere Backend Dependency Audit

Audit performed against the pinned upstream `Adobe_Premiere_Pro_MCP` archive (`66931f5eb0481dcb36633adaa244e8b9114874d0`, MIT) and our hardened managed manifest ([runtime/premiere-package.json](../../runtime/premiere-package.json), [runtime/premiere-package-lock.json](../../runtime/premiere-package-lock.json)).

## Core Package vs Optional Backend Separation

| Package Scope | Runtime Dependencies | `npm audit` Vulnerabilities | Notes |
|---|---|---|---|
| **Core npm package** (`universal-video-mcp`) | `@modelcontextprotocol/sdk` (`1.32.3`), `ajv` (`8.20.0`) | **0** (`prod: 96`) | Shipped in public tarball; zero backend deps bundled |
| **Optional managed Premiere backend** (hardened) | `@modelcontextprotocol/server` (`2.6.0`), `zod` (`4.6.7`) | **0** (`prod: 5`, `dev: 3`, `total: 7`) | Installed only during explicit operator `setup` |

## Historical Upstream Advisories (`.audit/premiere-before-01c.json`)

The original unpatched upstream lockfile contained **3 high-severity packages** spanning **8 advisories** (7 high/moderate CVEs via transitive/direct dependencies):

| Package | Advisory | Severity (CVSS) | CWE | Vulnerable Range | Exposure in Gateway Architecture | Remediation | Remaining Risk |
|---|---|---|---|---|---|---|---|
| `@modelcontextprotocol/server` | `GHSA-jm63-cq47-j5jp` | High (`7.7`) | CWE-362 | `>=2.0.0 <2.3.0` | Low (HTTP transport not used; gateway launches backend strictly over STDIO) | Upgraded to `2.6.0` | None for known range |
| `@modelcontextprotocol/server` | `GHSA-46jr-4wx8-v453` | High (`7.5`) | CWE-770 | `>=2.0.0 <2.3.0` | Low (HTTP request validation DoS; STDIO-only) | Upgraded to `2.6.0` | None for known range |
| `@modelcontextprotocol/server` | `GHSA-rvq5-wwqv-78pq` | Moderate (`6.8`) | CWE-863 | `>=2.0.0 <2.3.0` | None (bearer HTTP auth unused; STDIO-only) | Upgraded to `2.6.0` | None for known range |
| `@modelcontextprotocol/server` | `GHSA-f897-62hf-6gxq` | High (`7.5`) | CWE-770 | `>=2.0.0 <2.1.0` | Low (HTTP body/batch limit; STDIO-only) | Upgraded to `2.6.0` | None for known range |
| `ws` | `GHSA-58qx-3vcg-4xpx` | Moderate (`4.4`) | CWE-908 | `>=8.0.0 <8.20.1` | None (`ws` never imported anywhere in backend source) | Upgraded to `8.23.4`, then **removed entirely** | Eliminated |
| `ws` | `GHSA-96hv-2xvq-fx4p` | High (`7.5`) | CWE-400/770/1050 | `>=8.0.0 <8.21.0` | None (unused dependency) | **Removed entirely** | Eliminated |
| `ws` | `GHSA-37g9-w4hg-h9qr` | High (`7.5`) | CWE-400/770 | `>=8.0.0 <8.23.0` | None (unused dependency) | **Removed entirely** | Eliminated |
| `zod` | `GHSA-mrhx-c7xc-m3w5` | High (`7.5`) | CWE-770 | `<4.6.6` | Low (input bounded locally by gateway AJV contract before forwarding) | Upgraded to `4.6.7` | None for known range |

## Unused & Unmaintained Dependencies Removed

Recursive source inspection of `Adobe_Premiere_Pro_MCP-main/src/**/*.ts` confirmed zero imports of `ws`, `fs-extra`, or the abandoned npm `path@0.12.7` browser polyfill (all `'path'` imports resolve to Node's built-in `node:path`).

Removing `"ws"`, `"fs-extra"`, and `"path"` eliminated:

- `ws` (WebSocket server/client attack surface)
- `fs-extra`, `graceful-fs`, `jsonfile`, `universalify`
- Abandoned `path@0.12.7`, `process@0.11.10`, `util@0.10.4`, `inherits@2.0.3`

Production dependency count dropped from **14 → 5**, and total lockfile entries dropped from **16 → 7**.

## Complete Hardened Lockfile Inventory & Licenses

| Package | Version | Scope | License |
|---|---|---|---|
| `@modelcontextprotocol/server` | `2.6.0` | prod | `Apache-2.0` |
| `@modelcontextprotocol/core` | `2.6.0` | prod | `Apache-2.0` |
| `@opentelemetry/api` | `1.9.1` | prod | `Apache-2.0` |
| `zod` | `4.6.7` | prod | `MIT` |
| `typescript` | `5.8.3` | dev (build only) | `Apache-2.0` |
| `@types/node` | `20.19.4` | dev (build only) | `MIT` |
| `undici-types` | `6.21.0` | dev (build only) | `MIT` |

All lockfile entries are pinned to `https://registry.npmjs.org/` with SHA-512 integrity hashes and verified by `verifyNpmLock()`.

## Runtime Permissions & Live Verification

- Lifecycle scripts are disabled (`--ignore-scripts`) during both install and build.
- Outbound JavaScript DNS, socket, and fetch calls are blocked at runtime via `src/network-runtime.ts`.
- Isolated setup verification against the hardened lockfile compiled cleanly, passed `npm audit` (**0 vulnerabilities**), launched over STDIO, and advertised all **284** upstream tools (`HARDENED_SETUP installed=True tools=284,37`, followed by clean `HARDENED_UNINSTALL installed=False changed=True`).
- Upstream Adobe Premiere Pro CEP/UXP connector code itself retains separate trust boundaries inside Adobe Premiere Pro and still requires live native editor certification.
