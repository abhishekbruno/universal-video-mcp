# Privacy

The gateway runs locally and uses STDIO to communicate with the selected MCP client. The client is a separate trust boundary and may send prompts, tool arguments and its conversation history to a model provider. Use an offline MCP-capable agent/runtime for projects that cannot be sent to a provider. The gateway cannot control what the client uploads.

Privacy mode applies by default. Project inspections require a local operator grant for the current project. Editor responses are reduced to gateway-generated status codes. Raw project names, paths, directories, media, backend error text and images are withheld. Runtime policy, exact arguments and project identity checks remain local to the gateway and the backend. Complete edit instructions sometimes require identifiers or a file path in the agent's prompt. Use synthetic identifiers with remote clients unless the disclosure is authorized.

No analytics or crash uploads are implemented. The setup process can download locked dependencies and use verified upstream source archives. See [network policy](docs/security/NETWORK_ALLOWLIST.md) for the boundary of the runtime checks.

Use `universal-video-mcp diagnostics-preview` to see the sanitized report. If approved, run `universal-video-mcp diagnostics-export --output <new-file> --confirm` to write a local copy. The gateway cannot overwrite the file and does not send it anywhere.

The [privacy audit](docs/security/PRIVACY_AUDIT.md) records remaining open gates. Public synchronization and package publication are withheld.
