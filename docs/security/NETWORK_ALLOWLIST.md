# Network allowlist

| Phase | Expected network use |
|---|---|
| Source acquisition | Explicit downloads from codeload.github.com for the two pinned archives. Setup verifies SHA-256 before extraction. |
| npm dependencies | registry.npmjs.org for locked npm artifacts. Managed installation disables lifecycle scripts and audit uploads, clears inherited registry credentials and proxy variables, and uses a private temporary cache. |
| Python dependencies | pypi.org for the index and files.pythonhosted.org for wheel downloads. Managed installation requires hashes and wheels and disables the pip cache. An operator can set UVMC_WHEELHOUSE to an absolute local directory of the pinned wheel files to disable index access. |
| Gateway startup, diagnostics, approved tool dispatch, removal | No intended outbound gateway traffic. JavaScript backend hooks deny covered socket, DNS and fetch APIs. The Resolve launcher uses a Python socket audit hook with a narrow numeric loopback exception for the Windows standard library's internal asyncio wakeup pipe. |
| AI clients and editor hosts | Their networking is controlled separately. Local STDIO is not evidence of offline inference or editor operation. |

The acquisition list describes the hosts in the pinned dependency workflow. npm and pip run as separate processes. Their operating-system connections, DNS behavior, and redirects have not been independently enforced or captured. Runtime hooks do not sandbox native code, editor processes, or backend-launched executables. Native inspection, editing, rendering and network monitoring remain release gates.
