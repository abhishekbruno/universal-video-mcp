# Privacy audit

## Findings and remediation

The prior preview forwarded native result envelopes and included absolute paths in normal diagnostics. Setup failures could include stderr from child processes. Those paths are now replaced with stable status summaries and fixed errors. Client registration retains only named operator-supplied local path overrides. Backups are written with owner-only modes where POSIX permissions apply; Windows ACL inheritance still needs verification.

Inspection and existing-project mutation require a matching operator grant. A read-only identity request is sent internally to identify the active project, and its full response is withheld from the client. The guard is not an atomic editor transaction. The client receives an operation status and can independently retain data that the user enters into its conversation or tool arguments.

Network restrictions are implemented at selected JavaScript/Python API boundaries and tested with synthetic requests. They do not certify the absence of outbound traffic from native editors, other executable processes or install tools. See the [allowlist](NETWORK_ALLOWLIST.md).

## Release decision

**Rejected pending additional evidence.** Keep security changes local. Gitleaks found no secrets in the three published commits or in the extracted local audit tarball. The exact archive inventory was checked for private files. Three completed GitHub Actions logs were screened for credentials, personal email addresses and Windows user-profile paths with no matching entries; the repository reported zero Actions artifacts. The package was used only for local inspection.

Do not synchronize to GitHub or distribute an npm package until actual editor execution and dependency acquisition are monitored at the OS boundary, existing-project authorization is verified against native state, and Windows ACL and residual upstream local logging behavior have been assessed. Privacy also depends on the selected AI client and its model runtime. No bridge test can establish what a remote client or provider does with a user's conversation.
