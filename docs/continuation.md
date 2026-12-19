# Continuation verification

## Source and capability coverage

The [source inventory](source-tool-inventory.csv) covers 284 Premiere registry names, 37 Resolve compound declarations and 390 Resolve granular declarations. Resolve's separately shipped advanced Node catalog is outside this inventory. A blank gateway mapping means the operation has no public route in this build. A compound Resolve mapping authorizes only the listed action.

| Capability | Premiere Pro | DaVinci Resolve |
|---|---|---|
| Active project | Existing gateway route | Existing gateway route |
| Sequence or timeline inspection | Existing sequence list plus dynamically discovered active sequence, settings and tracks | Existing list and current timeline routes |
| Video and audio effects and transitions | Dynamically discovered inspection catalogs | No public route |
| Project creation, media import, timeline mutation, effects, grading, audio changes and rendering | No public write route | No public write route |

Dynamic Premiere routes preserve upstream JSON Schemas and enforce a separate, bounded argument contract. The full upstream catalog is inspected privately. The public gateway excludes general-purpose invocation, ExtendScript execution, expression evaluation and unrestricted Resolve compound actions. Project-scoped write authorization and native verification remain open.

## Automated evidence

- The original gateway test and the additional paginated discovery and invocation fixture passed on Windows x64 with Node.js 24.
- Both external MCP servers initialized over STDIO from the pinned source archives in isolated workspace directories. The actual Premiere backend listed 284 tools. The actual Resolve compound backend listed 37. The gateway linked to those backend paths listed 13 tools, including diagnostics.
- The Premiere dependency tree was installed without lifecycle scripts. Its production audit reported three high-severity findings in @modelcontextprotocol/server, ws and zod. Treat the locked upstream tree as a release blocker pending dependency remediation and review.
- The Resolve test used Python 3.12, MCP 1.30.0 and pyaaf2 1.7.1. Its isolated environment passed pip check. This checks dependency consistency.
- Codex CLI 0.171.0 registered the gateway, retained an existing server and user setting, and removed the gateway in an isolated profile. Repeating registration through repair caused no write when the configuration matched. The real user profile was not modified.
- Fixture coverage includes backend crash isolation, input schema preservation, malformed arguments, path-like sequence IDs, and unlisted invocation rejection.

## Live status

Windows discovery returned no matching Premiere or Resolve executables from the checked standard paths, registry location records, or running processes. Explicit executable overrides are supported. This evidence does not establish absence from every custom path.

No editor connection, edit, render, output file, or natural-language operation was verified. Antigravity interoperability and model-driven Codex interoperability remain unverified. Native backend provisioning, automatic connector installation and non-Codex client registration remain incomplete. Keep the prior packaged preview separate from this development build. Version 0.2.0 has not been prepared.

## References

- [Codex MCP configuration](https://learn.chatgpt.com/docs/extend/mcp?surface=cli)
- [DaVinci Resolve Reference Manual](https://documents.blackmagicdesign.com/UserManuals/DaVinci_Resolve_20_Reference_Manual.pdf#page=108)
