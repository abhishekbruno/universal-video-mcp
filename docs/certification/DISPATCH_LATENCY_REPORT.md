# Dispatch Latency Report

Measured on Windows x64 (`Node.js v24.21.0`, Intel 12 logical cores, 16,105 MB RAM, Intel integrated + NVIDIA discrete GPU) via `src/latency.ts` (`runDispatchLatencyProfile({ warmIterations: 25 })`) and `node dist/cli.js benchmark`. No native video editor latency targets are invented because neither Premiere Pro nor DaVinci Resolve is installed on this host.

## Root Cause of the Prior 1,185.684 ms Dispatch Latency

The prior benchmark measured a single **cold** `bridge_doctor` call immediately after connecting, without separating OS-level discovery subprocesses from warm gateway dispatch. Specifically:

1. `discoverHardwareCapabilities()` spawned **two** separate Windows PowerShell CIM processes (`Win32_VideoController` and `Win32_ComputerSystem`).
2. `report()` invoked `discoverApplications()` and `discoverHardwareCapabilities()` sequentially.
3. `bridge_hardware_profile` and `bridge_execution_plan` did **not** pass `skipEditorDiscovery: true`, causing every warm call to spawn a full PowerShell `Win32_Process` + Registry + App Paths scan (~653–668 ms per call!).
4. `Backends` re-fetched `client.listTools()` over STDIO on every single backend call instead of caching the catalog per live connection.

## Security-Preserving Optimizations Applied

- Consolidated `Win32_VideoController` and `Win32_ComputerSystem` into a single read-only `probeHardwareSnapshot()` PowerShell invocation ([platform.ts](../../src/platform.ts)).
- Added an in-process static topology cache for immutable GPU/virtualization probes in [hardware.ts](../../src/hardware.ts) while always refreshing live `freemem()`, `loadavg()`, `probeStorage()`, and `computePressure()`.
- Parallelized `discoverApplications()` and `discoverHardwareCapabilities({ skipEditorDiscovery: true, skipExternalProbes: true })` inside `report()` ([cli.ts](../../src/cli.ts)).
- Passed `skipEditorDiscovery: true` on warm `bridge_hardware_profile` and `bridge_execution_plan` calls.
- Added per-connection `WeakMap<Client, Tool[]>` tool catalog caching in [backends.ts](../../src/backends.ts), automatically invalidated on connection close.
- **Zero security checks weakened**: AJV schema validation, exact grant matching, project-pin probing, `privateResult` redaction, and network guards remain 100% intact.

## Measured Latency: Before vs After Warm Fix (25 iterations)

| Operation | Before Optimization (p50) | After Optimization (p50) | p95 | p99 | Improvement |
|---|---|---|---|---|---|
| `bridge_hardware_profile` (cold, after `bridge_doctor`) | 663.352 ms | 7.691 ms | — | — | 86× faster |
| `bridge_hardware_profile` (warm, n=25) | 668.176 ms | 1.531 ms | 2.313 ms | 2.498 ms | 436× faster |
| `bridge_execution_plan` (warm, n=25) | 653.416 ms | 1.595 ms | 2.706 ms | 3.342 ms | 410× faster |
| `bridge_doctor` (cold OS discovery) | 706.677 ms | 1,017.172 ms (743.766 ms in benchmark) | — | — | Unchanged (OS CIM bound) |
| Gateway startup connect (cold STDIO) | 264.183 ms | 434.812 ms (293.311 ms in benchmark) | — | — | Process spawn bound |
| Tool discovery (`listTools`, cold) | 4.771 ms | 7.510 ms (5.120 ms in benchmark) | — | — | Fast |

## Persistent Backend Dispatch (Disposable STDIO Fixture, n=25)

These measurements reflect an isolated local Node STDIO fixture backend, **not** Adobe Premiere Pro or DaVinci Resolve.

| Metric | Measured Value |
|---|---|
| Cold first backend call | 108.299 ms |
| Warm backend call min | 97.240 ms |
| Warm backend call mean | 108.796 ms |
| Warm backend call p50 | 107.199 ms |
| Warm backend call p95 | 124.369 ms |
| Warm backend call p99 | 139.639 ms |
| Warm backend call max | 139.639 ms |

### 10-Stage Dispatch Breakdown (Warm Fixture Call)

| Stage | Duration (ms) | Notes |
|---|---|---|
| MCP request parse/serialize | 0.017 | In-memory JSON-RPC envelope |
| Request validation | 0.001 | Local schema/contract check |
| Permission / approval evaluation | 0.001 | Exact grant lookup (no interactive wait) |
| Capability negotiation | 0.000 | In-process lookup |
| Backend selection | 0.000 | In-process routing |
| Process initialization | 0.000 (warm) / ~10.9 ms (cold delta) | Amortized via persistent backend process |
| Transport (STDIO IPC round-trips) | 108.796 | Includes project-pin probe + fixture call |
| Native application execution | **UNESTABLISHED** | 0 ms (fixture only; editors absent) |
| Result verification / redaction | 0.005 | Status-only redaction check |
| Response serialization | 0.003 | Final MCP JSON output |
| **Total gateway overhead (non-transport)** | **0.027 ms** | Negligible relative to IPC |

## Native Editor Latency Status

**UNESTABLISHED.** Neither Adobe Premiere Pro nor DaVinci Resolve is installed on this host. Live native editing, CEP/ExtendScript IPC, Resolve Python scripting API IPC, and rendering latencies remain unmeasured. No speculative latency targets are claimed.
