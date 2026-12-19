# Quickstart

1. Follow [Installation](INSTALLATION.md) and run `universal-video-mcp doctor`.
2. Open a disposable project in your chosen editor. Keep original media separate from test output.
3. For Premiere, use a vendor-approved signed CEP package for the upstream extension and open its panel. The managed installer stages source connector files for inspection. It cannot turn unsigned source into an approved extension. The staged UXP plugin is a separate transcript panel.
4. For Resolve, use Studio with Local external scripting enabled where offered, or consult your edition's scripting restrictions. The bridge can pass verified scripting module and DLL paths to its child process.
5. Restart or reload your MCP client after registration, review any trust dialog, then confirm it lists the gateway tools. Ask it to inspect the active project and check the result in the editor.
6. Only then authorize edits against the disposable project through the operator policy described in [Security](SECURITY.md).
