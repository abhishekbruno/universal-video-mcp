import type { Application } from "./backends.js";

export type CompatibilityCheckResult = {
  compatible: boolean;
  verificationLevel: "SIMULATED_ONLY";
  issues: string[];
  reference: string;
};

function parseVersionTuple(version: string): [number, number, number] | null {
  const match = version.trim().match(/^(\d+)(?:\.(\d+))?(?:\.(\d+))?/);
  if (!match) return null;
  return [Number(match[1]), Number(match[2] ?? 0), Number(match[3] ?? 0)];
}

function versionAtLeast(actual: string, minimum: string): boolean {
  const a = parseVersionTuple(actual);
  const b = parseVersionTuple(minimum);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] > b[i];
  }
  return true;
}

/**
 * Validates Adobe Premiere Pro connector manifests against official documentation:
 * - UXP: https://developer.adobe.com/premiere-pro/uxp/ (manifest_version 5, PremierePro >= 25.6.0)
 * - CEP: CSXS >= 10, PPRO >= 14.0 (Windows and macOS only; unsupported on Linux)
 */
export function validatePremiereCompatibility(manifest: {
  type: "uxp" | "cep";
  manifestVersion?: number;
  minAppVersion?: string;
  csxsVersion?: string;
  platform?: string;
}): CompatibilityCheckResult {
  const issues: string[] = [];
  if (manifest.platform === "linux") {
    issues.push("Adobe Premiere Pro is not supported on Linux.");
  }
  if (manifest.type === "uxp") {
    if (manifest.manifestVersion !== 5) {
      issues.push("Premiere Pro UXP requires manifest_version 5.");
    }
    if (!manifest.minAppVersion || !versionAtLeast(manifest.minAppVersion, "25.6.0")) {
      issues.push("Premiere Pro UXP requires minimum host version 25.6.0.");
    }
    return {
      compatible: issues.length === 0,
      verificationLevel: "SIMULATED_ONLY",
      issues,
      reference: "https://developer.adobe.com/premiere-pro/uxp/",
    };
  }
  // CEP
  if (!manifest.csxsVersion || !versionAtLeast(manifest.csxsVersion, "10.0")) {
    issues.push("Premiere Pro CEP manifest requires CSXS >= 10.0.");
  }
  if (!manifest.minAppVersion || !versionAtLeast(manifest.minAppVersion, "14.0")) {
    issues.push("Premiere Pro CEP manifest requires PPRO >= 14.0.");
  }
  return {
    compatible: issues.length === 0,
    verificationLevel: "SIMULATED_ONLY",
    issues,
    reference: "Adobe CEP / CSXS Extension Specification",
  };
}

/**
 * Validates DaVinci Resolve scripting compatibility against official Blackmagic Design docs:
 * - Local external scripting requires DaVinci Resolve Studio (Free edition unsupported).
 * - Requires both DaVinciResolveScript.py and native fusionscript library.
 */
export function validateResolveCompatibility(info: {
  edition: "studio" | "free";
  version: string;
  scriptApiPresent: boolean;
  scriptLibraryPresent: boolean;
  externalScriptingEnabled: boolean;
  platform?: string;
}): CompatibilityCheckResult {
  const issues: string[] = [];
  if (info.edition !== "studio") {
    issues.push("Local external scripting requires DaVinci Resolve Studio; Resolve Free is unsupported.");
  }
  if (!versionAtLeast(info.version, "18.0")) {
    issues.push("Minimum tested contract version is DaVinci Resolve 18.0.");
  }
  if (!info.scriptApiPresent) {
    issues.push("Missing DaVinciResolveScript.py scripting API module.");
  }
  if (!info.scriptLibraryPresent) {
    issues.push("Missing native fusionscript library.");
  }
  if (!info.externalScriptingEnabled) {
    issues.push("External scripting must be enabled in Resolve Studio Preferences.");
  }
  return {
    compatible: issues.length === 0,
    verificationLevel: "SIMULATED_ONLY",
    issues,
    reference: "Blackmagic Design DaVinci Resolve Developer Scripting Documentation",
  };
}

// Synthetic fixtures conforming to official Adobe Premiere Pro and Blackmagic Design API shapes.
export const PREMIERE_FIXTURES = Object.freeze({
  getProjectInfo: {
    success: true,
    name: "Synthetic_Demo",
    path: "/fixtures/Synthetic_Demo.prproj",
    sequenceCount: 1,
  },
  listSequences: {
    success: true,
    sequences: [{ id: "seq-1", name: "Main", frameRate: 24, durationFrames: 240 }],
  },
  uxpManifestV5: {
    manifest_version: 5,
    id: "com.universal-video-mcp.premiere.uxp",
    name: "Universal Video MCP Bridge",
    version: "0.2.0",
    main: "index.html",
    host: [{ app: "PremierePro", minVersion: "25.6.0" }],
  },
});

export const RESOLVE_FIXTURES = Object.freeze({
  getCurrentProject: {
    success: true,
    id: "synthetic-resolve-project",
    name: "Synthetic_Resolve",
    timelineCount: 1,
  },
  listTimelines: {
    success: true,
    timelines: [{ index: 1, name: "Timeline 1", frameRate: 24, trackCount: 2 }],
  },
  renderSettings: {
    TargetDir: "/fixtures/renders",
    CustomName: "Synthetic_Export",
    ExportVideo: true,
    ExportAudio: true,
    FormatWidth: 1920,
    FormatHeight: 1080,
  },
});

export type InjectedEditorError =
  | "disconnect"
  | "timeout"
  | "schema_drift"
  | "project_mismatch"
  | "render_failure";

type SimClip = {
  id: string;
  mediaId: string;
  trackIndex: number;
  inFrame: number;
  outFrame: number;
  startFrame: number;
  audioGainDb: number;
  transitions: string[];
};

type SimTimeline = {
  id: string;
  name: string;
  frameRate: number;
  clips: SimClip[];
};

type SimMediaItem = {
  id: string;
  name: string;
  durationFrames: number;
};

type SimRenderJob = {
  id: string;
  timelineId: string;
  status: "queued" | "complete" | "failed";
  outputName: string;
};

type SimState = {
  project: { id: string; name: string; saved: boolean } | null;
  mediaPool: SimMediaItem[];
  timelines: SimTimeline[];
  renderJobs: SimRenderJob[];
};

export class SimulatedEditorEnvironment {
  readonly app: Application;
  readonly verificationLevel = "SIMULATED_ONLY" as const;
  private connected = true;
  private pendingError: InjectedEditorError | null = null;
  private state: SimState = { project: null, mediaPool: [], timelines: [], renderJobs: [] };
  private snapshot: string | null = null;

  constructor(app: Application) {
    this.app = app;
  }

  private cloneState(): SimState {
    return JSON.parse(JSON.stringify(this.state)) as SimState;
  }

  private consumeError(): void {
    if (!this.connected) {
      throw new Error("EDITOR_DISCONNECTED");
    }
    if (!this.pendingError) return;
    const err = this.pendingError;
    this.pendingError = null;
    if (err === "disconnect") {
      this.connected = false;
      throw new Error("EDITOR_DISCONNECTED");
    }
    if (err === "timeout") throw new Error("EDITOR_TIMEOUT");
    if (err === "schema_drift") throw new Error("SCHEMA_DRIFT");
    if (err === "project_mismatch") throw new Error("PROJECT_MISMATCH");
    if (err === "render_failure") throw new Error("RENDER_FAILED");
  }

  injectError(error: InjectedEditorError) {
    this.pendingError = error;
  }

  disconnect() {
    this.connected = false;
  }

  reconnect() {
    this.connected = true;
  }

  isConnected() {
    return this.connected;
  }

  beginTransaction() {
    this.snapshot = JSON.stringify(this.state);
  }

  commit() {
    this.snapshot = null;
  }

  rollback() {
    if (this.snapshot !== null) {
      this.state = JSON.parse(this.snapshot) as SimState;
      this.snapshot = null;
    }
  }

  runTransaction<T>(fn: () => T): T {
    this.beginTransaction();
    try {
      const result = fn();
      this.commit();
      return result;
    } catch (err) {
      this.rollback();
      throw err;
    }
  }

  createProject(id: string, name: string) {
    this.consumeError();
    this.state = { project: { id, name, saved: false }, mediaPool: [], timelines: [], renderJobs: [] };
    return { verificationLevel: this.verificationLevel, project: { ...this.state.project! } };
  }

  getActiveProject() {
    this.consumeError();
    return {
      verificationLevel: this.verificationLevel,
      project: this.state.project ? { ...this.state.project } : null,
    };
  }

  importMedia(id: string, name: string, durationFrames: number) {
    this.consumeError();
    if (!this.state.project) throw new Error("NO_ACTIVE_PROJECT");
    const item = { id, name, durationFrames };
    this.state.mediaPool.push(item);
    this.state.project.saved = false;
    return { verificationLevel: this.verificationLevel, item };
  }

  createTimeline(id: string, name: string, frameRate = 24) {
    this.consumeError();
    if (!this.state.project) throw new Error("NO_ACTIVE_PROJECT");
    const timeline: SimTimeline = { id, name, frameRate, clips: [] };
    this.state.timelines.push(timeline);
    this.state.project.saved = false;
    return { verificationLevel: this.verificationLevel, timelineId: id };
  }

  insertClip(timelineId: string, clipId: string, mediaId: string, trackIndex = 0, startFrame = 0) {
    this.consumeError();
    const timeline = this.state.timelines.find(t => t.id === timelineId);
    const media = this.state.mediaPool.find(m => m.id === mediaId);
    if (!timeline || !media) throw new Error("MISSING_TIMELINE_OR_MEDIA");
    const clip: SimClip = {
      id: clipId,
      mediaId,
      trackIndex,
      inFrame: 0,
      outFrame: media.durationFrames,
      startFrame,
      audioGainDb: 0,
      transitions: [],
    };
    timeline.clips.push(clip);
    if (this.state.project) this.state.project.saved = false;
    return { verificationLevel: this.verificationLevel, clip: { ...clip } };
  }

  trimClip(timelineId: string, clipId: string, inFrame: number, outFrame: number) {
    this.consumeError();
    const clip = this.state.timelines.find(t => t.id === timelineId)?.clips.find(c => c.id === clipId);
    if (!clip) throw new Error("CLIP_NOT_FOUND");
    if (inFrame < 0 || outFrame <= inFrame) throw new Error("INVALID_TRIM_RANGE");
    clip.inFrame = inFrame;
    clip.outFrame = outFrame;
    if (this.state.project) this.state.project.saved = false;
    return { verificationLevel: this.verificationLevel, clip: { ...clip } };
  }

  addTransition(timelineId: string, clipId: string, transitionName: string) {
    this.consumeError();
    const clip = this.state.timelines.find(t => t.id === timelineId)?.clips.find(c => c.id === clipId);
    if (!clip) throw new Error("CLIP_NOT_FOUND");
    clip.transitions.push(transitionName);
    if (this.state.project) this.state.project.saved = false;
    return { verificationLevel: this.verificationLevel, transitions: [...clip.transitions] };
  }

  adjustAudioGain(timelineId: string, clipId: string, gainDb: number) {
    this.consumeError();
    const clip = this.state.timelines.find(t => t.id === timelineId)?.clips.find(c => c.id === clipId);
    if (!clip) throw new Error("CLIP_NOT_FOUND");
    if (gainDb < -96 || gainDb > 24) throw new Error("INVALID_AUDIO_GAIN");
    clip.audioGainDb = gainDb;
    if (this.state.project) this.state.project.saved = false;
    return { verificationLevel: this.verificationLevel, audioGainDb: gainDb };
  }

  saveProject() {
    this.consumeError();
    if (!this.state.project) throw new Error("NO_ACTIVE_PROJECT");
    this.state.project.saved = true;
    return { verificationLevel: this.verificationLevel, saved: true };
  }

  reopenProject() {
    this.consumeError();
    if (!this.state.project || !this.state.project.saved) throw new Error("PROJECT_NOT_SAVED");
    return { verificationLevel: this.verificationLevel, state: this.cloneState() };
  }

  exportTimeline(timelineId: string, jobId: string, outputName: string) {
    this.consumeError();
    const timeline = this.state.timelines.find(t => t.id === timelineId);
    if (!timeline) throw new Error("TIMELINE_NOT_FOUND");
    const job: SimRenderJob = { id: jobId, timelineId, status: "complete", outputName };
    this.state.renderJobs.push(job);
    return { verificationLevel: this.verificationLevel, job };
  }

  getState(): SimState {
    return this.cloneState();
  }
}
