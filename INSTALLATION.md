# Installation

## Requirements and source archives

Use Windows x64 with Node.js 22 or 24, npm and the Python 3.12 x64 Windows launcher. Obtain the following user-supplied source ZIPs. Setup verifies their SHA-256 digests before extraction.

- Adobe_Premiere_Pro_MCP-main.zip
- davinci-resolve-mcp-main.zip

Use the exact archives in [provenance](third-party/provenance.json) or run the pinned download commands in the [README](README.md#install-the-bridge-and-connect-it-to-codex). Keep the filenames shown above when saving the downloads. The installer prepares both private MCP backends and keeps the selected editor installation separate.

## Windows preview ZIP

From an extracted compatible preview bundle containing the matching npm tarball, run `./install.ps1 -Archives C:/path/to/archives -Client antigravity`. Use `codex`, `claude-code` or `gemini` for other supported registration formats. The original Phase 01 preview archive predates these setup options. No new public release bundle is issued by this source publication.

## Install the local npm package

From the source checkout:

```powershell
npm ci --ignore-scripts
npm test
npm pack
npm install -g --ignore-scripts ./universal-video-mcp-0.1.0.tgz
universal-video-mcp setup --archives C:/path/to/archives --client codex
universal-video-mcp doctor
```

## Run from source

After the tests build the gateway, run `node dist/cli.js setup --archives C:/path/to/archives --client antigravity`. Keep that checkout in a stable place because clients reference the absolute gateway path.

## Update, repair and remove

- Rebuild or reinstall the local package from the reviewed revision. Run `universal-video-mcp repair --archives C:/path/to/archives` to replace the managed backend generation after startup checks.
- Run `universal-video-mcp repair --client codex` or substitute the selected client to restore registration.
- Run `universal-video-mcp uninstall --client codex` or substitute the selected client. Then run `universal-video-mcp uninstall` to remove the active managed backend generation, and `npm uninstall -g universal-video-mcp` to remove the package.
- For Antigravity, Claude Code or Gemini CLI, select a gateway-created `.bak` file in the client config directory and run `universal-video-mcp rollback --client antigravity --backup <file>`, substituting the relevant client. The setup summary reports whether it created a backup and withholds its local path.
