# CI Failure Root Cause Analysis

**Repository:** `https://github.com/abhishekbruno/universal-video-mcp`  
**Release Candidate:** `universal-video-mcp@0.2.0-experimental.0`  
**Primary Failed Commit:** `8cab0f8d0746ffd9ea5022322c54d43ff77d2572`  
**Primary Failed Run:** [`50493192406`](https://github.com/abhishekbruno/universal-video-mcp/actions/runs/50493192406) (`1 / 10` passed)  
**Follow-Up Run:** [`50493699465`](https://github.com/abhishekbruno/universal-video-mcp/actions/runs/50493699465) (`8 / 10` passed, commit `249b744`)

## Log Retrieval Capability Note

- GitHub CLI (`gh`) is **not** installed in the local environment, and neither `GITHUB_TOKEN` nor `GH_TOKEN` is set.
- Public GitHub REST API endpoints (`GET /actions/runs`, `GET /actions/runs/<id>/jobs`) succeeded unauthenticated and provided exact job IDs, conclusions, and failed step names for every job.
- Raw job log download (`GET /actions/jobs/<id>/logs`) returns `403 Must have admin rights to Repository` without authentication.
- Therefore, exact exit codes, first causal errors, and stack traces were established by **forensic clean-checkout reproduction** of commit `8cab0f8d0746ffd9ea5022322c54d43ff77d2572` outside the active workspace (no `node_modules`, no `dist`, isolated temp `HOME`/`USERPROFILE`/`UVMC_BACKEND_HOME`, removed after reproduction) plus targeted hypothesis verification on hosted runners.

## Exact Job Matrix — Run `50493192406` (`8cab0f8`)

| Job Name | OS / Arch | Node.js | Job ID | Conclusion | Failed Workflow Step | Classification |
|---|---|---|---|---|---|---|
| `premiere-dependency-audit` | Windows x64 (`windows-latest`) | 24 | `155801339429` | **success** | — | Passing |
| `gateway (windows-latest, 22)` | Windows x64 | 22 | `155801339722` | failure | `Package and verify isolated global installation` | Shared defect #1 (+ Windows #2) |
| `gateway (windows-latest, 24)` | Windows x64 | 24 | `155801339780` | failure | `Package and verify isolated global installation` | Shared defect #1 (+ Windows #2) |
| `gateway (windows-11-arm, 24)` | Windows ARM64 | 24 | `155801339766` | failure | `Package and verify isolated global installation` | Shared defect #1 (+ Windows #2) |
| `gateway (ubuntu-latest, 22)` | Linux x64 | 22 | `155801339901` | failure | `Package and verify isolated global installation` | Shared defect #1 |
| `gateway (ubuntu-latest, 24)` | Linux x64 | 24 | `155801339765` | failure | `Package and verify isolated global installation` | Shared defect #1 |
| `gateway (ubuntu-24.04-arm, 24)` | Linux ARM64 | 24 | `155801340016` | failure | `Package and verify isolated global installation` | Shared defect #1 |
| `gateway (macos-15-intel, 24)` | macOS Intel (x64) | 24 | `155801339884` | failure | `Package and verify isolated global installation` | Shared defect #1 |
| `gateway (macos-latest, 22)` | macOS Apple Silicon (ARM64) | 22 | `155801339949` | failure | `Run npm test` | Platform-specific defect #3 |
| `gateway (macos-latest, 24)` | macOS Apple Silicon (ARM64) | 24 | `155801339802` | failure | `Run npm test` | Platform-specific defect #3 |

## Exact Job Matrix — Run `50493699465` (`249b744`)

After extracting `.github/workflows/verify-package.mjs` with `mkdirSync(..., { recursive: true })`, all 7 previously failing packaging jobs turned **green** immediately:

- **Passing (8 / 10):** `premiere-dependency-audit`, `windows-latest` (22, 24), `windows-11-arm` (24), `ubuntu-latest` (22, 24), `ubuntu-24.04-arm` (24), `macos-15-intel` (24).
- **Failing (2 / 10):** `gateway (macos-latest, 22)` (`155801739915`) and `gateway (macos-latest, 24)` (`155801739958`) — both on `Run npm test`.

## Root Causes Confirmed

### Defect #1 (Shared across all 7 packaging failures): Missing `mkdirSync` before `npm pack --pack-destination`

- **Affected file:** `.github/workflows/ci.yml` in commit `8cab0f8` (inline `node --input-type=module -e` script).
- **Clean-checkout verification:** `npm ci --ignore-scripts` (exit `0`), `npm audit --omit=dev` (exit `0`, `0` vulns), and `npm test` (exit `0`, `43 / 43` passed on Windows x64).
- **Exact command:** `npm.cmd pack --pack-destination <TEMP>/uvmc-ci-DAh0li/pack` (same pattern on Linux/macOS with `npm`).
- **Exit code:** `1` (`status: 4294963238` / `-4058` Windows `ENOENT`).
- **First causal error & sanitized stack trace (reproduced verbatim):**

```text
npm error code ENOENT
npm error syscall open
npm error path <TEMP>/uvmc-ci-DAh0li/pack/universal-video-mcp-0.2.0-experimental.0.tgz
npm error errno -4058
npm error enoent ENOENT: no such file or directory, open '<TEMP>/uvmc-ci-DAh0li/pack/universal-video-mcp-0.2.0-experimental.0.tgz'
Error: Command failed: npm.cmd pack --pack-destination <TEMP>/uvmc-ci-DAh0li/pack
    at genericNodeError (node:internal/errors:986:15)
    at wrappedFn (node:internal/errors:540:14)
    at checkExecSyncError (node:child_process:942:11)
    at execFileSync (node:child_process:978:15)
    at <TEMP>/uvmc-repro-8cab0f8-2a2b7bb4/repo/[eval1]:17:3
```

The inline script created `root` via `mkdtempSync`, then passed subdirectories (`packDir`, `prefixDir`, `emptyDir`, `fakeHome`, `backendHome`) to `npm pack`, `npm install`, and `execFileSync(..., { cwd: emptyDir })` without calling `mkdirSync(..., { recursive: true })`.

### Defect #2 (Windows shell quoting): Inline `node --input-type=module -e '...'` quote stripping

- **Affected file:** `.github/workflows/ci.yml` in commit `8cab0f8`.
- **Exact command:** `node --input-type=module -e 'import assert from "node:assert/strict"; console.log("ok");'`
- **Exit code:** `1`
- **First causal error & sanitized stack trace (reproduced verbatim in Windows PowerShell 5.1):**

```text
import assert from node:assert/strict; console.log(ok);
                   ^^^^
SyntaxError: Unexpected identifier 'node'
    at compileSourceTextModule (node:internal/modules/esm/utils:319:16)
    at ModuleLoader.createModuleWrap (node:internal/modules/esm/loader:209:12)
    at ModuleLoader.eval (node:internal/modules/esm/loader:247:23)
    at node:internal/process/execution:77:24
    at asyncRunEntryPointWithESMLoader (node:internal/modules/run_main:101:11)
    at Object.runEntryPointWithESMLoader (node:internal/modules/run_main:123:19)
```

### Defect #3 (Platform-specific: macOS Apple Silicon `macos-latest`, Node 22 & 24): False critical memory pressure from `os.freemem()`

- **Affected files:** `src/platform.ts`, `src/hardware.ts`.
- **Affected step:** `Run npm test` on `macos-latest` (ARM64) in both runs `50493192406` and `50493699465` (while `macos-15-intel` passed in `50493699465`).
- **Root cause:** On macOS, Node's `os.freemem()` reports only strictly free pages and excludes reclaimable inactive, speculative, and purgeable pages. On hosted `macos-latest` Apple Silicon runners, this can falsely classify memory pressure as `"critical"`, rejecting scheduled workloads in hardware/scheduler tests.
- **Confirmation:** Implementing `probeAvailableMemoryBytes()` via `vm_stat` (summing `Pages free`, `Pages inactive`, `Pages speculative`, and `Pages purgeable` multiplied by page size, clamped to `totalBytes`, with `os.freemem()` fallback) in commit `36ff66b` turned **both** `macos-latest` Node 22 and Node 24 jobs **green** on the very first run ([`50494091004`](https://github.com/abhishekbruno/universal-video-mcp/actions/runs/50494091004), `10 / 10` passed) without changing or disabling any test.

### Defect #4 (Intermediate workflow edit during hardening): Unquoted YAML scalar with `: `

- **Run:** [`50495457797`](https://github.com/abhishekbruno/universal-video-mcp/actions/runs/50495457797) (commit `855a44d`, `0` jobs created).
- **Root cause:** Unquoted `run: node -e "...'os: '+..."` contained `: `, causing GitHub Actions YAML parser rejection before job dispatch.
- **Resolution:** Switched both diagnostic steps to YAML block scalars (`run: |`) in commit `b20a735`, resulting in **10 / 10 passed** in run [`50495505638`](https://github.com/abhishekbruno/universal-video-mcp/actions/runs/50495505638).

## Package Metadata & Lockfile Check

Forensic check confirmed **no** version mismatch existed in commit `8cab0f8` or `HEAD`: `package.json`, `package-lock.json`, and `npm-shrinkwrap.json` all synchronize to `name: "universal-video-mcp"` and `version: "0.2.0-experimental.0"`.
