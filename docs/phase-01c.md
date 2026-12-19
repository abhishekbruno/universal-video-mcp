# Phase 01C verification

## Premiere dependency remediation

| Finding and dependency chain | Advisory and minimum patched version | Managed pin |
|---|---|---|
| Premiere → @modelcontextprotocol/server 2.0.0 | [GHSA-jm63-cq47-j5jp](https://github.com/advisories/GHSA-jm63-cq47-j5jp), [GHSA-46jr-4wx8-v453](https://github.com/advisories/GHSA-46jr-4wx8-v453) and [GHSA-rvq5-wwqv-78pq](https://github.com/advisories/GHSA-rvq5-wwqv-78pq) fixed in 2.3.0. [GHSA-f897-62hf-6gxq](https://github.com/advisories/GHSA-f897-62hf-6gxq) fixed in 2.1.0. | 2.6.0 |
| Premiere → ws 8.18.3 | [GHSA-58qx-3vcg-4xpx](https://github.com/advisories/GHSA-58qx-3vcg-4xpx) fixed in 8.20.1, [GHSA-96hv-2xvq-fx4p](https://github.com/advisories/GHSA-96hv-2xvq-fx4p) in 8.21.0, and [GHSA-37g9-w4hg-h9qr](https://github.com/advisories/GHSA-37g9-w4hg-h9qr) in 8.23.0. | 8.23.4 |
| Premiere → zod 4.4.3, also Premiere → server/core → deduplicated zod | [GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5) fixed in 4.6.6. | 4.6.7 |

The SDK findings affect HTTP transport, including session isolation, bearer validation and request resource limits. Managed Premiere uses private STDIO. The WebSocket findings require an active connection through ws. No runtime ws imports were found in the audited Premiere source, and the reviewed CEP connector exchanges local files. Zod validation is reachable through STDIO and remained relevant despite the gateway's argument controls.

The upgrades preserve existing dependency majors. Premiere compiled, passed 34 upstream suites and 673 tests, and advertised 284 tools over real STDIO. Both the managed runtime and managed build dependency audits returned zero findings. The full upstream development tree used to run regressions still reported findings, including a critical cross-spawn advisory. Managed setup excludes upstream test and packaging dependencies, disables npm lifecycle scripts, and removes TypeScript and type declarations before activating the backend. Native CEP and UXP compatibility is unverified.

## Capability matrix

The [source inventory](source-tool-inventory.csv) lists the upstream catalogs and original gateway mappings. The approved proxy preserves the backend schema and result envelope. The table describes additional operator-grant candidates and verification boundaries.

| Operation | Premiere Pro | Resolve | Verification |
|---|---|---|---|
| Project creation | create_project | project_manager/create | Mocked Premiere dispatch, Resolve source |
| Media import | import_media | media_pool/import_media | Mocked Premiere dispatch and Resolve project mismatch refusal |
| Timeline creation | create_sequence | media_pool/create_timeline | Mocked Premiere dispatch, Resolve source |
| Clip insertion | add_to_timeline | media_pool/append_to_timeline | Mocked Premiere dispatch, Resolve source |
| Clip trimming | trim_clip | No dedicated trim action approved | Mocked Premiere dispatch |
| Effects and transitions | apply_effect, add_transition | timeline_item/add_transition | Mocked Premiere effect dispatch, Resolve source |
| Audio | adjust_audio_levels, apply_audio_effect | timeline_item/set_fades, set_property, set_voice_isolation_state | Mocked Premiere gain dispatch, Resolve source |
| Colour | color_correct, apply_lut | timeline_item_color/safe_set_cdl, safe_copy_grade, safe_apply_drx | Mocked Premiere correction dispatch, Resolve source |
| Render | export_sequence | render/set_settings, add_job, start, get_job_status, verify_output | Mocked Premiere export dispatch, Resolve source |
| Save | save_project | project_manager/save | Source review |

Direct routes are opt-in. Search and structured invocation expose approved advanced routes. A grant binds complete arguments. Editing an existing project requires its path in Premiere or unique ID in Resolve. Resolve render start also requires explicit job IDs. Generic execution, broad Resolve compound actions and destructive names excluded by policy remain unavailable. A project check precedes mutation and cannot lock native UI state against intervening changes. A request timeout does not establish that the editor failed to apply a mutation.

## Verification and remaining release gates

- The gateway's original routing, schema and isolation tests passed alongside the new proxy and Antigravity configuration tests.
- An editor-free probe connected through the gateway to both real upstream MCP processes. Sixteen operator grants passed advertised JSON Schema validation and appeared in both the direct tool list and the search catalog. These covered nine Premiere operations and seven Resolve actions across project creation, importing, timelines, clip editing, effects, audio, colour and rendering. The probe called only catalog methods. Resolve compound schemas validate the action envelope, with action-specific validation still performed by the backend on invocation.
- On Windows x64 both private backends installed from SHA-256-verified source archives. Resolve uses an isolated Python 3.12 environment with hashed wheels. Real STDIO startup listed 284 Premiere and 37 Resolve tools. Repeated setup, repair, and removal passed.
- Combined setup and removal passed with isolated Antigravity and Codex profiles. Codex repair was idempotent and removal preserved the seeded setting. Antigravity tests cover existing-entry preservation, backups, repeated repair, rejecting invalid JSON and restoring just the gateway entry from a selected backup. Config writing uses Google's documented [global Antigravity location](https://antigravity.google/docs/mcp/). Neither client app was used to run native editing tools.
- Windows installer records, standard vendor folders, App Paths, processes and common vendor roots on fixed local volumes did not identify either editor. Known custom locations can be provided through explicit overrides. Live editor connectivity, edits and rendered output remain blocked pending editor access.
- Native connector installation and full editor acceptance remain open. Version 0.2.0 is withheld. The previous preview artifacts remain unchanged.
