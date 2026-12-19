import { constants, accessSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join } from "node:path";
import { managedPaths } from "./managed.js";

function file(path: string) {
  try {
    accessSync(path, constants.R_OK);
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

export function resolveConnector(env: NodeJS.ProcessEnv = process.env) {
  const executable = env.UVMC_RESOLVE_EXE;
  const files = env.ProgramW6432 ?? env.ProgramFiles;
  const data = env.ProgramData ?? env.PROGRAMDATA;
  const installation = executable && isAbsolute(executable) &&
    basename(executable).toLowerCase() === "resolve.exe" && file(executable)
    ? dirname(executable)
    : files && join(files, "Blackmagic Design", "DaVinci Resolve");
  const api = env.UVMC_RESOLVE_SCRIPT_API ?? (data && join(data, "Blackmagic Design", "DaVinci Resolve", "Support", "Developer", "Scripting"));
  const library = installation && join(installation, "fusionscript.dll");
  const module = api && isAbsolute(api) && join(api, "Modules", "DaVinciResolveScript.py");
  const scriptApi = module && file(module) ? api : undefined;
  const scriptLibrary = library && isAbsolute(library) && file(library) ? library : undefined;
  const processEnvironment = scriptApi && scriptLibrary ? {
    RESOLVE_SCRIPT_API: scriptApi,
    RESOLVE_SCRIPT_LIB: scriptLibrary,
  } : undefined;
  return { scriptApi, scriptLibrary, processEnvironment };
}

export function connectorDiagnostics() {
  const entry = managedPaths().premiere;
  const backend = entry && dirname(dirname(entry));
  const cep = backend && join(backend, "cep-plugin");
  const uxp = backend && join(backend, "uxp-plugin");
  const heartbeat = join(process.env.PREMIERE_TEMP_DIR || join(tmpdir(), "premiere-mcp-bridge"), "bridge-heartbeat.json");
  return {
    premiere: {
      stagedCep: cep && file(join(cep, "CSXS", "manifest.xml")) ? cep : undefined,
      stagedUxp: uxp && file(join(uxp, "manifest.json")) ? uxp : undefined,
      heartbeatFilePresent: file(heartbeat),
    },
    resolve: resolveConnector(),
  };
}
