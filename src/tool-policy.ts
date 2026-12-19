import { readFileSync, statSync } from "node:fs";
import { isAbsolute } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { Application } from "./backends.js";

export type Grant = {
  app: Application;
  tool: string;
  direct?: boolean;
  arguments: Record<string, unknown>;
  project?: Record<string, unknown>;
};

const unsafeName = /(?:^|_)(?:eval(?:uate)?|execut(?:e|ion)|invoke|script|shell|command|fusion|macro|console|delete|wipe|overwrite|network|settings|quit|shutdown)(?:_|$)/i;
const resolveActions: Record<string, string[]> = {
  project_manager: ["get_current", "create", "save"],
  timeline: ["list", "get_current"],
  timeline_item: ["add_transition", "set_fades", "set_property", "set_voice_isolation_state"],
  timeline_item_color: ["safe_set_cdl", "safe_copy_grade", "safe_apply_drx"],
  render: ["set_settings", "add_job", "list_jobs", "get_job_status", "start", "verify_output"],
  media_pool: ["import_media", "create_timeline", "append_to_timeline"],
};

const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

function localArguments(value: unknown): boolean {
  if (typeof value === "string") {
    return !/(?:[a-z][a-z\d+.-]*:\/\/)|^\s*[\\/]{2}|(?:^|[\\/])\.\.(?:[\\/]|$)|[\x00-\x1f]/i.test(value);
  }
  if (Array.isArray(value)) return value.every(localArguments);
  return !object(value) || Object.values(value).every(localArguments);
}

export function loadGrants(): Grant[] {
  const path = process.env.UVMC_EDIT_POLICY;
  if (!path) return [];
  if (!isAbsolute(path) || statSync(path).size > 131072) throw new Error("Invalid tool policy path or size.");
  const policy: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (!Array.isArray(policy) || policy.length > 200) throw new Error("Tool policy must contain at most 200 grants.");
  for (const grant of policy) {
    if (!object(grant) || (grant.app !== "premiere" && grant.app !== "resolve") ||
        typeof grant.tool !== "string" || !/^[a-z][a-z0-9_]{0,79}$/.test(grant.tool) ||
        unsafeName.test(grant.tool) || !object(grant.arguments) || !localArguments(grant.arguments) ||
        (grant.direct !== undefined && typeof grant.direct !== "boolean") ||
        (grant.project !== undefined && !object(grant.project))) {
      throw new Error("Invalid or excluded tool policy grant.");
    }
    const action = grant.arguments.action;
    if (grant.app === "resolve" && (typeof action !== "string" ||
        !Object.hasOwn(resolveActions, grant.tool) || !resolveActions[grant.tool]?.includes(action))) {
      throw new Error("Resolve compound action is outside the reviewed policy.");
    }
    if (grant.app === "resolve" && grant.tool === "render" && action === "start") {
      const params = grant.arguments.params;
      if (!object(params) || params.all === true || !Array.isArray(params.job_ids) ||
          params.job_ids.length === 0 || params.job_ids.some(id => typeof id !== "string" || !id)) {
        throw new Error("Render start requires individually approved job IDs.");
      }
    }
    // Entire argument objects come from the operator, including optional path/overwrite fields.
    const createsProject = grant.app === "premiere" ? grant.tool === "create_project" :
      grant.tool === "project_manager" && action === "create";
    const identity = grant.app === "premiere" ? "path" : "id";
    if (!createsProject && (!object(grant.project) || typeof grant.project[identity] !== "string" ||
        !(grant.project[identity] as string).trim())) {
      throw new Error("A project identity pin is required for this grant.");
    }
  }
  return policy as Grant[];
}

export function publicName(grant: Grant) {
  const action = grant.app === "resolve" ? "_" + grant.arguments.action : "";
  return `${grant.app}_${grant.tool}${action}`;
}

export function matches(grant: Grant, name: string, args: Record<string, unknown>) {
  return publicName(grant) === name && isDeepStrictEqual(grant.arguments, args);
}
