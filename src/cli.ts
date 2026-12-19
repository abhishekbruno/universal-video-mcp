#!/usr/bin/env node
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { backendSpec, Backends, failure, publicTools } from "./backends.js";

import { manageBackends } from "./managed.js";
import { manageJsonClient, type JsonClient } from "./antigravity.js";
import { manageCodex } from "./codex.js";
import { discoverApplications } from "./discovery.js";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { reportFailure } from "./privacy.js";
import { detectFfmpegInstallations, installFfmpeg, listManagedComponents, removeFfmpeg, verifyFfmpeg, type FfmpegVariant } from "./ffmpeg-manager.js";
import { inspectEnvironmentCapabilities, stableCapabilitySummary } from "./capabilities.js";
import { certifyStatus, renderCertificationMarkdown, runExternalCertification } from "./certify.js";
import { connectorDiagnostics } from "./connectors.js";
import { getPlatformAdapter } from "./platform.js";
import {
  ALL_HARDWARE_CODECS,
  discoverHardwareCapabilities,
  stableHardwareSummary,
  type HardwareCodec,
} from "./hardware.js";
import {
  isExecutionProfileName,
  loadExecutionProfileFromEnv,
  resolveExecutionProfile,
  type ExecutionProfileName,
} from "./profiles.js";
import { planWorkload, type CodecComplexity, type JobPriority, type WorkloadSpec } from "./scheduler.js";
import { type WorkloadKind } from "./acceleration.js";
import { runBenchmarks } from "./benchmark.js";

const selectableProfiles = ["adaptive", "eco", "balanced", "performance", "quality", "cpu-only"] as const;
const workloadKinds: readonly WorkloadKind[] = [
  "media_decode",
  "media_encode",
  "timeline_analysis",
  "proxy_generation",
  "render",
  "editor_dispatch",
  "inference",
];
const codecComplexities: readonly CodecComplexity[] = ["low", "medium", "high", "extreme"];
const jobPriorities: readonly JobPriority[] = ["critical", "high", "normal", "background"];

const diagnostics = {
  name: "bridge_doctor", description: "Report runtime and local backend configuration.",
  inputSchema: { type: "object" as const, properties: {}, additionalProperties: false },
  annotations: { readOnlyHint: true },
};

const hardwareProfileTool = {
  name: "bridge_hardware_profile",
  description: "Inspect sanitized runtime hardware capabilities and execution profile.",
  inputSchema: {
    type: "object" as const,
    properties: {
      profile: { type: "string", enum: [...selectableProfiles] },
    },
    additionalProperties: false,
  },
  annotations: { readOnlyHint: true },
};

const executionPlanTool = {
  name: "bridge_execution_plan",
  description: "Compute a resource-aware execution plan for a media or timeline workload.",
  inputSchema: {
    type: "object" as const,
    properties: {
      kind: { type: "string", enum: [...workloadKinds] },
      profile: { type: "string", enum: [...selectableProfiles] },
      codec: { type: "string", enum: [...ALL_HARDWARE_CODECS] },
      codecComplexity: { type: "string", enum: [...codecComplexities] },
      mediaResolution: {
        type: "object",
        properties: {
          width: { type: "integer", minimum: 1, maximum: 65536 },
          height: { type: "integer", minimum: 1, maximum: 65536 },
        },
        required: ["width", "height"],
        additionalProperties: false,
      },
      timelineComplexity: {
        type: "object",
        properties: {
          trackCount: { type: "integer", minimum: 0, maximum: 10000 },
          clipCount: { type: "integer", minimum: 0, maximum: 1000000 },
          effectCount: { type: "integer", minimum: 0, maximum: 1000000 },
        },
        required: ["trackCount", "clipCount", "effectCount"],
        additionalProperties: false,
      },
      priority: { type: "string", enum: [...jobPriorities] },
      targetApplication: { type: "string", enum: ["premiere", "resolve"] },
      estimatedMemoryMB: { type: "number", minimum: 0, maximum: 1048576 },
    },
    required: ["kind"],
    additionalProperties: false,
  },
  annotations: { readOnlyHint: true },
};

const capabilitiesTool = {
  name: "bridge_capabilities",
  description: "Report active, optional, and conditional gateway capabilities for the current environment.",
  inputSchema: { type: "object" as const, properties: {}, additionalProperties: false },
  annotations: { readOnlyHint: true },
};

const ffmpegProbeTool = {
  name: "ffmpeg_probe_capabilities",
  description: "Inspect installed FFmpeg/FFprobe encoders, decoders, filters, and hardware acceleration support.",
  inputSchema: { type: "object" as const, properties: {}, additionalProperties: false },
  annotations: { readOnlyHint: true },
};

const builtinTools = [diagnostics, hardwareProfileTool, executionPlanTool, capabilitiesTool];

async function availableDynamicTools() {
  const adapter = getPlatformAdapter();
  const premiereActive = Boolean(backendSpec("premiere")) &&
    (adapter.nativeEditorSupport("premiere").supported || Boolean(process.env.UVMC_PREMIERE_ENTRY));
  const resolveActive = adapter.nativeEditorSupport("resolve").supported && Boolean(backendSpec("resolve"));
  const filteredPublic = publicTools.filter(tool =>
    tool.name.startsWith("premiere_") ? premiereActive : tool.name.startsWith("resolve_") ? resolveActive : true,
  );
  const ffmpeg = await detectFfmpegInstallations();
  return [...filteredPublic, ...(ffmpeg.found ? [ffmpegProbeTool] : [])];
}

async function report() {
  const [discovery, baseCapability] = await Promise.all([
    discoverApplications(),
    discoverHardwareCapabilities({ skipEditorDiscovery: true, skipExternalProbes: true }),
  ]);
  const connectors = connectorDiagnostics();
  const adapter = getPlatformAdapter();
  const capability = {
    ...baseCapability,
    editors: discovery.applications.map(({ application, candidates }) => {
      const support = adapter.nativeEditorSupport(application);
      return {
        application,
        platformSupported: support.supported,
        automationInterface: support.automationInterface,
        detected: candidates.length > 0,
        backendConfigured: Boolean(backendSpec(application)),
        liveConnectivityVerified: false,
      };
    }),
  };
  const activeProfile = loadExecutionProfileFromEnv(process.env, capability);
  return {
    platform: process.platform, architecture: process.arch, node: process.version,
    discoveryWarnings: discovery.diagnostics,
    hardware: stableHardwareSummary(capability, activeProfile.name),
    capabilities: stableCapabilitySummary(),
    connectors: { premiere: { stagedCep: Boolean(connectors.premiere.stagedCep), stagedUxp: Boolean(connectors.premiere.stagedUxp), heartbeatFilePresent: connectors.premiere.heartbeatFilePresent },
      resolve: { scriptApiPresent: Boolean(connectors.resolve.scriptApi), scriptLibraryPresent: Boolean(connectors.resolve.scriptLibrary) } },
    applications: discovery.applications.map(({ application, candidates }) => {
      const support = adapter.nativeEditorSupport(application);
      return {
        application, candidateCount: candidates.length,
        state: candidates.length ? "DETECTED" : "NOT_DETECTED",
        platformSupported: support.supported,
        automationInterface: support.automationInterface,
        backendConfigured: Boolean(backendSpec(application)),
        liveConnectivityVerified: false,
      };
    }),
  };
}

function parseExecutionPlanArgs(args: Record<string, unknown>): { workload: WorkloadSpec; profile?: ExecutionProfileName } | null {
  const allowed = new Set([
    "kind", "profile", "codec", "codecComplexity", "mediaResolution",
    "timelineComplexity", "priority", "targetApplication", "estimatedMemoryMB",
  ]);
  if (Object.keys(args).some(key => !allowed.has(key))) return null;
  if (typeof args.kind !== "string" || !(workloadKinds as readonly string[]).includes(args.kind)) return null;

  let profile: ExecutionProfileName | undefined;
  if (args.profile !== undefined) {
    if (typeof args.profile !== "string" || !(selectableProfiles as readonly string[]).includes(args.profile)) return null;
    profile = args.profile as ExecutionProfileName;
  }

  const workload: WorkloadSpec = { kind: args.kind as WorkloadKind };

  if (args.codec !== undefined) {
    if (typeof args.codec !== "string" || !(ALL_HARDWARE_CODECS as readonly string[]).includes(args.codec)) return null;
    workload.codec = args.codec as HardwareCodec;
  }
  if (args.codecComplexity !== undefined) {
    if (typeof args.codecComplexity !== "string" || !(codecComplexities as readonly string[]).includes(args.codecComplexity)) return null;
    workload.codecComplexity = args.codecComplexity as CodecComplexity;
  }
  if (args.priority !== undefined) {
    if (typeof args.priority !== "string" || !(jobPriorities as readonly string[]).includes(args.priority)) return null;
    workload.priority = args.priority as JobPriority;
  }
  if (args.targetApplication !== undefined) {
    if (args.targetApplication !== "premiere" && args.targetApplication !== "resolve") return null;
    workload.targetApplication = args.targetApplication;
  }
  if (args.estimatedMemoryMB !== undefined) {
    if (typeof args.estimatedMemoryMB !== "number" || !Number.isFinite(args.estimatedMemoryMB) ||
        args.estimatedMemoryMB < 0 || args.estimatedMemoryMB > 1048576) return null;
    workload.estimatedMemoryMB = args.estimatedMemoryMB;
  }
  if (args.mediaResolution !== undefined) {
    const res = args.mediaResolution;
    if (!res || typeof res !== "object" || Array.isArray(res)) return null;
    const obj = res as Record<string, unknown>;
    if (Object.keys(obj).length !== 2 ||
        typeof obj.width !== "number" || !Number.isInteger(obj.width) || obj.width < 1 || obj.width > 65536 ||
        typeof obj.height !== "number" || !Number.isInteger(obj.height) || obj.height < 1 || obj.height > 65536) {
      return null;
    }
    workload.mediaResolution = { width: obj.width, height: obj.height };
  }
  if (args.timelineComplexity !== undefined) {
    const tc = args.timelineComplexity;
    if (!tc || typeof tc !== "object" || Array.isArray(tc)) return null;
    const obj = tc as Record<string, unknown>;
    if (Object.keys(obj).length !== 3 ||
        typeof obj.trackCount !== "number" || !Number.isInteger(obj.trackCount) || obj.trackCount < 0 || obj.trackCount > 10000 ||
        typeof obj.clipCount !== "number" || !Number.isInteger(obj.clipCount) || obj.clipCount < 0 || obj.clipCount > 1000000 ||
        typeof obj.effectCount !== "number" || !Number.isInteger(obj.effectCount) || obj.effectCount < 0 || obj.effectCount > 1000000) {
      return null;
    }
    workload.timelineComplexity = {
      trackCount: obj.trackCount,
      clipCount: obj.clipCount,
      effectCount: obj.effectCount,
    };
  }

  return { workload, profile };
}

const proxyTools = [
  {
    name: "bridge_search_tools", description: "Find approved backend tools and their original schemas.",
    inputSchema: { type: "object" as const, properties: { query: { type: "string", maxLength: 160 }, offset: { type: "integer", minimum: 0, maximum: 200 } }, required: ["query"], additionalProperties: false },
  },
  {
    name: "bridge_call_tool", description: "Invoke a tool with an exact operator-approved argument object.",
    inputSchema: { type: "object" as const, properties: { name: { type: "string" }, arguments: { type: "object" } }, required: ["name", "arguments"], additionalProperties: false },
  },
];

async function serve() {
  const backends = new Backends();
  const server = new Server({ name: "universal-video-mcp", version: packageVersion() }, { capabilities: { tools: {} } });
  server.setRequestHandler(ListToolsRequestSchema, async (_, { signal }) => {
    const dynamic = await availableDynamicTools();
    try {
      const adapter = getPlatformAdapter();
      const premiereActive = Boolean(backendSpec("premiere")) &&
        (adapter.nativeEditorSupport("premiere").supported || Boolean(process.env.UVMC_PREMIERE_ENTRY));
      return {
        tools: [
          ...builtinTools,
          ...dynamic,
          ...(premiereActive ? await backends.discover(signal) : []),
          ...(backends.hasCatalog() ? proxyTools : []),
          ...await backends.direct(signal),
        ],
      };
    } catch {
      return { tools: [...builtinTools, ...dynamic] };
    }
  });
  server.setRequestHandler(CallToolRequestSchema, async ({ params }, { signal }) => {
    try {
      return await callTool(params, signal);
    } catch {
      return failure("REQUEST_FAILED", "The gateway could not complete the request.");
    }
  });

  async function callTool(params: { name: string; arguments?: Record<string, unknown> }, signal: AbortSignal) {
    if (backends.hasCatalog() && params.name === "bridge_search_tools") {
      const args = params.arguments ?? {};
      const offset = Object.hasOwn(args, "offset") ? args.offset : 0;
      if (typeof args.query !== "string" || args.query.length > 160 || typeof offset !== "number" ||
          !Number.isInteger(offset) || offset < 0 || offset > 200 ||
          Object.keys(args).some(key => key !== "query" && key !== "offset")) {
        return failure("INVALID_ARGUMENTS", "Provide a query of up to 160 characters and an optional offset from 0 to 200.");
      }
      const result = await backends.search(args.query, offset, signal);
      return { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result };
    }
    if (backends.hasCatalog() && params.name === "bridge_call_tool") {
      const args = params.arguments ?? {};
      if (typeof args.name !== "string" || !args.arguments || typeof args.arguments !== "object" ||
          Array.isArray(args.arguments) || Object.keys(args).length !== 2) {
        return failure("INVALID_ARGUMENTS", "Provide a tool name and argument object.");
      }
      return backends.dispatchApproved(args.name, args.arguments as Record<string, unknown>, signal);
    }
    if (backends.hasCatalog() && backends.hasDirect(params.name)) {
      return backends.dispatchApproved(params.name, params.arguments ?? {}, signal);
    }
    if (params.name === hardwareProfileTool.name) {
      const args = params.arguments ?? {};
      if (Object.keys(args).some(key => key !== "profile")) {
        return failure("INVALID_ARGUMENTS", "Only an optional profile name is accepted.");
      }
      if (args.profile !== undefined &&
          (typeof args.profile !== "string" || !(selectableProfiles as readonly string[]).includes(args.profile))) {
        return failure("INVALID_ARGUMENTS", "Provide a supported execution profile name.");
      }
      const capability = await discoverHardwareCapabilities({ skipEditorDiscovery: true });
      const executionProfile = args.profile
        ? resolveExecutionProfile(args.profile as string, undefined, capability)
        : loadExecutionProfileFromEnv(process.env, capability);
      const result = { capability, executionProfile };
      return { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result };
    }
    if (params.name === executionPlanTool.name) {
      const parsed = parseExecutionPlanArgs(params.arguments ?? {});
      if (!parsed) {
        return failure("INVALID_ARGUMENTS", "Provide a valid workload specification for execution planning.");
      }
      const capability = await discoverHardwareCapabilities({ skipEditorDiscovery: true });
      const executionProfile = parsed.profile
        ? resolveExecutionProfile(parsed.profile, undefined, capability)
        : loadExecutionProfileFromEnv(process.env, capability);
      const plan = planWorkload(parsed.workload, capability, executionProfile);
      const result = { plan, executionProfile: executionProfile.name };
      return { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result };
    }
    if (params.name === capabilitiesTool.name) {
      if (Object.keys(params.arguments ?? {}).length) return failure("INVALID_ARGUMENTS", "This tool accepts no arguments.");
      const result = await inspectEnvironmentCapabilities();
      return { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result };
    }
    if (params.name === ffmpegProbeTool.name) {
      if (Object.keys(params.arguments ?? {}).length) return failure("INVALID_ARGUMENTS", "This tool accepts no arguments.");
      const result = await verifyFfmpeg();
      if (!result.installed) return failure("UNSUPPORTED_CAPABILITY", "Optional FFmpeg/FFprobe is not installed.");
      return { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result };
    }
    if (params.name !== diagnostics.name && !publicTools.some(tool => tool.name === params.name)) {
      if (!params.name.startsWith("premiere_") && Object.keys(params.arguments ?? {}).length) {
        return failure("INVALID_ARGUMENTS", "This operation accepts no arguments.");
      }
      return backends.invokeDiscovered(params.name, params.arguments ?? {}, signal);
    }
    if (Object.keys(params.arguments ?? {}).length) return failure("INVALID_ARGUMENTS", "This tool accepts no arguments.");
    if (params.name === diagnostics.name) {
      const result = await report();
      return { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result };
    }
    return backends.invoke(params.name, signal);
  }
  server.onclose = () => { void backends.close(); };
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => { void server.close().then(() => backends.close()); });
  }
  await server.connect(new StdioServerTransport());
}

function registrationSummary(client: { changed: boolean; registered: boolean; backup?: string }) {
  return { changed: client.changed, registered: client.registered, backupCreated: Boolean(client.backup) };
}

function isClient(value: string): value is JsonClient | "codex" {
  return ["antigravity", "claude-code", "gemini", "codex"].includes(value);
}

function manageClient(client: JsonClient | "codex", operation: "setup" | "repair" | "uninstall") {
  return client === "codex" ? manageCodex(operation) : manageJsonClient(client, operation);
}

function parseOptionalProfileFlag(rawArgs: string[]): { profileName?: ExecutionProfileName; rest: string[] } | null {
  if (rawArgs.length >= 2 && rawArgs[0] === "--profile") {
    if (!isExecutionProfileName(rawArgs[1])) return null;
    return { profileName: rawArgs[1], rest: rawArgs.slice(2) };
  }
  return { rest: rawArgs };
}

function packageVersion(): string {
  try {
    const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version?: string };
    return typeof pkg.version === "string" && pkg.version ? pkg.version : "0.2.0-experimental.0";
  } catch {
    return "0.2.0-experimental.0";
  }
}

const helpText = [
  "universal-video-mcp - Hardware-agnostic, model-agnostic MCP gateway for video editing",
  "",
  "Usage:",
  "  universal-video-mcp [serve]                                      Start STDIO MCP server",
  "  universal-video-mcp --version | -v                               Print package version",
  "  universal-video-mcp --help | -h                                  Show this help text",
  "  universal-video-mcp doctor | status | list-applications          Run sanitized local diagnostics",
  "  universal-video-mcp hardware [--profile <name>]                  Inspect hardware capabilities and profile",
  "  universal-video-mcp benchmark [--profile <name>] [--output <f> --confirm]",
  "  universal-video-mcp certify --status                             Show editor certification readiness",
  "  universal-video-mcp certify --editor premiere|resolve [--output <dir> --confirm]",
  "  universal-video-mcp components [list]                            Show core vs optional component status",
  "  universal-video-mcp components install ffmpeg [--variant lgpl|gpl] [--archive <file>] [--sha256 <hex>] [--force]",
  "  universal-video-mcp components verify ffmpeg                     Verify FFmpeg/FFprobe capabilities",
  "  universal-video-mcp components remove ffmpeg                     Remove managed FFmpeg binaries",
  "  universal-video-mcp diagnostics-preview                          Print sanitized diagnostics report",
  "  universal-video-mcp diagnostics-export --output <file> --confirm Export diagnostics to a new local file",
  "  universal-video-mcp setup|repair [--archives <dir>] [--client codex|antigravity|claude-code|gemini]",
  "  universal-video-mcp uninstall [--client codex|antigravity|claude-code|gemini]",
  "  universal-video-mcp rollback --client antigravity|claude-code|gemini --backup <file>",
  "",
  "Profiles: adaptive (default), eco, balanced, performance, quality, cpu-only",
].join("\n");

const [command = "serve", ...args] = process.argv.slice(2);
if ((command === "--version" || command === "-v") && args.length === 0) {
  console.log(packageVersion());
} else if ((command === "--help" || command === "-h") && args.length === 0) {
  console.log(helpText);
} else if (command === "certify" && args.length === 1 && args[0] === "--status") {
  try {
    console.log(JSON.stringify(await certifyStatus(), null, 2));
  } catch {
    reportFailure("CERTIFY_STATUS_FAILED", "Certification readiness check did not complete.");
  }
} else if (command === "certify" && args[0] === "--editor" && (args[1] === "premiere" || args[1] === "resolve") &&
    (args.length === 2 || (args.length === 5 && args[2] === "--output" && args[4] === "--confirm"))) {
  try {
    const editor = args[1];
    const certReport = await runExternalCertification(editor);
    if (args.length === 5) {
      const outDir = resolve(args[3]);
      if (/^[\\/]{2}/.test(outDir)) throw new Error("Local directory required.");
      await mkdir(outDir, { recursive: true, mode: 0o700 });
      const jsonPath = join(outDir, `certification-${editor}.json`);
      const mdPath = join(outDir, `certification-${editor}.md`);
      await writeFile(jsonPath, JSON.stringify(certReport, null, 2) + "\n", { flag: "wx", mode: 0o600 });
      await writeFile(mdPath, renderCertificationMarkdown(certReport), { flag: "wx", mode: 0o600 });
      console.log(JSON.stringify({ exported: true, editor, overallStatus: certReport.overallStatus }));
    } else {
      console.log(JSON.stringify(certReport, null, 2));
    }
  } catch {
    reportFailure("CERTIFY_FAILED", "External certification harness did not complete.");
  }
} else if (command === "components" && (args.length === 0 || (args.length === 1 && args[0] === "list"))) {
  try {
    console.log(JSON.stringify(await listManagedComponents(), null, 2));
  } catch {
    reportFailure("COMPONENTS_LIST_FAILED", "Could not inspect managed components.");
  }
} else if (command === "components" && args[0] === "verify" && args[1] === "ffmpeg" && args.length === 2) {
  try {
    const result = await verifyFfmpeg();
    console.log(JSON.stringify(result, null, 2));
    if (!result.installed) process.exitCode = 1;
  } catch {
    reportFailure("FFMPEG_VERIFY_FAILED", "FFmpeg verification did not complete.");
  }
} else if (command === "components" && args[0] === "remove" && args[1] === "ffmpeg" && args.length === 2) {
  try {
    console.log(JSON.stringify(await removeFfmpeg(), null, 2));
  } catch {
    reportFailure("FFMPEG_REMOVE_FAILED", "Managed FFmpeg removal did not complete.");
  }
} else if (command === "components" && args[0] === "install" && args[1] === "ffmpeg") {
  let variant: FfmpegVariant | undefined;
  let archivePath: string | undefined;
  let expectedSha256: string | undefined;
  let force = false;
  let valid = true;
  for (let i = 2; i < args.length; i++) {
    const flag = args[i];
    if (flag === "--force") {
      force = true;
    } else if (flag === "--variant" && (args[i + 1] === "lgpl" || args[i + 1] === "gpl")) {
      variant = args[++i] as FfmpegVariant;
    } else if (flag === "--archive" && args[i + 1]) {
      archivePath = args[++i];
    } else if (flag === "--sha256" && args[i + 1]) {
      expectedSha256 = args[++i];
    } else {
      valid = false;
      break;
    }
  }
  if (!valid) {
    reportFailure("INVALID_ARGUMENTS", "Usage: universal-video-mcp components install ffmpeg [--variant lgpl|gpl] [--archive <file>] [--sha256 <hex>] [--force]");
  } else {
    try {
      console.log(JSON.stringify(await installFfmpeg({ variant, archivePath, expectedSha256, force }), null, 2));
    } catch {
      reportFailure("FFMPEG_INSTALL_FAILED", "Optional FFmpeg installation did not complete.");
    }
  }
} else if (command === "hardware") {
  const parsed = parseOptionalProfileFlag(args);
  if (!parsed || parsed.rest.length !== 0) {
    reportFailure("INVALID_ARGUMENTS", "Usage: universal-video-mcp hardware [--profile <name>]");
  } else {
    try {
      const capability = await discoverHardwareCapabilities();
      const executionProfile = parsed.profileName
        ? resolveExecutionProfile(parsed.profileName, undefined, capability)
        : loadExecutionProfileFromEnv(process.env, capability);
      console.log(JSON.stringify({ capability, executionProfile }, null, 2));
    } catch {
      reportFailure("HARDWARE_DISCOVERY_FAILED", "Local hardware discovery did not complete.");
    }
  }
} else if (command === "benchmark") {
  const parsed = parseOptionalProfileFlag(args);
  const validOutput = parsed && parsed.rest.length === 3 && parsed.rest[0] === "--output" && parsed.rest[2] === "--confirm";
  if (!parsed || (parsed.rest.length !== 0 && !validOutput)) {
    reportFailure("INVALID_ARGUMENTS", "Usage: universal-video-mcp benchmark [--profile <name>] [--output <new-file> --confirm]");
  } else {
    try {
      const reportData = await runBenchmarks({ profileName: parsed.profileName });
      if (validOutput) {
        const destination = resolve(parsed.rest[1]);
        if (/^[\\/]{2}/.test(destination)) throw new Error("Local file required.");
        await writeFile(destination, JSON.stringify(reportData, null, 2) + "\n", { flag: "wx", mode: 0o600 });
        console.log(JSON.stringify({ exported: true }));
      } else {
        console.log(JSON.stringify(reportData, null, 2));
      }
    } catch {
      reportFailure("BENCHMARK_FAILED", "Local benchmark execution did not complete.");
    }
  }
} else if (command === "diagnostics-preview" && args.length === 0) {
  try { console.log(JSON.stringify(await report(), null, 2)); } catch { reportFailure("DIAGNOSTIC_FAILED", "Local diagnostics did not complete."); }
} else if (command === "diagnostics-export" && args.length === 3 && args[0] === "--output" && args[2] === "--confirm") {
  try {
    const destination = resolve(args[1]);
    if (/^[\\/]{2}/.test(destination)) throw new Error("Local file required.");
    await writeFile(destination, JSON.stringify(await report(), null, 2) + "\n", { flag: "wx", mode: 0o600 });
    console.log(JSON.stringify({ exported: true }));
  } catch {
    reportFailure("DIAGNOSTIC_EXPORT_FAILED", "The local diagnostic export did not complete.");
  }
} else if (command === "rollback" && args.length === 4 && args[0] === "--client" &&
    isClient(args[1]) && args[1] !== "codex" && args[2] === "--backup") {
  try {
    const client = await manageJsonClient(args[1], "rollback", args[3]);
    console.log(JSON.stringify({ client: registrationSummary(client) }, null, 2));
  } catch {
    reportFailure("CLIENT_ROLLBACK_FAILED", "Client rollback did not complete.");
  }
} else if ((command === "setup" || command === "repair") &&
    args.length === 4 && args[0] === "--archives" && args[2] === "--client" &&
    isClient(args[3])) {
  try {
    const backends = await manageBackends(command, args[1]);
    const client = await manageClient(args[3], command);
    console.log(JSON.stringify({ backends, client: registrationSummary(client), ...await report() }, null, 2));
  } catch {
    reportFailure("COMBINED_SETUP_FAILED", "Combined setup did not complete.");
  }
} else if (command === "setup" && args.length === 0) {
  try {
    const adapter = getPlatformAdapter();
    await mkdir(adapter.managedHomeDir(), { recursive: true, mode: 0o700 });
    const downloads = join(homedir(), "Downloads");
    const hasResolveZip = existsSync(join(downloads, "davinci-resolve-mcp-main.zip"));
    const needsPremiere = adapter.nativeEditorSupport("premiere").supported;
    const hasPremiereZip = !needsPremiere || existsSync(join(downloads, "Adobe_Premiere_Pro_MCP-main.zip"));
    if (hasResolveZip && hasPremiereZip) {
      const backends = await manageBackends("setup");
      console.log(JSON.stringify({ mode: "editor-connected", status: "READY", backends, ...await report() }, null, 2));
    } else {
      const capabilities = await inspectEnvironmentCapabilities();
      console.log(JSON.stringify({
        mode: capabilities.ffmpegAvailable ? "media-enabled" : "standalone",
        status: "READY_STANDALONE",
        backends: {
          installed: false,
          changed: false,
          reason: "Optional editor archives not present; standalone core gateway, hardware discovery, scheduler, and optional FFmpeg capabilities are operational.",
        },
        ...await report(),
      }, null, 2));
    }
  } catch {
    reportFailure("BACKEND_MANAGEMENT_FAILED", "Backend management did not complete.");
  }
} else if ((command === "setup" || command === "repair" || command === "uninstall") &&
    (args.length === 0 || (args.length === 2 && args[0] === "--archives" && command !== "uninstall"))) {
  try {
    const backends = await manageBackends(command, args[1]);
    console.log(JSON.stringify({ backends, ...(command === "uninstall" ? {} : await report()) }, null, 2));
  } catch {
    reportFailure("BACKEND_MANAGEMENT_FAILED", "Backend management did not complete.");
  }
} else if ((command === "setup" || command === "repair" || command === "uninstall") &&
    args.length === 2 && args[0] === "--client" && isClient(args[1])) {
  try {
    const client = await manageClient(args[1], command);
    console.log(JSON.stringify({ client: registrationSummary(client), ...(command === "uninstall" ? {} : await report()) }, null, 2));
  } catch {
    reportFailure("CLIENT_REGISTRATION_FAILED", "Client registration did not complete.");
  }
} else if (["doctor", "status", "list-applications"].includes(command) && args.length === 0) {
  try { console.log(JSON.stringify(await report(), null, 2)); } catch { reportFailure("DIAGNOSTIC_FAILED", "Local diagnostics did not complete."); }
} else if (command === "serve" && args.length === 0) {
  try { await serve(); } catch { reportFailure("GATEWAY_START_FAILED", "The gateway could not start."); }
} else {
  console.error("Usage: universal-video-mcp [serve|setup|doctor|status|list-applications|hardware|benchmark|repair|uninstall] [--archives directory] [--client codex|antigravity|claude-code|gemini] [--profile adaptive|eco|balanced|performance|quality|cpu-only]");
  console.error("       universal-video-mcp rollback --client antigravity|claude-code|gemini --backup <file>");
  process.exitCode = 2;
}
