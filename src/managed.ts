import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { copyFile, mkdir, rename, rm, rmdir, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const run = promisify(execFile);
const resources = fileURLToPath(new URL("../runtime/", import.meta.url));
const archives = [
  ["Adobe_Premiere_Pro_MCP-main.zip", "e2c17fa60178c896a717958398bc53f661fb65aa6f8ed70c4030ec52a61f4911",
    "de0fae5647b3926cc2cc7f0eae749925a23a582e418201ba8b523f9e23794de9"],
  ["davinci-resolve-mcp-main.zip", "64ac232094843da0d38ba7ddc0e042bf03d70e1ce9c8def50ae6e75cc472e4d2",
    "21319c656d05e3d4e83bff3d5917c7ffebdf665e3dcdf8ec3a20272ebebae3f4"],
] as const;

function root() {
  const path = process.env.UVMC_BACKEND_HOME ?? join(homedir(), ".universal-video-mcp");
  if (!isAbsolute(path)) throw new Error("Backend home must be absolute.");
  return path;
}

function generation() {
  const active = join(root(), "backend-generation");
  if (!existsSync(active)) return;
  const id = readFileSync(active, "utf8").trim();
  return /^backend-[a-f0-9-]{36}$/.test(id) ? join(root(), id) : undefined;
}

export function managedPaths() {
  const path = generation();
  if (!path) return {};
  return {
    premiere: join(path, "premiere", "dist", "cli.js"),
    resolve: join(path, "resolve", "src", "server.py"),
    python: join(path, "venv", "Scripts", "python.exe"),
  };
}

async function verify(entry: string, command: string, env: Record<string, string>) {
  const transport = new StdioClientTransport({ command, args: [entry], cwd: dirname(entry), env, stderr: "pipe" });
  transport.stderr?.on("data", () => {});
  const client = new Client({ name: "universal-video-mcp-setup", version: "0.1.0" });
  try {
    await client.connect(transport, { timeout: 15000 });
    const result = await client.listTools(undefined, { timeout: 12000 });
    if (!result.tools.length) throw new Error("Installed backend advertised no tools.");
    return result.tools.length;
  } finally {
    await client.close();
  }
}

async function checked(command: string, args: string[], cwd?: string) {
  try {
    return await run(command, args, { cwd, timeout: 240000, maxBuffer: 8 * 1024 * 1024, windowsHide: true });
  } catch (error) {
    const detail = (error as { stderr?: string }).stderr?.trim().split(/\r?\n/).slice(-5).join("\n");
    throw new Error(`${basename(command)} failed during ${args[0] ?? "setup"}.${detail ? "\n" + detail : ""}`);
  }
}

const extract = `
import pathlib, stat, sys, zipfile
for source, output, package in zip(sys.argv[1::3], sys.argv[2::3], sys.argv[3::3]):
    target = pathlib.Path(output)
    with zipfile.ZipFile(source) as archive:
        for entry in archive.infolist():
            path = pathlib.PurePosixPath(entry.filename)
            if len(path.parts) < 2 or entry.is_dir():
                continue
            parts = path.parts[1:]
            source_dirs = {"src", "tsconfig.json", "LICENSE", "LICENSE.md", "README.md"}
            if package == "premiere":
                source_dirs.update({"cep-plugin", "uxp-plugin"})
            if "__tests__" in parts or parts[0] not in source_dirs:
                continue
            if path.is_absolute() or any(p in {"..", "."} or ":" in p or chr(92) in p for p in parts):
                raise ValueError("Unsafe archive path")
            if stat.S_ISLNK(entry.external_attr >> 16):
                raise ValueError("Archive symlink")
            destination = target.joinpath(*parts)
            destination.parent.mkdir(parents=True, exist_ok=True)
            with destination.open("xb") as handle:
                handle.write(archive.read(entry))
`;

async function removeGeneration(path: string) {
  if (!existsSync(path)) return;
  const parent = realpathSync(root());
  const target = realpathSync(path);
  if (!/^backend-[a-f0-9-]{36}$/.test(relative(parent, target)) || dirname(target) !== parent) {
    throw new Error("Managed directory resolved outside the expected location.");
  }
  await rm(target, { recursive: true, force: true });
}

async function manageBackendsLocked(operation: "setup" | "repair" | "uninstall", sourceDir?: string) {
  const previous = generation();
  const pointer = join(root(), "backend-generation");
  if (operation === "uninstall") {
    if (!previous) return { installed: false, changed: false };
    await removeGeneration(previous);
    await rm(pointer, { force: true });
    return { installed: false, changed: true };
  }
  if (process.platform !== "win32" || process.arch !== "x64") throw new Error("Managed installation supports Windows x64.");
  const current = managedPaths();
  if (operation === "setup" && current.premiere && current.resolve && current.python) {
    const counts = await Promise.all([
      verify(current.premiere, process.execPath, { PREMIERE_MCP_TOOLSET: "full", PREMIERE_MCP_UPDATE_CHECK: "0" }),
      verify(current.resolve, current.python, { DAVINCI_RESOLVE_MCP_UPDATE_CHECK: "0" }),
    ]);
    return { installed: true, changed: false, upstreamTools: counts };
  }

  const directory = sourceDir ?? join(homedir(), "Downloads");
  const bytes = archives.map(([name, ...hashes]) => {
    const data = readFileSync(join(directory, name));
    const digest = createHash("sha256").update(data).digest("hex");
    if (!hashes.some(hash => hash === digest)) throw new Error("Archive integrity check failed for " + name);
    return data;
  });
  const npm = join(dirname(process.execPath), "node_modules", "npm", "bin", "npm-cli.js");
  if (!existsSync(npm)) throw new Error("The Node installation must include npm alongside node.exe.");

  const id = "backend-" + randomUUID();
  const staging = join(root(), id);
  await mkdir(root(), { recursive: true });
  await mkdir(staging);
  const temp = pointer + "." + id;
  let committed = false;
  try {
    const [premiere, resolve] = ["premiere", "resolve"].map(name => join(staging, name));
    const copies = archives.map(([name]) => join(staging, name));
    await Promise.all(copies.map((path, index) => writeFile(path, bytes[index], { flag: "wx" })));
    const venv = join(staging, "venv");
    await checked("py.exe", ["-3.12-64", "-m", "venv", venv]);
    const python = join(venv, "Scripts", "python.exe");
    await checked(python, ["-c", extract, copies[0], premiere, "premiere", copies[1], resolve, "resolve"]);
    await Promise.all(copies.map(path => rm(path)));
    await Promise.all(["package.json", "package-lock.json"].map(file =>
      copyFile(join(resources, "premiere-" + file), join(premiere, file))));
    await checked(process.execPath, [npm, "ci", "--ignore-scripts", "--omit=optional"], premiere);
    await checked(process.execPath, [join(premiere, "node_modules", "typescript", "bin", "tsc")], premiere);
    await checked(process.execPath, [npm, "ci", "--ignore-scripts", "--omit=dev", "--omit=optional"], premiere);
    await checked(python, ["-m", "pip", "install", "--disable-pip-version-check", "--only-binary=:all:", "--require-hashes",
      "-r", join(resources, "resolve-windows-x64.txt")]);
    await checked(python, ["-m", "pip", "check"]);
    const counts = await Promise.all([
      verify(join(premiere, "dist", "cli.js"), process.execPath, { PREMIERE_MCP_TOOLSET: "full", PREMIERE_MCP_UPDATE_CHECK: "0" }),
      verify(join(resolve, "src", "server.py"), python, { DAVINCI_RESOLVE_MCP_UPDATE_CHECK: "0" }),
    ]);
    await writeFile(temp, id, { flag: "wx" });
    await rename(temp, pointer);
    committed = true;
    let cleanupPending = false;
    if (previous) {
      try { await removeGeneration(previous); } catch { cleanupPending = true; }
    }
    return { installed: true, changed: true, upstreamTools: counts, cleanupPending };
  } finally {
    await rm(temp, { force: true });
    if (!committed) await removeGeneration(staging);
  }
}

export async function manageBackends(operation: "setup" | "repair" | "uninstall", sourceDir?: string) {
  if (operation === "uninstall" && !existsSync(root())) return { installed: false, changed: false };
  await mkdir(root(), { recursive: true });
  const lock = join(root(), "backend-install-lock");
  try {
    await mkdir(lock);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") throw new Error("Another backend installation operation is active.");
    throw error;
  }
  try {
    return await manageBackendsLocked(operation, sourceDir);
  } finally {
    await rmdir(lock);
  }
}
