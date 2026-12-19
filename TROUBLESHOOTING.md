# Troubleshooting

| Problem | What to check |
|---|---|
| Editor undetected | Install or open the editor. For a custom location, set UVMC_PREMIERE_EXE or UVMC_RESOLVE_EXE to the corresponding absolute executable path. |
| Python setup fails | Verify that `py -3.12-64 --version` identifies the required Windows x64 interpreter. |
| Archive verification fails | Use the exact ZIPs in the provenance manifest. Do not rename an unrelated source snapshot. |
| CEP approval fails | Verify the Premiere version and use Adobe's signed extension installation method. Keep OS and CEP security settings enabled. |
| Resolve connection fails | Check Studio edition, local external scripting, and doctor output for the module and DLL. For a custom scripting root, set UVMC_RESOLVE_SCRIPT_API. |
| Registration fails | Check that the client's config is valid and the gateway name is unused. For Claude Code, run setup from the intended project directory and approve it in Claude Code. |
| Request times out or backend crashes | Inspect actual editor state, rerun an inspection to reconnect, and repair only if backend startup fails. Confirm whether an edit landed before retrying. |
| Editing tool is missing | Check the approved policy, upstream schema, editor version and edition. Review the capability matrix before attempting equivalent operations. |
