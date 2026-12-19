# Hardware-Independent Benchmarking

Universal Video MCP provides a reproducible, local, vendor-neutral benchmark suite that evaluates gateway overhead, scheduler behavior, quality preservation, and resource recovery without relying on a single reference workstation.

## Running Benchmarks

```bash
# Run with default adaptive profile and print sanitized JSON report
node dist/cli.js benchmark

# Run with an explicit execution profile
node dist/cli.js benchmark --profile cpu-only

# Export report to a new local file (never overwrites existing files)
node dist/cli.js benchmark --profile adaptive --output ./benchmark-report.json --confirm
```

## Measured Metrics

1. **Gateway startup latency** (`gatewayStartupLatencyMs`) — STDIO MCP process connect time.
2. **MCP tool discovery latency** (`toolDiscoveryLatencyMs`) — `listTools()` round-trip latency.
3. **Operation dispatch latency** (`operationDispatchLatencyMs`) — `bridge_doctor` tool call round-trip latency.
4. **Memory consumption** (`memoryConsumption`) — baseline RSS, peak RSS, final RSS, and heap delta (MB).
5. **CPU utilization** (`cpuUtilization`) — user ms, system ms, wall ms, and utilization percentage.
6. **GPU utilization** (`gpuUtilization`) — honestly reported as `not_available` or `unverified` (no vendor telemetry SDK bundled in core).
7. **Media decoding throughput** (`mediaDecodingThroughput`) — synthetic frame buffer decode throughput via the adaptive scheduler.
8. **Media encoding throughput** (`mediaEncodingThroughput`) — synthetic frame pack encode throughput via the adaptive scheduler.
9. **Timeline analysis throughput** (`timelineAnalysisThroughput`) — synthetic multi-track clip overlap analysis throughput.
10. **Concurrent job execution** (`concurrentJobExecution`) — mixed-priority and background job throughput including cancellation.
11. **Resource recovery** (`resourceRecovery`) — verifies active jobs, queued jobs, reserved memory, and per-device loads return to zero after execution.
12. **Export quality verification** (`exportQualityVerification`) — verifies zero silent resolution, color, bit depth, or audio downgrade across built-in profiles.

## Recorded Environment and Privacy

Every benchmark report records the sanitized runtime environment (`os`, `nodePlatform`, `architecture`, `nodeVersion`, `cpu` vendor/arch/core count, `memoryTotalMB`, `memoryTier`, `graphics` vendor/count summary, `virtualized`, `cpuOnly`, `availableAccelerationApis`, and `executionProfile`).

Hardware serial numbers, raw device model strings, hostnames, usernames, and file paths are omitted, and no telemetry is transmitted.

## Interpreting Results

Each metric and capability in `verificationMatrix` is tagged with one of five explicit classifications:

- `live_hardware_verified`
- `automated_compatibility_tested`
- `simulated_resource_constraints`
- `implemented_unverified`
- `unsupported`

Synthetic media benchmarks measure gateway and scheduler overhead rather than physical GPU codec silicon. Single-machine benchmark runs do not certify universal hardware compatibility.
