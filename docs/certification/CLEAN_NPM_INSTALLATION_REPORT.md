# Clean npm Installation Report

Verified in completely isolated temporary directories **outside** the source repository working directory on Windows x64 (`Node.js v24.21.0`, `npm 11.19.0`, `Python 3.12.10`).

## Public npm Registry Availability

- Query: `npm view universal-video-mcp version`
- Result: `E404 Not Found` — the package name `universal-video-mcp` is currently **unpublished / available**.
- **No publish action was performed** (explicit authorization required).

## Distributable Package Size and Dependencies

| Metric | Value (before final 3 reports added) |
|---|---|
| Package name / version | `universal-video-mcp@0.1.0` |
| Compressed tarball size | `100.5 kB` |
| Unpacked size | `400.5 kB` |
| Total entries (with first 5 cert docs) | `50` files |
| Bundled dependencies | `[]` (`0`) |
| Core runtime dependencies | `@modelcontextprotocol/sdk` (`1.32.3`), `ajv` (`8.20.0`) |
| Optional / peer dependencies | `0` |
| Core `npm audit --omit=dev` | `0` vulnerabilities (`prod: 96`, `dev: 3`) |

No commercial video editors, research repositories, or AI models are bundled in the tarball.

## Isolated Global Installation Verification

Installed with `npm install -g --ignore-scripts --prefix <temp-prefix> <tarball>` and executed from an **empty temporary directory** with zero access to the repository or `devDependencies`:

| Command | Result |
|---|---|
| `universal-video-mcp --version` | PASS (`0.1.0`) |
| `universal-video-mcp --help` | PASS (full usage text) |
| `universal-video-mcp doctor` | PASS (sanitized hardware + editor summary) |
| `universal-video-mcp hardware --profile cpu-only` | PASS (`allowGpu: false`, identifiers omitted) |
| `universal-video-mcp components` | PASS (core vs optional component matrix) |
| `universal-video-mcp benchmark --profile cpu-only` | PASS (`RECOVERED=True`, `PEAK=99.63 MB`, `FINAL=99.63 MB`) |

## Managed Backend Lifecycle (Isolated `UVMC_BACKEND_HOME` + Pinned Archives + Local Wheelhouse)

| Step | Output Summary | Status |
|---|---|---|
| Initial `setup --archives <dir>` | `installed=True`, `changed=True`, `upstreamTools=[284, 37]` | **PASS** |
| Repeated `setup --archives <dir>` | `installed=True`, `changed=False`, `upstreamTools=[284, 37]` (idempotent) | **PASS** |
| `repair --archives <dir>` | `installed=True`, `changed=True`, `upstreamTools=[284, 37]` | **PASS** |
| `uninstall` | `installed=False`, `changed=True` | **PASS** |
| Reinstall `setup --archives <dir>` | `installed=True`, `changed=True`, `upstreamTools=[284, 37]` | **PASS** |
| Final `uninstall` | `installed=False`, `changed=True` | **PASS** |
| `npm uninstall -g --prefix <temp-prefix> universal-video-mcp` | `GLOBAL_BIN_REMOVED=True` | **PASS** |

Note: In an additional isolated run without `--archives`, `setup` resolved the pinned archives already present in the host's default `Downloads` directory and succeeded (`upstreamTools: [284, 37]`, `stagedCep: true`, `stagedUxp: true`, `backendConfigured: true`). Testing missing-archive error handling is already covered by `tests/security/privacy.test.mjs` (`invalid archive setup logs a fixed code and leaves no installation lock or generation`).
