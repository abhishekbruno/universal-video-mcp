# Phase 01 engineering report

## Discovery and source audit

The workspace started empty. The provided ZIP comments contain the same commit IDs returned by git ls-remote for the two upstream main refs. The provenance manifest records these IDs and local archive SHA-256 digests. The ZIPs were staged as reference under .audit and excluded from distribution. GitHub archive contents were not independently compared byte for byte. Both root licenses are MIT and the corresponding notices are included. No upstream executables or editor assets were redistributed.

Premiere 1.3.0 runs dist/cli.js and uses its full tool catalog when PREMIERE_MCP_TOOLSET=full. It ships both CEP and UXP plugin directories. CEP has an ExtendScript path through the panel, and UXP remains a separate compatibility surface. Its setup and packaging scripts include Windows PowerShell invocation with an execution-policy override and ZXP signing workflows. No upstream installer or plugin was activated during this work.

Resolve provides its compound Python MCP in src/server.py and a granular mode selected by --full. It also contains a distinct advanced Node backend. The Python dependency manifest specifies MCP 1.x and pyaaf2 with version ranges. Those dependencies and native scripting still require separate validation. The preview routes only to the compound STDIO backend.

## Architecture and tested tool contracts

The gateway uses the official MCP TypeScript SDK pinned by package-lock.json. An SDK client per application starts lazily. Concurrent callers share the same startup promise within a gateway instance. The MCP tool catalog is consulted before each routed call, with bounded pagination and timeouts. The gateway checks the advertised input schema against the fixed request and preserves the upstream result envelope.

| Gateway tool | Upstream contract | Evidence |
|---|---|---|
| bridge_doctor | Local runtime and configuration report | Automated discovery |
| premiere_get_active_project | get_project_info | Automated crash-path simulation |
| premiere_list_sequences | list_sequences | Source review and automated missing-capability check |
| resolve_get_active_project | project_manager get_current | Automated fixture invocation |
| resolve_list_timelines | timeline list | Automated fixture invocation |
| resolve_inspect_timeline | timeline get_current | Source review, live untested |

## Platform and certification

| Gate | Outcome |
|---|---|
| A source | Archive-declared revisions matched remote main. Dependency and installer audits are partial. |
| B gateway | Official SDK client exercised STDIO initialization, list and call. |
| C installer | Gateway archive packaging only. Native setup, repair and config rollback are incomplete. |
| D isolation | Simulated Premiere crash left Resolve fixture working. Reverse direction and simultaneous native applications are untested. |
| E security | Automated malformed argument and unlisted action rejection. Full security gate incomplete. |
| F Premiere | Blocked for live testing. No standard install or Windows uninstall entry detected. |
| G Resolve | Blocked for live testing. No standard install or Windows uninstall entry detected. |
| H clients | SDK client tested. Antigravity and Codex were discovered but client acceptance was not run. |

Windows x64 is the development target. macOS and Linux have no runtime certification. Native Premiere on Linux is unsupported. Resolve Studio licensing, external scripting availability, and optional native Resolve MCP were not verified.

## Remaining implementation

Complete the backend runtime and connector audits and verify the native project and timeline identity contracts before enabling write operations. Add per-client setup, reversible registration, dependency bootstrapping and live diagnostics. Exercise editing and export through disposable projects in both editors and run the natural-language acceptance test through Antigravity and a second client.

No rendering, write operations, authenticated HTTP or provider credentials are present in this preview. The package name returned npm E404 during lookup. No publication was attempted.
