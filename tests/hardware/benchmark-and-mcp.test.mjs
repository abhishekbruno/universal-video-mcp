import assert from "node:assert/strict";
import { test } from "node:test";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { runBenchmarks } from "../../dist/benchmark.js";

const execute = promisify(execFile);
const cliEntry = fileURLToPath(new URL("../../dist/cli.js", import.meta.url));

test("benchmark runner enforces RSS peak invariants and separates synthetic vs real media", async () => {
  const report = await runBenchmarks({ skipGatewayProcess: true, iterations: 1 });
  assert.equal(report.schemaVersion, "1.0");
  assert.equal(report.environment.privacy.hardwareIdentifiersOmitted, true);
  assert.equal(report.environment.privacy.telemetryEnabled, false);
  assert.equal(report.metrics.gatewayStartupLatencyMs.status, "implemented_unverified");

  // Strict memory peak regression invariants
  const mem = report.metrics.memoryConsumption;
  assert.ok(mem.samples.length >= 6, "Expected baseline, phase, and final memory samples");
  assert.ok(mem.peakRssMB >= mem.baselineRssMB, `peak (${mem.peakRssMB}) < baseline (${mem.baselineRssMB})`);
  assert.ok(mem.peakRssMB >= mem.finalRssMB, `peak (${mem.peakRssMB}) < final (${mem.finalRssMB})`);
  for (const sample of mem.samples) {
    assert.ok(mem.peakRssMB >= sample.rssMB, `peak (${mem.peakRssMB}) < sample '${sample.label}' (${sample.rssMB})`);
  }

  // CPU accounting invariants
  const cpu = report.metrics.cpuUtilization;
  assert.ok(cpu.processCpuPercent >= 0);
  assert.ok(cpu.normalizedSystemCpuPercent >= 0 && cpu.normalizedSystemCpuPercent <= 100);
  assert.equal(cpu.utilizationPercent, cpu.normalizedSystemCpuPercent);

  // Synthetic JS buffer microbenchmarks must strictly report cpu, never GPU codec silicon
  assert.equal(report.metrics.mediaDecodingThroughput.workloadClass, "synthetic_buffer_overhead");
  assert.equal(report.metrics.mediaDecodingThroughput.backendUsed, "cpu");
  assert.equal(report.metrics.mediaEncodingThroughput.workloadClass, "synthetic_buffer_overhead");
  assert.equal(report.metrics.mediaEncodingThroughput.backendUsed, "cpu");
  assert.equal(report.syntheticBenchmarks.decodeBackendUsed, "cpu");
  assert.equal(report.syntheticBenchmarks.encodeBackendUsed, "cpu");

  // Real Y4M/WAV CPU media verification executed and verified
  assert.equal(report.realMediaVerification.cpu.backend, "cpu");
  assert.equal(report.realMediaVerification.cpu.lossless.passed, true);
  assert.equal(report.realMediaVerification.cpu.lossyQuantized.passed, true);

  assert.ok(report.metrics.mediaDecodingThroughput.framesPerSec > 0);
  assert.ok(report.metrics.mediaEncodingThroughput.framesPerSec > 0);
  assert.ok(report.metrics.timelineAnalysisThroughput.clipsPerSec > 0);
  assert.equal(report.metrics.concurrentJobExecution.cancelled, 1);
  assert.equal(report.metrics.resourceRecovery.recovered, true);
  assert.equal(report.metrics.exportQualityVerification.allProfilesPreservedQuality, true);
  assert.equal(report.accelerationAudit.length, 13);
  assert.match(report.certificationDisclaimer, /does not certify universal hardware compatibility/i);
  assert.ok(report.verificationMatrix.length >= 6);
});

test("MCP hardware tools and CLI flags/commands operate cleanly without leaking paths", async () => {
  const client = new Client({ name: "hardware-mcp-test", version: "1.0.0" });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [cliEntry] }));
  try {
    const doctor = await client.callTool({ name: "bridge_doctor", arguments: {} });
    assert.ok(doctor.structuredContent.hardware);
    assert.equal(doctor.structuredContent.hardware.privacy.telemetryEnabled, false);

    const hw = await client.callTool({ name: "bridge_hardware_profile", arguments: { profile: "cpu-only" } });
    assert.equal(hw.structuredContent.executionProfile.name, "cpu-only");
    assert.equal(hw.structuredContent.executionProfile.allowGpu, false);
    assert.equal(hw.structuredContent.capability.privacy.hardwareIdentifiersOmitted, true);

    const badHw = await client.callTool({ name: "bridge_hardware_profile", arguments: { profile: "bogus" } });
    assert.equal(badHw.structuredContent.code, "INVALID_ARGUMENTS");

    const plan = await client.callTool({
      name: "bridge_execution_plan",
      arguments: {
        kind: "media_encode",
        profile: "cpu-only",
        codec: "h264",
        mediaResolution: { width: 1920, height: 1080 },
      },
    });
    assert.equal(plan.structuredContent.plan.admitted, true);
    assert.equal(plan.structuredContent.plan.selectedBackend, "cpu");
    assert.equal(plan.structuredContent.plan.qualityPreserved, true);

    const badPlan = await client.callTool({
      name: "bridge_execution_plan",
      arguments: { kind: "media_encode", extra: true },
    });
    assert.equal(badPlan.structuredContent.code, "INVALID_ARGUMENTS");
  } finally {
    await client.close();
  }

  const ver = await execute(process.execPath, [cliEntry, "--version"]);
  assert.match(ver.stdout.trim(), /^\d+\.\d+\.\d+/);
  const verShort = await execute(process.execPath, [cliEntry, "-v"]);
  assert.equal(verShort.stdout.trim(), ver.stdout.trim());

  const help = await execute(process.execPath, [cliEntry, "--help"]);
  assert.match(help.stdout, /universal-video-mcp/);
  const helpShort = await execute(process.execPath, [cliEntry, "-h"]);
  assert.equal(helpShort.stdout, help.stdout);

  const comps = await execute(process.execPath, [cliEntry, "components"]);
  const parsedComps = JSON.parse(comps.stdout);
  assert.equal(parsedComps.corePackageIncludesCommercialEditors, false);
  assert.ok(parsedComps.optionalComponents.length >= 6);

  const dir = await mkdtemp(join(tmpdir(), "uvmc-hw-cli-"));
  try {
    const hwOut = await execute(process.execPath, [cliEntry, "hardware", "--profile", "balanced"]);
    const parsedHw = JSON.parse(hwOut.stdout);
    assert.equal(parsedHw.executionProfile.name, "balanced");

    const outPath = join(dir, "bench.json");
    const exportRes = await execute(process.execPath, [cliEntry, "benchmark", "--profile", "cpu-only", "--output", outPath, "--confirm"]);
    assert.deepEqual(JSON.parse(exportRes.stdout), { exported: true });
    const exported = JSON.parse(await readFile(outPath, "utf8"));
    assert.equal(exported.environment.executionProfile, "cpu-only");
    assert.equal(exported.metrics.resourceRecovery.recovered, true);

    await assert.rejects(
      execute(process.execPath, [cliEntry, "benchmark", "--profile", "cpu-only", "--output", outPath, "--confirm"]),
      error => error.stderr.includes("BENCHMARK_FAILED"),
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
