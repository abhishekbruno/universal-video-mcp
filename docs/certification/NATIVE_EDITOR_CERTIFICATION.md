# Native Editor Certification

## Environmental Blocker Summary

Neither supported native video editing application is installed on this host:

- **Adobe Premiere Pro**: Not detected in standard `Program Files\Adobe` locations, Windows Uninstall registry, App Paths, or running processes.
- **DaVinci Resolve**: Not detected in standard `Program Files\Blackmagic Design\DaVinci Resolve` locations, Windows Uninstall registry, App Paths, or running processes.
- `fusionscript.dll` and `DaVinciResolveScript.py`: Absent.

Mocks and STDIO fixture backends are **never** treated as evidence of native editing success.

## 9-Step Certification Checklist

| Step | Operation | Adobe Premiere Pro | DaVinci Resolve |
|---|---|---|---|
| 1 | Connect to running application | `BLOCKED` (editor unavailable) | `BLOCKED` (editor unavailable) |
| 2 | Create disposable project | `BLOCKED` | `BLOCKED` |
| 3 | Import authorized test media | `BLOCKED` | `BLOCKED` |
| 4 | Create timeline / sequence | `BLOCKED` | `BLOCKED` |
| 5 | Insert and trim clips | `BLOCKED` | `BLOCKED` |
| 6 | Apply supported editing operations | `BLOCKED` | `BLOCKED` |
| 7 | Save and reopen project | `BLOCKED` | `BLOCKED` |
| 8 | Export playable media | `BLOCKED` | `BLOCKED` |
| 9 | Independently verify exported media | `BLOCKED` | `BLOCKED` |

## Required Action to Unblock

1. Install Adobe Premiere Pro (with approved CEP/UXP connector workflow) and/or DaVinci Resolve Studio (with local external scripting enabled) on a test host.
2. Create a disposable local test project and matching operator grant policy (`UVMC_EDIT_POLICY`).
3. Execute steps 1–9 end-to-end and verify exported media independently with `ffprobe` / `src/media.ts`.
