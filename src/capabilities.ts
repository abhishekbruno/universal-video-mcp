import { backendSpec } from "./backends.js";
import { connectorDiagnostics } from "./connectors.js";
import { detectFfmpegInstallations } from "./ffmpeg-manager.js";
import { getPlatformAdapter } from "./platform.js";

export type SubsystemId =
  | "core-gateway"
  | "hardware-discovery"
  | "execution-scheduler"
  | "ffmpeg-media-engine"
  | "premiere-connector"
  | "resolve-connector";

export type SubsystemStatus = {
  id: SubsystemId;
  name: string;
  availability: "always" | "optional" | "conditional";
  active: boolean;
  reason: string;
  guidance?: string;
};

export type EnvironmentCapabilities = {
  mode: "standalone" | "media-enabled" | "editor-connected" | "full";
  subsystems: SubsystemStatus[];
  exposedEditors: {
    premiere: boolean;
    resolve: boolean;
  };
  ffmpegAvailable: boolean;
  guidance: string[];
};

export async function inspectEnvironmentCapabilities(
  env: NodeJS.ProcessEnv = process.env,
): Promise<EnvironmentCapabilities> {
  const adapter = getPlatformAdapter();
  const [ffmpeg, connectors] = await Promise.all([
    detectFfmpegInstallations(env),
    Promise.resolve(connectorDiagnostics(env)),
  ]);

  const premiereSupported = adapter.nativeEditorSupport("premiere").supported;
  const resolveSupported = adapter.nativeEditorSupport("resolve").supported;
  const premiereConfigured = Boolean(backendSpec("premiere"));
  const resolveConfigured = Boolean(backendSpec("resolve"));

  const premiereActive = premiereConfigured &&
    (premiereSupported || Boolean(env.UVMC_PREMIERE_ENTRY));
  const resolveActive = resolveSupported && resolveConfigured;

  const subsystems: SubsystemStatus[] = [
    {
      id: "core-gateway",
      name: "Core Gateway",
      availability: "always",
      active: true,
      reason: "Hardware-agnostic and editor-independent STDIO MCP gateway is active.",
    },
    {
      id: "hardware-discovery",
      name: "Hardware Discovery",
      availability: "always",
      active: true,
      reason: "Sanitized runtime capability discovery is active.",
    },
    {
      id: "execution-scheduler",
      name: "Execution Scheduler",
      availability: "always",
      active: true,
      reason: "Adaptive resource-aware scheduling and CPU fallback are active.",
    },
    {
      id: "ffmpeg-media-engine",
      name: "FFmpeg Media Engine",
      availability: "optional",
      active: ffmpeg.found,
      reason: ffmpeg.found
        ? `Optional FFmpeg/FFprobe detected (${ffmpeg.source}).`
        : "Optional FFmpeg/FFprobe binaries are not installed.",
      ...(!ffmpeg.found
        ? { guidance: "Install optionally with: universal-video-mcp components install ffmpeg --variant lgpl" }
        : {}),
    },
    {
      id: "premiere-connector",
      name: "Premiere Connector",
      availability: "conditional",
      active: premiereActive,
      reason: !premiereSupported
        ? (adapter.nativeEditorSupport("premiere").reason ?? "Unsupported on this operating system.")
        : premiereConfigured
          ? (connectors.premiere.stagedCep || connectors.premiere.stagedUxp
              ? "Premiere backend configured and connector assets staged; live host verification still required."
              : "Premiere backend configured; connector activation inside Premiere Pro is still required.")
          : "Premiere Pro backend is not configured; unavailable operations remain hidden.",
      ...(!premiereActive && premiereSupported
        ? { guidance: "Configure pinned archives with: universal-video-mcp setup --archives <dir> (optional)" }
        : {}),
    },
    {
      id: "resolve-connector",
      name: "Resolve Connector",
      availability: "conditional",
      active: resolveActive,
      reason: !resolveSupported
        ? (adapter.nativeEditorSupport("resolve").reason ?? "Unsupported on this operating system.")
        : resolveConfigured
          ? (connectors.resolve.scriptApi && connectors.resolve.scriptLibrary
              ? "Resolve backend configured and scripting API files detected; live Resolve Studio verification still required."
              : "Resolve backend configured; Resolve Studio scripting API files were not detected.")
          : "DaVinci Resolve backend is not configured; unavailable operations remain hidden.",
      ...(!resolveActive && resolveSupported
        ? { guidance: "Configure pinned archives with: universal-video-mcp setup --archives <dir> (optional)" }
        : {}),
    },
  ];

  const guidance = subsystems
    .map(item => item.guidance)
    .filter((msg): msg is string => Boolean(msg));

  const anyEditor = premiereActive || resolveActive;
  const mode: EnvironmentCapabilities["mode"] = anyEditor && ffmpeg.found
    ? "full"
    : anyEditor
      ? "editor-connected"
      : ffmpeg.found
        ? "media-enabled"
        : "standalone";

  return {
    mode,
    subsystems,
    exposedEditors: {
      premiere: premiereActive,
      resolve: resolveActive,
    },
    ffmpegAvailable: ffmpeg.found,
    guidance,
  };
}

export function stableCapabilitySummary(env: NodeJS.ProcessEnv = process.env) {
  const adapter = getPlatformAdapter();
  const premiereActive = Boolean(backendSpec("premiere")) &&
    (adapter.nativeEditorSupport("premiere").supported || Boolean(env.UVMC_PREMIERE_ENTRY));
  const resolveActive = adapter.nativeEditorSupport("resolve").supported && Boolean(backendSpec("resolve"));
  return {
    coreGateway: true,
    hardwareDiscovery: true,
    executionScheduler: true,
    premiereConnectorConfigured: premiereActive,
    resolveConnectorConfigured: resolveActive,
  };
}
