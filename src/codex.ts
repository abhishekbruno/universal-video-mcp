import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { copyFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execute = promisify(execFile);
const name = "universal-video-mcp";
const entry = fileURLToPath(new URL("./cli.js", import.meta.url));
const settings = ["UVMC_PREMIERE_ENTRY", "UVMC_PREMIERE_EXE", "UVMC_RESOLVE_ENTRY", "UVMC_RESOLVE_EXE", "UVMC_RESOLVE_PYTHON", "UVMC_BACKEND_HOME", "UVMC_EDIT_POLICY", "UVMC_RESOLVE_SCRIPT_API", "PREMIERE_TEMP_DIR"];

async function codexCommand() {
  const override = process.env.UVMC_CODEX_EXECUTABLE;
  if (override) {
    if (!isAbsolute(override) || !(await stat(override)).isFile()) throw new Error("Invalid Codex executable override.");
    return { command: override, prefix: [] as string[] };
  }
  if (process.platform === "win32" && process.env.APPDATA) {
    const wrapper = join(process.env.APPDATA, "npm", "node_modules", "@openai", "codex", "bin", "codex.js");
    if (await stat(wrapper).then(file => file.isFile(), () => false)) return { command: process.execPath, prefix: [wrapper] };
  }
  return { command: process.platform === "win32" ? "codex.exe" : "codex", prefix: [] as string[] };
}

export async function manageCodex(operation: "setup" | "repair" | "uninstall") {
  const { command, prefix } = await codexCommand();
  const run = (...args: string[]) => execute(command, [...prefix, "mcp", ...args], { timeout: 15000, windowsHide: true });
  const list = async () => {
    const result = await run("list", "--json");
    return (JSON.parse(result.stdout) as Array<{
      name: string;
      transport?: { type: string; command?: string; args?: string[]; env?: Record<string, string> };
    }>).find(server => server.name === name);
  };
  const current = await list();
  const known = current?.transport?.type === "stdio" && current.transport.command === process.execPath &&
    current.transport.args?.length === 1 && current.transport.args[0] === entry;
  if (current && !known) throw new Error("A different Codex registration already uses universal-video-mcp.");
  const environment = Object.fromEntries(settings.flatMap(key => {
    const value = process.env[key];
    return value ? [[key, value]] : [];
  }));
  const currentEnvironment = current?.transport?.env ?? {};
  const sameEnvironment = Object.keys(currentEnvironment).length === Object.keys(environment).length &&
    Object.entries(environment).every(([key, value]) => currentEnvironment[key] === value);
  if (operation === "uninstall" ? !current : known && sameEnvironment) {
    return { changed: false, registered: Boolean(current) };
  }

  const config = join(process.env.CODEX_HOME ?? join(homedir(), ".codex"), "config.toml");
  const backup = config + ".universal-video-mcp-" + randomUUID() + ".bak";
  let backedUp = false;
  try {
    await copyFile(config, backup);
    backedUp = true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  if (operation === "uninstall") {
    await run("remove", name);
  } else {
    const flags = Object.entries(environment).flatMap(([key, value]) => ["--env", `${key}=${value}`]);
    await run("add", name, ...flags, "--", process.execPath, entry);
  }
  const registered = Boolean(await list());
  if (registered !== (operation !== "uninstall")) throw new Error("Codex did not confirm the requested registration change.");
  return { changed: true, registered, backup: backedUp ? backup : undefined };
}
