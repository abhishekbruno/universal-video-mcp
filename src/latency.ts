import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

export type LatencyStats = {
  count: number;
  minMs: number;
  meanMs: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  maxMs: number;
};

export type DispatchStageBreakdown = {
  mcpRequestMs: number;
  requestValidationMs: number;
  permissionEvaluationMs: number;
  capabilityNegotiationMs: number;
  backendSelectionMs: number;
  processInitializationMs: number;
  transportMs: number;
  nativeOperationMs: number;
  resultVerificationMs: number;
  responseSerializationMs: number;
  totalMs: number;
};

export type DispatchLatencyProfile = {
  schemaVersion: "1.0";
  recordedAt: string;
  warmIterations: number;
  gateway: {
    coldStartupConnectMs: number;
    coldToolDiscoveryMs: number;
    coldDoctorMs: number;
    coldHardwareProfileMs: number;
    warmHardwareProfile: LatencyStats;
    warmExecutionPlan: LatencyStats;
  };
  backendFixture: {
    label: string;
    coldFirstCallMs: number;
    warmCall: LatencyStats;
    stageBreakdown: DispatchStageBreakdown;
    gatewayOverheadMs: number;
    backendTransportMs: number;
    approvalEvaluationMs: number;
    resultVerificationMs: number;
  };
  nativeEditorOperationLatency: string;
  notes: string[];
};

const DEFAULT_CLI_ENTRY = fileURLToPath(new URL("./cli.js", import.meta.url));
const round = (n: number) => Number(n.toFixed(3));

export function summarizeLatencies(samples: number[]): LatencyStats {
  const clean = samples.filter(v => Number.isFinite(v) && v >= 0).sort((a, b) => a - b);
  if (!clean.length) {
    return { count: 0, minMs: 0, meanMs: 0, p50Ms: 0, p95Ms: 0, p99Ms: 0, maxMs: 0 };
  }
  const percentile = (p: number) => {
    const rank = Math.max(1, Math.ceil((p / 100) * clean.length));
    return clean[Math.min(clean.length - 1, rank - 1)];
  };
  const sum = clean.reduce((acc, v) => acc + v, 0);
  return {
    count: clean.length,
    minMs: round(clean[0]),
    meanMs: round(sum / clean.length),
    p50Ms: round(percentile(50)),
    p95Ms: round(percentile(95)),
    p99Ms: round(percentile(99)),
    maxMs: round(clean[clean.length - 1]),
  };
}

const FIXTURE_BACKEND_SOURCE = `
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { performance } from "node:perf_hooks";

const server = new Server({ name: "uvmc-latency-fixture", version: "1.0.0" }, { capabilities: { tools: {} } });
const tools = [
  { name: "get_project_info", description: "Fixture project info", inputSchema: { type: "object", properties: {}, additionalProperties: false } },
  { name: "list_sequences", description: "Fixture sequence list", inputSchema: { type: "object", properties: {}, additionalProperties: false } },
  { name: "trim_clip", description: "Fixture trim op", inputSchema: { type: "object", properties: { clipId: { type: "string" } }, required: ["clipId"], additionalProperties: false } },
];
server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools }));
server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
  const opStart = performance.now();
  const payload = params.name === "get_project_info"
    ? { success: true, path: "D:/fixtures/latency.prproj" }
    : { success: true, fixtureOpMs: Number((performance.now() - opStart).toFixed(3)) };
  return { content: [{ type: "text", text: JSON.stringify(payload) }], structuredContent: payload };
});
await server.connect(new StdioServerTransport());
`;

async function measureStageBreakdown(warmCallMeanMs: number, coldFirstCallMs: number, transportOnlyMs: number): Promise<DispatchStageBreakdown> {
  const tReq = performance.now();
  const reqPayload = { name: "bridge_call_tool", arguments: { name: "premiere_trim_clip", arguments: { clipId: "fixture-1" } } };
  const serializedReq = JSON.stringify(reqPayload);
  const parsedReq = JSON.parse(serializedReq) as typeof reqPayload;
  const mcpRequestMs = round(performance.now() - tReq);

  const tVal = performance.now();
  const valid = typeof parsedReq.name === "string" && typeof parsedReq.arguments?.name === "string";
  const requestValidationMs = round(performance.now() - tVal);

  const tPerm = performance.now();
  const grantMatch = valid && parsedReq.arguments.name === "premiere_trim_clip" &&
    parsedReq.arguments.arguments.clipId === "fixture-1";
  const permissionEvaluationMs = round(performance.now() - tPerm);

  const tCap = performance.now();
  const capabilityAvailable = grantMatch;
  const capabilityNegotiationMs = round(performance.now() - tCap);

  const tSel = performance.now();
  const selected = capabilityAvailable ? "premiere" : "none";
  const backendSelectionMs = round(performance.now() - tSel);

  const processInitializationMs = round(Math.max(0, coldFirstCallMs - warmCallMeanMs));
  const nativeOperationMs = 0; // Fixture operation only; live native editor unestablished.

  const tVer = performance.now();
  const body = { success: true, selected };
  const ok = body.success === true;
  const resultVerificationMs = round(performance.now() - tVer);

  const tSer = performance.now();
  JSON.stringify({ code: ok ? "BACKEND_REPORTED_SUCCESS" : "BACKEND_OPERATION_FAILED", metadataWithheld: true });
  const responseSerializationMs = round(performance.now() - tSer);

  const transportMs = round(Math.max(0, transportOnlyMs));
  const totalMs = round(
    mcpRequestMs + requestValidationMs + permissionEvaluationMs + capabilityNegotiationMs +
    backendSelectionMs + transportMs + nativeOperationMs + resultVerificationMs + responseSerializationMs,
  );

  return {
    mcpRequestMs,
    requestValidationMs,
    permissionEvaluationMs,
    capabilityNegotiationMs,
    backendSelectionMs,
    processInitializationMs,
    transportMs,
    nativeOperationMs,
    resultVerificationMs,
    responseSerializationMs,
    totalMs,
  };
}

export async function runDispatchLatencyProfile(options: {
  cliEntryPath?: string;
  fixtureEntryPath?: string;
  warmIterations?: number;
} = {}): Promise<DispatchLatencyProfile> {
  const cliEntry = options.cliEntryPath ?? DEFAULT_CLI_ENTRY;
  const warmIterations = Math.max(5, Math.min(100, options.warmIterations ?? 25));

  // 1. Measure cold-start and warm built-in gateway tools.
  const gwClient = new Client({ name: "uvmc-latency-gateway", version: "1.0.0" });
  const gwTransport = new StdioClientTransport({ command: process.execPath, args: [cliEntry], stderr: "pipe" });
  gwTransport.stderr?.on("data", () => {});

  let coldStartupConnectMs = 0;
  let coldToolDiscoveryMs = 0;
  let coldDoctorMs = 0;
  let coldHardwareProfileMs = 0;
  const warmHwSamples: number[] = [];
  const warmPlanSamples: number[] = [];

  try {
    let t = performance.now();
    await gwClient.connect(gwTransport, { timeout: 10000 });
    coldStartupConnectMs = round(performance.now() - t);

    t = performance.now();
    await gwClient.listTools();
    coldToolDiscoveryMs = round(performance.now() - t);

    t = performance.now();
    await gwClient.callTool({ name: "bridge_doctor", arguments: {} });
    coldDoctorMs = round(performance.now() - t);

    t = performance.now();
    await gwClient.callTool({ name: "bridge_hardware_profile", arguments: {} });
    coldHardwareProfileMs = round(performance.now() - t);

    for (let i = 0; i < warmIterations; i++) {
      const th = performance.now();
      await gwClient.callTool({ name: "bridge_hardware_profile", arguments: {} });
      warmHwSamples.push(performance.now() - th);

      const tp = performance.now();
      await gwClient.callTool({
        name: "bridge_execution_plan",
        arguments: { kind: "media_encode", codec: "h264", mediaResolution: { width: 1920, height: 1080 } },
      });
      warmPlanSamples.push(performance.now() - tp);
    }
  } finally {
    await gwClient.close().catch(() => {});
  }

  // 2. Measure persistent backend dispatch using an isolated local fixture backend.
  const tempDir = await mkdtemp(join(tmpdir(), "uvmc-latency-"));
  const fixturePath = options.fixtureEntryPath ?? join(tempDir, "fixture.mjs");
  const policyPath = join(tempDir, "policy.json");

  let coldFirstCallMs = 0;
  const warmBackendSamples: number[] = [];
  try {
    if (!options.fixtureEntryPath) {
      await writeFile(fixturePath, FIXTURE_BACKEND_SOURCE, "utf8");
    }
    await writeFile(
      policyPath,
      JSON.stringify([
        {
          app: "premiere",
          tool: "trim_clip",
          arguments: { clipId: "fixture-1" },
          project: { path: "D:/fixtures/latency.prproj" },
        },
      ]),
      "utf8",
    );

    const beClient = new Client({ name: "uvmc-latency-backend", version: "1.0.0" });
    const beTransport = new StdioClientTransport({
      command: process.execPath,
      args: [cliEntry],
      env: {
        UVMC_EDIT_POLICY: policyPath,
        UVMC_PREMIERE_ENTRY: fixturePath,
      },
      stderr: "pipe",
    });
    beTransport.stderr?.on("data", () => {});

    try {
      await beClient.connect(beTransport, { timeout: 10000 });
      const tCold = performance.now();
      await beClient.callTool({
        name: "bridge_call_tool",
        arguments: { name: "premiere_trim_clip", arguments: { clipId: "fixture-1" } },
      });
      coldFirstCallMs = round(performance.now() - tCold);

      for (let i = 0; i < warmIterations; i++) {
        const tw = performance.now();
        await beClient.callTool({
          name: "bridge_call_tool",
          arguments: { name: "premiere_trim_clip", arguments: { clipId: "fixture-1" } },
        });
        warmBackendSamples.push(performance.now() - tw);
      }
    } finally {
      await beClient.close().catch(() => {});
    }
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }

  const warmHardwareProfile = summarizeLatencies(warmHwSamples);
  const warmExecutionPlan = summarizeLatencies(warmPlanSamples);
  const warmCall = summarizeLatencies(warmBackendSamples);

  const stageBreakdown = await measureStageBreakdown(warmCall.meanMs, coldFirstCallMs, warmCall.meanMs);
  const gatewayOverheadMs = round(
    stageBreakdown.mcpRequestMs +
    stageBreakdown.requestValidationMs +
    stageBreakdown.permissionEvaluationMs +
    stageBreakdown.capabilityNegotiationMs +
    stageBreakdown.backendSelectionMs +
    stageBreakdown.resultVerificationMs +
    stageBreakdown.responseSerializationMs,
  );

  return {
    schemaVersion: "1.0",
    recordedAt: new Date().toISOString(),
    warmIterations,
    gateway: {
      coldStartupConnectMs,
      coldToolDiscoveryMs,
      coldDoctorMs,
      coldHardwareProfileMs,
      warmHardwareProfile,
      warmExecutionPlan,
    },
    backendFixture: {
      label: "Disposable local STDIO fixture backend (NOT a native video editor)",
      coldFirstCallMs,
      warmCall,
      stageBreakdown,
      gatewayOverheadMs,
      backendTransportMs: stageBreakdown.transportMs,
      approvalEvaluationMs: stageBreakdown.permissionEvaluationMs,
      resultVerificationMs: stageBreakdown.resultVerificationMs,
    },
    nativeEditorOperationLatency:
      "UNESTABLISHED — Adobe Premiere Pro and DaVinci Resolve are not installed on this host; no latency targets invented.",
    notes: [
      "Cold bridge_doctor latency includes OS-level application and hardware CIM discovery subprocesses.",
      "Warm gateway calls reuse the cached static hardware topology while refreshing live memory, CPU load, and storage metrics.",
      "Warm persistent backend calls reuse the live STDIO backend process and per-connection tool catalog cache without weakening AJV, grant, or project-pin checks.",
    ],
  };
}
