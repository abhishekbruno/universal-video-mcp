# Universal Video MCP

Universal Video MCP lets an AI assistant inspect a Premiere Pro or DaVinci Resolve project and request approved edits through one local connection. Use an assistant that supports MCP, the protocol the assistant uses to discover and call the bridge's tools. A local model works through an MCP-compatible agent runtime.

**Development preview.** Both backend processes have passed automated checks. Native connector activation, real edits and rendered output still need verification in both editors. Version 0.2.0 is withheld.

```mermaid
flowchart LR
  A[AI assistant or local agent runtime] -->|MCP over STDIO| G[Universal Video MCP]
  G --> P[Private Premiere MCP backend]
  G --> R[Private Resolve MCP backend]
  P --> C[CEP panel and ExtendScript]
  R --> S[Resolve scripting API]
  C --> E[Premiere Pro project]
  S --> F[DaVinci Resolve project]
```

## Install the bridge and connect it to Codex

1. **Prepare Windows.** Use Windows x64, Node.js 22 or 24 with npm, and Python 3.12 x64 with the Windows Python launcher. Install the video editor you intend to use through its vendor. See [Compatibility](COMPATIBILITY.md) for connector and edition requirements.
2. **Clone, download and build.** Run the PowerShell commands below to download both upstream ZIPs at the verified revisions. Setup checks both downloads against the [source manifest](third-party/provenance.json).
3. **Register the gateway.** Install and sign in to Codex first. The final three commands install the backends, register the gateway, and check the registration.

```powershell
git clone https://github.com/abhishekbruno/universal-video-mcp.git
cd universal-video-mcp
$archives = Join-Path (Get-Location) ".audit/archives"
New-Item -ItemType Directory -Force $archives | Out-Null
Invoke-WebRequest "https://codeload.github.com/hetpatel-11/Adobe_Premiere_Pro_MCP/zip/66931f5eb0481dcb36633adaa244e8b9114874d0" -OutFile (Join-Path $archives "Adobe_Premiere_Pro_MCP-main.zip")
Invoke-WebRequest "https://codeload.github.com/samuelgursky/davinci-resolve-mcp/zip/e2de84ed5354113c731495b90b2da96831beb469" -OutFile (Join-Path $archives "davinci-resolve-mcp-main.zip")
npm ci --ignore-scripts
npm test
node dist/cli.js setup --archives $archives --client codex
node dist/cli.js doctor
codex mcp list
```

4. **Open the editor and a disposable project.** Follow [Quickstart](QUICKSTART.md) for the Premiere connector approval or Resolve Studio local scripting setting. Keep the source checkout in place because Codex stores its absolute path.
5. **Open a fresh Codex session.** Check that `codex mcp list` includes `universal-video-mcp`. If you already had Codex open during setup, restart it before testing. Ask: “Use Universal Video MCP to inspect my currently open video project. Tell me which editor and project you found.” Compare the response with the editor before approving an edit. Registration verifies the configuration. A successful project inspection verifies the editor connection.

### Connect a different agent

For Antigravity, change `--client codex` to `--client antigravity`, then reload Antigravity and check its MCP server list. For Claude Code or Gemini CLI, use `--client claude-code` or `--client gemini`. Run Claude Code setup from the directory where its project-scoped registration should live. For another MCP-capable agent, register one STDIO server with the absolute path to `node.exe` as its command and the absolute path to this checkout's `dist/cli.js` as its sole argument. The gateway starts the private editor backends as needed. See [Installation](INSTALLATION.md) for local npm packaging, repair and removal. This project has no public npm package.

### Try a prompt

| Example instruction | Preview status |
|---|---|
| Inspect the active project or list timelines | Available through reviewed inspection routes. Live editor response unverified. |
| Import footage, create a timeline and trim the first five seconds | Requires exact operator grants and editor support. Premiere dispatch was tested with a fixture. |
| Add a title or track and blur a face | Unsupported as a certified workflow. Individual upstream operations may require separate review. |
| Apply a colour grade, add a transition or reduce the background music | Requires approved native operations. Live results unverified. |
| Export the completed timeline | Approved dispatch is available. Native rendering and output verification remain blocked. |

## Compatibility and status

| Area | Evidence |
|---|---|
| Windows x64 setup, verification, repair and removal | Automated and isolated local verification |
| Approval-aware tool search and dispatch | Automated tests and editor-free real backend catalog checks |
| Premiere CEP and Resolve scripting | Connector preparation implemented. Live activation blocked on editor availability. |
| Premiere UXP | Transcript panel staged for development. Full editing parity unsupported. |
| Antigravity and Codex | Isolated configuration tested. Native client editing acceptance blocked. |
| Claude Code and Gemini CLI | Configuration formats implemented. Application acceptance unverified. |
| macOS and Linux managed setup | Unsupported in the current installer |

See [Compatibility](COMPATIBILITY.md) for editor versions, Resolve Studio restrictions and other MCP clients. See [Troubleshooting](TROUBLESHOOTING.md) for connection and installation issues.

## Security, provenance and roadmap

The gateway and private backends communicate locally. The AI client controls any processing outside the workstation. Project mutations require exact operator permissions, and the gateway checks the project identity before dispatch. See [Security](SECURITY.md), the [operator policy example](docs/phase-01d.md#optional-configuration) and the [verification matrix](docs/phase-01c.md).

Next milestones are approved native connector testing, disposable-project editing and rendering in each editor, and acceptance through two independent clients. [Preliminary skill research](research/skill-acquisition/RESEARCH_REPORT.md) is available. Skill-library implementation is gated on live bridge certification.

The gateway is MIT-licensed. The independently sourced Premiere and Resolve integrations retain their own MIT notices. See [Third-party notices](THIRD_PARTY_NOTICES.md).
