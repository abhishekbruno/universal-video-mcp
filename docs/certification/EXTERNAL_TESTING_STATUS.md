# External Native Editor Testing Status

**External Volunteer Reports Received:** **`0`**  
**Live Adobe Premiere Pro Verification:** **`UNVERIFIED`**  
**Live DaVinci Resolve Studio Verification:** **`UNVERIFIED`**

> Universal Video MCP is intentionally engineered so development, CI, and standalone installation do **not** require Adobe Premiere Pro or DaVinci Resolve. Simulated connector contract tests validate schemas, dynamic capability registration, transport isolation, and rollback logic only — they are **never** classified as live native video editing verification.

## Audit of `src/certify.ts` (12 Certification Steps)

The portable harness (`universal-video-mcp certify --editor premiere|resolve`, `universal-video-mcp certify --status`) works directly from the installed npm package without cloning the repository.

| # | Step ID | Harness Implementation Status | Classification | Notes |
|---|---|---|---|---|
| 1 | `application_discovery` | Live OS probe (`discoverApplications`) checking standard paths, registry, and processes | **Implemented (live probe)** | Reports candidate count only; omits paths |
| 2 | `native_connection` | Live STDIO probe (`backends.invoke("<editor>_get_active_project")`) | **Implemented (live probe, no mocks)** | Returns `PASS` only on `BACKEND_REPORTED_SUCCESS`; `PENDING_LIVE_GRANT` on `PERMISSION_DENIED`/`PROJECT_MISMATCH`; `BLOCKED` when editor/backend/connector missing |
| 3 | `project_creation` | Returns `PENDING_LIVE_GRANT` (if Step 2 passes) or `BLOCKED` | **External tester verification required** | Intentionally gated on interactive disposable-project write grants (`UVMC_EDIT_POLICY`) |
| 4 | `media_import` | Same gate | **External tester verification required** | Requires approved disposable project |
| 5 | `timeline_creation` | Same gate | **External tester verification required** | Requires approved disposable project |
| 6 | `clip_insertion` | Same gate | **External tester verification required** | Requires approved disposable project |
| 7 | `trimming` | Same gate | **External tester verification required** | Requires approved disposable project |
| 8 | `transitions` | Same gate | **External tester verification required** | Requires approved disposable project |
| 9 | `audio_adjustments` | Same gate | **External tester verification required** | Requires approved disposable project |
| 10 | `project_saving` | Same gate | **External tester verification required** | Requires approved disposable project |
| 11 | `export` | Same gate | **External tester verification required** | Requires approved disposable project |
| 12 | `independent_output_verification` | Checks optional FFmpeg/FFprobe availability; gated behind Step 2 & write grant | **External tester verification required** | Recommends `universal-video-mcp components install ffmpeg --variant lgpl` |

## Capability Classification Summary

| Capability | Classification |
|---|---|
| Core MCP gateway, hardware discovery, scheduler, benchmarks, diagnostics | **Verified live** (Windows x64 + 10/10 hosted CI jobs) |
| Optional FFmpeg media engine (H.264, H.265, AV1, AAC, PCM) | **Verified live** (Windows x64) |
| Optional GPU acceleration (`nvenc`, `nvdec`/`cuda`, `qsv`) | **Verified live** (host GPU only; CPU fallback verified) |
| `application_discovery` & `native_connection` probes in `certify.ts` | **Implemented live probes** (blocked locally because editors are absent) |
| Editor API schema validation & lifecycle rollback (`tests/hardware/connector-contracts.test.mjs`) | **`SIMULATED_ONLY`** |
| Premiere Pro on Linux | **`UNSUPPORTED`** |
| DaVinci Resolve Free (external scripting API) | **`UNSUPPORTED`** |
| Premiere Pro (Windows/macOS) & Resolve Studio (Windows/macOS/Linux) Steps 3–12 | **Requires external tester live verification (`0` reports received)** |

## How Volunteer Testers Participate

Once `universal-video-mcp@experimental` is published (see [EXTERNAL_TESTING_PROGRAM.md](EXTERNAL_TESTING_PROGRAM.md)):

```bash
npm install -g universal-video-mcp@experimental
universal-video-mcp setup
universal-video-mcp doctor
universal-video-mcp certify --status
universal-video-mcp certify --editor premiere --output ./cert-out --confirm
universal-video-mcp certify --editor resolve --output ./cert-out --confirm
```

Generated JSON and Markdown reports omit local paths and identifiers (`mode: 0o600`, never overwritten, never transmitted automatically). Testers can submit sanitized reports via:

- [Premiere Pro certification template](../../.github/ISSUE_TEMPLATE/premiere-certification.md)
- [DaVinci Resolve certification template](../../.github/ISSUE_TEMPLATE/resolve-certification.md)
