# Publication security checklist

- Stop before pushing or publishing. Review the complete staged diff, committed history, and every file in the proposed publication.
- Scan tracked history, staged changes, and the exact npm archive contents for credentials, personal information, private client settings, media names, local paths and source maps.
- Check the GitHub workflows, recent runs, retained logs, and artifacts. Do not upload project data in workflow logs or artifacts.
- Inspect the actual tarball inventory; require only reviewed code, documentation, pinned manifests, and notices. Reject private configs, caches, downloads and local projects.
- Verify dependency integrity and outbound activity across npm install, setup, bridge startup, inspection, editing, rendering, repair and uninstall. Require operating-system-level monitoring for child processes and native applications.
- Verify unauthorized projects and directory access fail closed, request results contain no private fields, and backup/storage permissions match the configured account on the deployment platform.
- If credentials were exposed, halt publication and arrange authorized credential rotation and history remediation. Do not automatically delete user files.
- Recheck each release gate on the exact commit and tarball. Current decision is **withhold sync and release**.
