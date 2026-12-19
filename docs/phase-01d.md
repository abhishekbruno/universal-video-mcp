# Phase 01D and source publication baseline

The workspace initially had no Git metadata, remotes or commit history. The source publication initialized a new main branch. Upstream identities and revisions are recorded in [provenance](../third-party/provenance.json).

## Native connector preparation

Managed setup stages the approved upstream CEP and UXP source folders with Premiere's backend. The CEP manifest declares CSXS 10 and the panel communicates with ExtendScript through a local command directory and heartbeat. The bridge honors the operator's Premiere temporary-directory override. A heartbeat file is installation evidence only when used with a live handshake. The supplied archives contain no approved signed CEP installer or distributable UXP package. The bridge leaves Adobe's signing and approval settings unchanged. Install a compatible signed connector through Adobe's approved mechanism and reopen Premiere when Adobe requires it.

Resolve preparation validates the installation's fusionscript.dll and the DaVinciResolveScript.py module. The gateway passes the two corresponding scripting environment variables to the managed Python child when the files are present. The local Python 3.12 x64 runtime uses pinned wheels. The user needs to enable authorized Local external scripting in Resolve Studio where available. The bridge does not change Resolve preferences or install alternate native MCP components.

Discovery checks standard vendor roots, Windows uninstall and App Paths records, editor processes, explicit overrides and the Blackmagic scripting locations. No accessible Adobe installer metadata or native Resolve installation was identified in the inspected locations. No unrestricted scan was performed.

## Verification boundary

- The patched upstream Premiere suite previously passed 673 tests. The workspace gateway suite includes six tests, including isolated Resolve connector discovery and Claude Code and Gemini config handling.
- Both backend processes and their catalogs have been inspected over real STDIO. The gateway reconnects lazily after a child process closes. It does not replay failed edits automatically.
- Native connector approval, application handshake, editing, rendering, and natural-language acceptance through Antigravity and Codex are blocked pending editor access. Windows searches detected neither editor. Use an already licensed Premiere installation and Resolve Studio with Local external scripting, or supply the actual executable paths if installed outside the checked locations.
- This is a public source preview under MIT. The earlier 0.1.0 generated preview artifacts are excluded from Git. Version 0.2.0 and skill-library activation remain gated.

## Optional configuration

Set UVMC_EDIT_POLICY to an absolute, operator-controlled JSON file before registering a client. Example policy for a disposable Premiere project:

```json
[
  {
    "app": "premiere",
    "tool": "import_media",
    "direct": true,
    "arguments": { "filePath": "D:/disposable/clip.mov" },
    "project": { "path": "D:/disposable/test.prproj" }
  }
]
```

Resolve grants include the reviewed compound action and use a native project ID. See the [Phase 01C capability matrix](phase-01c.md) and [preliminary research](../research/skill-acquisition/RESEARCH_REPORT.md).
