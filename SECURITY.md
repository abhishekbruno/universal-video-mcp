# Security

See [Privacy](PRIVACY.md) and the [publication security checklist](docs/security/PUBLICATION_SECURITY_CHECKLIST.md) before testing data from real projects or sharing a build.

The gateway uses private STDIO backends, fixed status summaries, and project identity checks for approved operations. Keep policy and backend directories under operator control. An editor can change native state between identity verification and dispatch. Treat permission and network checks as defense in depth.

Use disposable media and projects for reproduction. Remove credentials, project data, and absolute paths before submitting a report. If a credential may already have been disclosed, revoke or rotate it through its issuer before sharing diagnostics. Use the repository's private vulnerability-reporting feature where available.
