import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const name = "universal-video-mcp";
const entry = fileURLToPath(new URL("./cli.js", import.meta.url));

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

async function readConfig(path: string) {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    return undefined;
  }
}

function parseConfig(original: string | undefined) {
  const config: unknown = original === undefined ? {} : JSON.parse(original.replace(/^\uFEFF/, ""));
  if (!object(config) || (config.mcpServers !== undefined && !object(config.mcpServers))) {
    throw new Error("MCP client config must contain a JSON object and an optional mcpServers object.");
  }
  return { config, servers: config.mcpServers ?? {} };
}

function isOwned(value: unknown): value is Record<string, unknown> {
  return object(value) && value.command === process.execPath &&
    Array.isArray(value.args) && value.args.length === 1 && value.args[0] === entry;
}

export type JsonClient = "antigravity" | "claude-code" | "gemini";

export async function manageJsonClient(client: JsonClient, operation: "setup" | "repair" | "uninstall" | "rollback", backupPath?: string) {
  const paths = {
    antigravity: process.env.UVMC_ANTIGRAVITY_CONFIG ?? join(homedir(), ".gemini", "config", "mcp_config.json"),
    "claude-code": process.env.UVMC_CLAUDE_CODE_CONFIG ?? join(process.cwd(), ".mcp.json"),
    gemini: process.env.UVMC_GEMINI_CONFIG ?? join(homedir(), ".gemini", "settings.json"),
  };
  const path = paths[client];
  if (!isAbsolute(path)) throw new Error("MCP client config path must be absolute.");
  const original = await readConfig(path);
  const { config, servers } = parseConfig(original);
  const current = servers[name];
  const owned = isOwned(current);
  if (current !== undefined && !owned) throw new Error("A different MCP client registration already uses universal-video-mcp.");
  if (operation === "uninstall" && !owned) return { changed: false, registered: false };

  const env = Object.fromEntries(["UVMC_PREMIERE_ENTRY", "UVMC_PREMIERE_EXE", "UVMC_RESOLVE_ENTRY",
    "UVMC_RESOLVE_PYTHON", "UVMC_RESOLVE_EXE", "UVMC_BACKEND_HOME", "UVMC_EDIT_POLICY",
    "UVMC_RESOLVE_SCRIPT_API", "PREMIERE_TEMP_DIR"]
    .flatMap(key => process.env[key] ? [[key, process.env[key]]] : []));
  let next: unknown = {
    ...(owned ? current : {}),
    ...(client === "claude-code" ? { type: "stdio" } : {}),
    command: process.execPath, args: [entry], env,
  };
  if (operation === "uninstall") next = undefined;
  if (operation === "rollback") {
    const prefix = resolve(path) + ".";
    const candidate = backupPath && resolve(backupPath);
    if (!candidate || !candidate.startsWith(prefix) ||
        !/^[a-f0-9-]{36}\.bak$/.test(candidate.slice(prefix.length))) {
      throw new Error("Select a backup created for this MCP client config.");
    }
    const previous = await readConfig(candidate);
    if (previous === undefined) throw new Error("MCP client backup does not exist.");
    next = parseConfig(previous).servers[name];
    if (next !== undefined && !isOwned(next)) throw new Error("Backup contains a different gateway registration.");
  }
  if (JSON.stringify(current) === JSON.stringify(next)) return { changed: false, registered: next !== undefined };
  if (next === undefined) delete servers[name];
  else servers[name] = next;
  config.mcpServers = servers;

  await mkdir(dirname(path), { recursive: true });
  const tag = randomUUID();
  const temp = path + "." + tag + ".tmp";
  const backup = original === undefined ? undefined : path + "." + tag + ".bak";
  try {
    await writeFile(temp, JSON.stringify(config, null, 2) + "\n", { flag: "wx", mode: 0o600 });
    if ((await readConfig(path)) !== original) throw new Error("MCP client config changed during registration.");
    if (backup) await writeFile(backup, original!, { flag: "wx", mode: 0o600 });
    await rename(temp, path);
  } finally {
    await rm(temp, { force: true });
  }
  return { changed: true, registered: next !== undefined, backup };
}

export function manageAntigravity(operation: "setup" | "repair" | "uninstall" | "rollback", backupPath?: string) {
  return manageJsonClient("antigravity", operation, backupPath);
}
