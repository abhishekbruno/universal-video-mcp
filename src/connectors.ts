import { constants, accessSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { managedPaths } from "./managed.js";
import { getPlatformAdapter, type ResolveConnectorPaths } from "./platform.js";

function file(path: string) {
  try {
    accessSync(path, constants.R_OK);
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

export function resolveConnector(
  env: NodeJS.ProcessEnv = process.env,
  platform: string = process.platform,
): ResolveConnectorPaths {
  return getPlatformAdapter(platform).resolveConnectorPaths(env);
}

export function connectorDiagnostics(env: NodeJS.ProcessEnv = process.env, platform: string = process.platform) {
  const entry = managedPaths().premiere;
  const backend = entry && dirname(dirname(entry));
  const cep = backend && join(backend, "cep-plugin");
  const uxp = backend && join(backend, "uxp-plugin");
  const heartbeat = join(env.PREMIERE_TEMP_DIR || join(tmpdir(), "premiere-mcp-bridge"), "bridge-heartbeat.json");
  return {
    premiere: {
      stagedCep: cep && file(join(cep, "CSXS", "manifest.xml")) ? cep : undefined,
      stagedUxp: uxp && file(join(uxp, "manifest.json")) ? uxp : undefined,
      heartbeatFilePresent: file(heartbeat),
    },
    resolve: resolveConnector(env, platform),
  };
}
