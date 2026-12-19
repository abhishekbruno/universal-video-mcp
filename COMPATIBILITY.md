# Compatibility

## Editors

| Application | Application-side requirements | Verification |
|---|---|---|
| Premiere Pro CEP | Upstream manifest declares PPRO 14.0 through 99.9 and CSXS 10. A compatible approved CEP installation is required. The range is a manifest declaration. | No certified Premiere version. |
| Premiere Pro UXP | Premiere 25.6+ for the staged upstream transcript panel. Load only through the Adobe-approved developer or distribution workflow. | Experimental. Full editing parity unsupported. |
| DaVinci Resolve | Resolve scripting module and native library. Local external scripting is a Studio feature where documented. Resolve Free is unsupported for this tested external path. Individual commands may require specific versions. | No certified Resolve version. |
| Host platform | Managed installer supports Windows, macOS, and Linux (`x64` / `arm64`) with Node 22 or 24 and Python 3.12 (`resolve-windows-x64.txt`, `resolve-windows-arm64.txt`, `resolve-posix.txt`). Linux installs DaVinci Resolve only (Premiere Pro unsupported on Linux). | Windows x64 live verified. macOS and Linux hosted CI runs pending authorized push. |

## Hardware and execution

The core gateway is hardware-agnostic, vendor-neutral, and runs in CPU-only environments without mandatory GPU drivers or acceleration SDKs. Runtime capability discovery, optional acceleration backends, adaptive execution profiles (`adaptive` default), and hardware-independent benchmarking are documented in:

- [Hardware compatibility matrix](docs/hardware/COMPATIBILITY_MATRIX.md)
- [Hardware-independent benchmarking](docs/hardware/BENCHMARKING.md)

[Adobe Premiere UXP documentation](https://developer.adobe.com/premiere-pro/uxp/) · [DaVinci Resolve documentation and training](https://www.blackmagicdesign.com/products/davinciresolve/training)

## AI clients

| Client | Connection setup | Evidence |
|---|---|---|
| Google Antigravity | Managed global JSON registration | Isolated config tests |
| OpenAI Codex | Managed Codex CLI registration | Isolated CLI registration tests |
| Claude Code | Project-scoped .mcp.json, with Claude Code approval | Isolated config tests |
| Gemini CLI | User-scoped MCP settings | Isolated config tests |
| Claude Desktop, Cursor and OpenCode | Standards-based STDIO registration through the client | No managed registration or client test |
| Local MCP-capable agent runtimes, including runtimes using NVIDIA-compatible models | Configure the runtime's STDIO MCP client to launch the gateway | Experimental. Compatibility depends on the runtime. |

[Antigravity MCP docs](https://antigravity.google/docs/mcp/) · [Claude Code MCP docs](https://code.claude.com/docs/en/mcp) · [Gemini CLI MCP docs](https://geminicli.com/docs/tools/mcp-server/)
