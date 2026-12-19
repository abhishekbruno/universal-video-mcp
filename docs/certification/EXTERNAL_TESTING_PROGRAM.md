# External Testing Program

Universal Video MCP is developed without requiring commercial video editing software on the developer's workstation. Volunteer testers who already own licensed copies of **Adobe Premiere Pro** or **DaVinci Resolve Studio** can run the portable certification harness directly from the installed npm package—no repository clone required.

> **Status**: **0 external volunteer certification reports received to date.** Do not treat simulated connector contract tests as live native editor verification.

## Supported Editor Versions (Official References)

| Editor | Automation Interface | Official Reference / Requirements | Supported OS |
|---|---|---|---|
| Adobe Premiere Pro (UXP) | UXP Plugin (`manifest_version: 5`) | Premiere Pro **25.6.0+** ([Adobe UXP docs](https://developer.adobe.com/premiere-pro/uxp/)) | Windows, macOS (unsupported on Linux) |
| Adobe Premiere Pro (CEP) | CEP / CSXS `>= 10.0` | Premiere Pro **14.0+** approved CEP workflow | Windows, macOS (unsupported on Linux) |
| DaVinci Resolve Studio | Python Scripting API (`fusionscript` + `DaVinciResolveScript.py`) | Resolve Studio **18.0+** with local external scripting enabled (Resolve Free unsupported for this path) | Windows, macOS, Linux |

## Installation & Certification Commands

```bash
# Install globally (works standalone even without editors or FFmpeg)
npm install -g universal-video-mcp

# Verify standalone readiness
universal-video-mcp setup
universal-video-mcp doctor

# Check live editor certification readiness
universal-video-mcp certify --status

# Run certification harness and export sanitized JSON + Markdown locally
universal-video-mcp certify --editor premiere --output ./cert-out --confirm
universal-video-mcp certify --editor resolve --output ./cert-out --confirm
```

Reports are written strictly to local files (`mode: 0o600`, never overwriting existing files) and are **never transmitted automatically**.

## Expected Results & Privacy Review

Each report covers all 12 lifecycle steps:

1. `application_discovery`
2. `native_connection`
3. `project_creation`
4. `media_import`
5. `timeline_creation`
6. `clip_insertion`
7. `trimming`
8. `transitions`
9. `audio_adjustments`
10. `project_saving`
11. `export`
12. `independent_output_verification`

Before submitting a report, review the generated Markdown file to confirm no local paths, usernames, project names, or credentials appear. Use the dedicated GitHub issue templates:

- [Premiere Pro certification template](../../.github/ISSUE_TEMPLATE/premiere-certification.md)
- [DaVinci Resolve certification template](../../.github/ISSUE_TEMPLATE/resolve-certification.md)
- [Bug report template](../../.github/ISSUE_TEMPLATE/bug.md)

## Known Limitations

- Use **disposable test projects only** during certification.
- Live editing mutations require exact local operator grants (`UVMC_EDIT_POLICY`).
- Optional FFmpeg (`universal-video-mcp components install ffmpeg --variant lgpl`) is recommended for `independent_output_verification`.
- Adobe Premiere Pro is unsupported on Linux.

## External Certification Matrix — Adobe Premiere Pro

| OS / Arch | Premiere Version | Connector | Reports Received | Live Status |
|---|---|---|---|---|
| Windows x64 | Pending tester | CEP / UXP | 0 | `UNVERIFIED` |
| Windows ARM64 | Pending tester | CEP / UXP | 0 | `UNVERIFIED` |
| macOS Apple Silicon | Pending tester | CEP / UXP | 0 | `UNVERIFIED` |
| macOS Intel | Pending tester | CEP / UXP | 0 | `UNVERIFIED` |
| Linux (any) | N/A | N/A | N/A | `UNSUPPORTED` |

## External Certification Matrix — DaVinci Resolve Studio

| OS / Arch | Resolve Version | Edition | Reports Received | Live Status |
|---|---|---|---|---|
| Windows x64 | Pending tester | Studio | 0 | `UNVERIFIED` |
| Windows ARM64 | Pending tester | Studio | 0 | `UNVERIFIED` |
| macOS Apple Silicon | Pending tester | Studio | 0 | `UNVERIFIED` |
| macOS Intel | Pending tester | Studio | 0 | `UNVERIFIED` |
| Linux x64 | Pending tester | Studio | 0 | `UNVERIFIED` |
| Linux ARM64 | Pending tester | Studio | 0 | `UNVERIFIED` |
