import { getPlatformAdapter, type EditorCandidate } from "./platform.js";
import type { Application } from "./backends.js";

export type { EditorCandidate };

export async function discoverApplications(
  env: NodeJS.ProcessEnv = process.env,
  platform: string = process.platform,
): Promise<{ applications: { application: Application; candidates: EditorCandidate[] }[]; diagnostics: string[] }> {
  return getPlatformAdapter(platform).discoverApplications(env);
}
