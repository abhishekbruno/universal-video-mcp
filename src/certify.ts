import { Backends, backendSpec, type Application } from "./backends.js";
import { connectorDiagnostics } from "./connectors.js";
import { discoverApplications } from "./discovery.js";
import { detectFfmpegInstallations } from "./ffmpeg-manager.js";
import { getPlatformAdapter } from "./platform.js";

export type CertificationStepId =
  | "application_discovery"
  | "native_connection"
  | "project_creation"
  | "media_import"
  | "timeline_creation"
  | "clip_insertion"
  | "trimming"
  | "transitions"
  | "audio_adjustments"
  | "project_saving"
  | "export"
  | "independent_output_verification";

export const CERTIFICATION_STEPS: readonly CertificationStepId[] = [
  "application_discovery",
  "native_connection",
  "project_creation",
  "media_import",
  "timeline_creation",
  "clip_insertion",
  "trimming",
  "transitions",
  "audio_adjustments",
  "project_saving",
  "export",
  "independent_output_verification",
] as const;

export type CertificationStepResult = {
  id: CertificationStepId;
  status: "PASS" | "FAIL" | "BLOCKED" | "PENDING_LIVE_GRANT";
  detail: string;
};

export type CertificationReport = {
  schemaVersion: "1.0";
  recordedAt: string;
  editor: Application;
  verificationMode: "EXTERNAL_LIVE_HARNESS";
  overallStatus: "PASS" | "PARTIAL" | "BLOCKED" | "UNSUPPORTED";
  environment: {
    os: string;
    architecture: string;
    nodeVersion: string;
    platformSupported: boolean;
    automationInterface: string;
    applicationDetected: boolean;
    candidateCount: number;
    backendConfigured: boolean;
    connectorReady: boolean;
    ffmpegAvailable: boolean;
  };
  steps: CertificationStepResult[];
  nextSteps: string[];
  privacy: {
    pathsOmitted: true;
    identifiersOmitted: true;
    autoTransmitted: false;
  };
};

export async function certifyStatus(env: NodeJS.ProcessEnv = process.env) {
  const adapter = getPlatformAdapter();
  const [discovery, ffmpeg] = await Promise.all([
    discoverApplications(env),
    detectFfmpegInstallations(env),
  ]);
  const connectors = connectorDiagnostics(env);

  const editors = (["premiere", "resolve"] as const).map(editor => {
    const support = adapter.nativeEditorSupport(editor);
    const entry = discovery.applications.find(item => item.application === editor);
    const detected = Boolean(entry && entry.candidates.length > 0);
    const configured = Boolean(backendSpec(editor));
    const connectorReady = editor === "premiere"
      ? Boolean(connectors.premiere.stagedCep || connectors.premiere.stagedUxp)
      : Boolean(connectors.resolve.scriptApi && connectors.resolve.scriptLibrary);
    return {
      editor,
      platformSupported: support.supported,
      automationInterface: support.automationInterface,
      detected,
      candidateCount: entry?.candidates.length ?? 0,
      backendConfigured: configured,
      connectorReady,
      liveCertificationStatus: !support.supported
        ? "UNSUPPORTED"
        : detected && configured && connectorReady
          ? "READY_TO_CERTIFY"
          : "BLOCKED",
      command: `universal-video-mcp certify --editor ${editor}`,
    };
  });

  return {
    schemaVersion: "1.0",
    platform: { os: adapter.os, architecture: process.arch, nodeVersion: process.version },
    ffmpegAvailable: ffmpeg.found,
    externalReportsReceived: 0,
    editors,
    privacy: {
      pathsOmitted: true,
      identifiersOmitted: true,
      autoTransmitted: false,
    },
  };
}

export async function runExternalCertification(
  editor: Application,
  options: { env?: NodeJS.ProcessEnv } = {},
): Promise<CertificationReport> {
  const env = options.env ?? process.env;
  const adapter = getPlatformAdapter();
  const support = adapter.nativeEditorSupport(editor);
  const [discovery, ffmpeg] = await Promise.all([
    discoverApplications(env),
    detectFfmpegInstallations(env),
  ]);
  const connectors = connectorDiagnostics(env);
  const entry = discovery.applications.find(item => item.application === editor);
  const candidateCount = entry?.candidates.length ?? 0;
  const applicationDetected = candidateCount > 0;
  const backendConfigured = Boolean(backendSpec(editor));
  const connectorReady = editor === "premiere"
    ? Boolean(connectors.premiere.stagedCep || connectors.premiere.stagedUxp)
    : Boolean(connectors.resolve.scriptApi && connectors.resolve.scriptLibrary);

  const steps: CertificationStepResult[] = [];
  const nextSteps: string[] = [];

  if (!support.supported) {
    for (const id of CERTIFICATION_STEPS) {
      steps.push({
        id,
        status: "BLOCKED",
        detail: support.reason ?? `${editor} is unsupported on ${adapter.os}.`,
      });
    }
    return {
      schemaVersion: "1.0",
      recordedAt: new Date().toISOString(),
      editor,
      verificationMode: "EXTERNAL_LIVE_HARNESS",
      overallStatus: "UNSUPPORTED",
      environment: {
        os: adapter.os,
        architecture: process.arch,
        nodeVersion: process.version,
        platformSupported: false,
        automationInterface: support.automationInterface,
        applicationDetected: false,
        candidateCount: 0,
        backendConfigured,
        connectorReady: false,
        ffmpegAvailable: ffmpeg.found,
      },
      steps,
      nextSteps: [`Run certification on an operating system supported by ${editor}.`],
      privacy: { pathsOmitted: true, identifiersOmitted: true, autoTransmitted: false },
    };
  }

  // Step 1: application discovery
  if (applicationDetected) {
    steps.push({
      id: "application_discovery",
      status: "PASS",
      detail: `Detected ${candidateCount} local installation candidate(s) (paths omitted).`,
    });
  } else {
    steps.push({
      id: "application_discovery",
      status: "BLOCKED",
      detail: `${editor} executable was not detected in standard paths, registry, or running processes.`,
    });
    nextSteps.push(
      `Install ${editor === "premiere" ? "Adobe Premiere Pro" : "DaVinci Resolve Studio"} or set the operator executable override.`,
    );
  }

  // Step 2: native connection (never uses mocks!)
  let connectionResult: CertificationStepResult;
  if (!applicationDetected || !backendConfigured || !connectorReady) {
    const reasons: string[] = [];
    if (!applicationDetected) reasons.push("editor not detected");
    if (!backendConfigured) reasons.push("managed backend not configured");
    if (!connectorReady) reasons.push(editor === "premiere" ? "CEP/UXP connector not staged" : "scripting API/library missing");
    connectionResult = {
      id: "native_connection",
      status: "BLOCKED",
      detail: `Live connection skipped (${reasons.join(", ")}).`,
    };
    if (!backendConfigured) {
      nextSteps.push("Run: universal-video-mcp setup --archives <pinned-archives-dir>");
    }
    if (!connectorReady && editor === "resolve") {
      nextSteps.push("Install DaVinci Resolve Studio with external scripting enabled (DaVinciResolveScript.py + fusionscript).");
    }
    if (!connectorReady && editor === "premiere") {
      nextSteps.push("Install/approve the Premiere Pro CEP or UXP connector inside Premiere Pro.");
    }
  } else {
    const backends = new Backends();
    try {
      const probe = await backends.invoke(`${editor}_get_active_project`);
      const code = (probe.structuredContent as { code?: string } | undefined)?.code;
      if (!probe.isError && code === "BACKEND_REPORTED_SUCCESS") {
        connectionResult = {
          id: "native_connection",
          status: "PASS",
          detail: "Live editor backend responded successfully under an approved project grant.",
        };
      } else if (code === "PERMISSION_DENIED" || code === "PROJECT_MISMATCH") {
        connectionResult = {
          id: "native_connection",
          status: "PENDING_LIVE_GRANT",
          detail: `Live probe stopped safely (${code}). Configure an operator grant for a disposable test project.`,
        };
        nextSteps.push("Configure UVMC_EDIT_POLICY for a disposable test project and re-run certify.");
      } else {
        connectionResult = {
          id: "native_connection",
          status: "FAIL",
          detail: `Live connection probe returned ${code ?? "ERROR"}.`,
        };
      }
    } finally {
      await backends.close();
    }
  }
  steps.push(connectionResult);

  // Steps 3-12 require a live granted editor session on a disposable project.
  const downstreamStatus: CertificationStepResult["status"] =
    connectionResult.status === "PASS" ? "PENDING_LIVE_GRANT" : "BLOCKED";
  const downstreamDetail = connectionResult.status === "PASS"
    ? "Requires interactive operator approval of disposable-project write grants for end-to-end verification."
    : "Blocked by earlier discovery or native connection gate.";

  for (const id of CERTIFICATION_STEPS.slice(2)) {
    steps.push({
      id,
      status: id === "independent_output_verification" && !ffmpeg.found && connectionResult.status === "PASS"
        ? "BLOCKED"
        : downstreamStatus,
      detail: id === "independent_output_verification" && !ffmpeg.found
        ? "Optional FFmpeg/FFprobe is recommended for independent output verification (universal-video-mcp components install ffmpeg)."
        : downstreamDetail,
    });
  }

  if (!ffmpeg.found) {
    nextSteps.push("Optionally install FFmpeg for independent export verification: universal-video-mcp components install ffmpeg --variant lgpl");
  }

  const passedCount = steps.filter(s => s.status === "PASS").length;
  const overallStatus: CertificationReport["overallStatus"] =
    passedCount === CERTIFICATION_STEPS.length
      ? "PASS"
      : passedCount > 0
        ? "PARTIAL"
        : "BLOCKED";

  return {
    schemaVersion: "1.0",
    recordedAt: new Date().toISOString(),
    editor,
    verificationMode: "EXTERNAL_LIVE_HARNESS",
    overallStatus,
    environment: {
      os: adapter.os,
      architecture: process.arch,
      nodeVersion: process.version,
      platformSupported: true,
      automationInterface: support.automationInterface,
      applicationDetected,
      candidateCount,
      backendConfigured,
      connectorReady,
      ffmpegAvailable: ffmpeg.found,
    },
    steps,
    nextSteps,
    privacy: {
      pathsOmitted: true,
      identifiersOmitted: true,
      autoTransmitted: false,
    },
  };
}

export function renderCertificationMarkdown(report: CertificationReport): string {
  const lines = [
    `# External Certification Report — ${report.editor}`,
    "",
    `- **Recorded at**: \`${report.recordedAt}\``,
    `- **Overall status**: **${report.overallStatus}**`,
    `- **Platform**: \`${report.environment.os}\` (\`${report.environment.architecture}\`, Node \`${report.environment.nodeVersion}\`)`,
    `- **Platform supported**: \`${report.environment.platformSupported}\``,
    `- **Automation interface**: \`${report.environment.automationInterface}\``,
    `- **Application detected**: \`${report.environment.applicationDetected}\` (candidates: \`${report.environment.candidateCount}\`)`,
    `- **Backend configured**: \`${report.environment.backendConfigured}\``,
    `- **Connector ready**: \`${report.environment.connectorReady}\``,
    `- **FFmpeg available**: \`${report.environment.ffmpegAvailable}\``,
    `- **Privacy**: paths omitted, identifiers omitted, auto-transmission disabled`,
    "",
    "## Step Results",
    "",
    "| Step | Status | Detail |",
    "|---|---|---|",
    ...report.steps.map(step => `| \`${step.id}\` | **${step.status}** | ${step.detail} |`),
    "",
  ];
  if (report.nextSteps.length) {
    lines.push("## Next Steps", "", ...report.nextSteps.map(step => `- ${step}`), "");
  }
  lines.push(
    "Review this sanitized report before attaching it to a GitHub compatibility issue. No data was transmitted automatically.",
    "",
  );
  return lines.join("\n");
}
