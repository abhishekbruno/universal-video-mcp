import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { copyFile, mkdir, rename, rm, rmdir, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { acquisitionEndpoints, acquisitionEnvironment, backendArguments, verifyNpmLock } from "./network.js";
import { getPlatformAdapter } from "./platform.js";

const run = promisify(execFile);
const resources = fileURLToPath(new URL("../runtime/", import.meta.url));
const premiereArchive = [
  "Adobe_Premiere_Pro_MCP-main.zip",
  "e2c17fa60178c896a717958398bc53f661fb65aa6f8ed70c4030ec52a61f4911",
  "de0fae5647b3926cc2cc7f0eae749925a23a582e418201ba8b523f9e23794de9",
] as const;
const resolveArchive = [
  "davinci-resolve-mcp-main.zip",
  "64ac232094843da0d38ba7ddc0e042bf03d70e1ce9c8def50ae6e75cc472e4d2",
  "21319c656d05e3d4e83bff3d5917c7ffebdf665e3dcdf8ec3a20272ebebae3f4",
] as const;

function root(env: NodeJS.ProcessEnv = process.env) {
  return getPlatformAdapter().managedHomeDir(env);
}

function generation(env: NodeJS.ProcessEnv = process.env) {
  const base = root(env);
  const active = join(base, "backend-generation");
  if (!existsSync(active)) return;
  const id = readFileSync(active, "utf8").trim();
  return /^backend-[a-f0-9-]{36}$/.test(id) ? join(base, id) : undefined;
}

export function managedPaths(env: NodeJS.ProcessEnv = process.env): {
  premiere?: string;
  resolve?: string;
  python?: string;
} {
  const path = generation(env);
  if (!path) return {};
  const adapter = getPlatformAdapter();
  const premiereEntry = join(path, "premiere", "dist", "cli.js");
  const resolveEntry = join(path, "resolve", "src", "server.py");
  const pythonEntry = adapter.managedPythonPath(join(path, "venv"));
  return {
    ...(adapter.nativeEditorSupport("premiere").supported && existsSync(premiereEntry) ? { premiere: premiereEntry } : {}),
    resolve: resolveEntry,
    python: pythonEntry,
  };
}

async function verify(entry: string, command: string, env: Record<string, string>) {
  const transport = new StdioClientTransport({ command, args: backendArguments(command, entry), cwd: dirname(entry), env, stderr: "pipe" });
  transport.stderr?.on("data", () => {});
  const client = new Client({ name: "universal-video-mcp-setup", version: "0.2.0-experimental.0" });
  try {
    await client.connect(transport, { timeout: 15000 });
    const result = await client.listTools(undefined, { timeout: 12000 });
    if (!result.tools.length) throw new Error("Installed backend advertised no tools.");
    return result.tools.length;
  } finally {
    await client.close();
  }
}

async function verifyInstalled(paths: { premiere?: string; resolve: string; python: string }) {
  const checks: Array<Promise<number>> = [];
  if (paths.premiere) {
    checks.push(verify(paths.premiere, process.execPath, { PREMIERE_MCP_TOOLSET: "full", PREMIERE_MCP_UPDATE_CHECK: "0" }));
  }
  checks.push(verify(paths.resolve, paths.python, { DAVINCI_RESOLVE_MCP_UPDATE_CHECK: "0" }));
  const settled = await Promise.allSettled(checks);
  if (paths.premiere) {
    if (settled[0].status !== "fulfilled") throw new Error("PREMIERE_VERIFICATION_FAILED");
    if (settled[1].status !== "fulfilled") throw new Error("RESOLVE_VERIFICATION_FAILED");
    return [settled[0].value, settled[1].value];
  }
  if (settled[0].status !== "fulfilled") throw new Error("RESOLVE_VERIFICATION_FAILED");
  return [settled[0].value];
}

async function checked(command: string, args: string[], cwd?: string) {
  const adapter = getPlatformAdapter();
  try {
    const env = acquisitionEnvironment();
    if (args.includes("pip")) env.PIP_CONFIG_FILE = adapter.pipNullConfigPath();
    return await run(command, args, { cwd, env, timeout: 240000, maxBuffer: 8 * 1024 * 1024, windowsHide: true });
  } catch {
    const stage = args.includes("venv") ? "PYTHON_ENVIRONMENT" :
      args.includes("pip") ? "PYTHON_DEPENDENCIES" : args.includes("ci") ? "NPM_DEPENDENCIES" :
      args[0] === "-c" ? "ARCHIVE_EXTRACTION" : "BACKEND_COMPILATION";
    throw new Error(stage + "_FAILED");
  }
}

async function findPython312(): Promise<{ command: string; prefixArgs: string[] }> {
  const adapter = getPlatformAdapter();
  const env = acquisitionEnvironment();
  for (const candidate of adapter.pythonLaunchCandidates(process.arch)) {
    try {
      const { stdout } = await run(
        candidate.command,
        [...candidate.prefixArgs, "-c", "import sys; print(f'{sys.version_info[0]}.{sys.version_info[1]}')"],
        { env, timeout: 5000, windowsHide: true },
      );
      if (stdout.trim() === "3.12") return candidate;
    } catch {
      continue;
    }
  }
  throw new Error("PYTHON_312_NOT_FOUND");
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
  await rm(target, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

function readVerifiedArchive(directory: string, spec: readonly [string, string, string]) {
  const [name, ...hashes] = spec;
  const data = readFileSync(join(directory, name));
  const digest = createHash("sha256").update(data).digest("hex");
  if (!hashes.some(hash => hash === digest)) throw new Error("Archive integrity check failed for " + name);
  return data;
}

async function manageBackendsLocked(operation: "setup" | "repair" | "uninstall", sourceDir?: string) {
  const adapter = getPlatformAdapter();
  const base = root();
  const previous = generation();
  const pointer = join(base, "backend-generation");

  if (operation === "uninstall") {
    if (!previous) return { installed: false, changed: false };
    await removeGeneration(previous);
    await rm(pointer, { force: true });
    return { installed: false, changed: true };
  }

  if (!adapter.managedInstallerSupported(process.arch)) {
    throw new Error(`Managed installation does not support ${adapter.os} ${process.arch}.`);
  }

  const installPremiere = adapter.nativeEditorSupport("premiere").supported;
  const current = managedPaths();
  if (operation === "setup" && current.resolve && current.python && (!installPremiere || current.premiere)) {
    const counts = await verifyInstalled({
      ...(installPremiere ? { premiere: current.premiere } : {}),
      resolve: current.resolve,
      python: current.python,
    });
    return { installed: true, changed: false, upstreamTools: counts };
  }

  const directory = sourceDir ?? join(homedir(), "Downloads");
  const premiereBytes = installPremiere ? readVerifiedArchive(directory, premiereArchive) : undefined;
  const resolveBytes = readVerifiedArchive(directory, resolveArchive);

  let npm: string | undefined;
  if (installPremiere) {
    npm = adapter.discoverNpmCliPath(process.execPath);
    if (!npm) throw new Error("The Node installation must include npm alongside the node binary.");
    verifyNpmLock(JSON.parse(readFileSync(join(resources, "premiere-package-lock.json"), "utf8")));
  }

  const pythonLauncher = await findPython312();
  const requirementsFile = join(resources, adapter.managedResolveRequirementsFile(process.arch));
  if (!existsSync(requirementsFile)) {
    throw new Error("Pinned Python requirements file missing for this platform.");
  }

  const id = "backend-" + randomUUID();
  const staging = join(base, id);
  await mkdir(base, { recursive: true, mode: 0o700 });
  await mkdir(staging, { mode: 0o700 });
  const temp = pointer + "." + id;
  let committed = false;

  try {
    const premiereDir = join(staging, "premiere");
    const resolveDir = join(staging, "resolve");
    const premiereCopy = join(staging, premiereArchive[0]);
    const resolveCopy = join(staging, resolveArchive[0]);

    const writeTasks: Promise<void>[] = [writeFile(resolveCopy, resolveBytes, { flag: "wx", mode: 0o600 })];
    if (installPremiere && premiereBytes) {
      writeTasks.push(writeFile(premiereCopy, premiereBytes, { flag: "wx", mode: 0o600 }));
    }
    await Promise.all(writeTasks);

    const venv = join(staging, "venv");
    await checked(pythonLauncher.command, [...pythonLauncher.prefixArgs, "-m", "venv", venv]);
    const python = adapter.managedPythonPath(venv);

    const extractArgs = ["-c", extract];
    if (installPremiere) extractArgs.push(premiereCopy, premiereDir, "premiere");
    extractArgs.push(resolveCopy, resolveDir, "resolve");
    await checked(python, extractArgs);

    await rm(resolveCopy, { force: true });
    if (installPremiere) await rm(premiereCopy, { force: true });

    if (installPremiere && npm) {
      await Promise.all(["package.json", "package-lock.json"].map(file =>
        copyFile(join(resources, "premiere-" + file), join(premiereDir, file))));
      const npmConfig = join(staging, "npm-install-config");
      await writeFile(npmConfig, "", { flag: "wx", mode: 0o600 });
      const npmOptions = [
        "--ignore-scripts", "--omit=optional", "--no-audit", "--no-fund",
        "--registry", acquisitionEndpoints.npm,
        "--userconfig", npmConfig, "--globalconfig", npmConfig + ".global",
        "--cache", join(staging, "npm-cache"),
      ];
      await checked(process.execPath, [npm, "ci", ...npmOptions], premiereDir);
      await checked(process.execPath, [join(premiereDir, "node_modules", "typescript", "bin", "tsc")], premiereDir);
      await checked(process.execPath, [npm, "ci", ...npmOptions, "--omit=dev"], premiereDir);
      await rm(npmConfig, { force: true });
      const cache = join(staging, "npm-cache");
      if (existsSync(cache) && dirname(realpathSync(cache)) === realpathSync(staging)) {
        await rm(cache, { recursive: true, force: true });
      }
    }

    const wheelhouse = process.env.UVMC_WHEELHOUSE;
    if (wheelhouse && (!isAbsolute(wheelhouse) || /^[\\/]{2}/.test(wheelhouse))) {
      throw new Error("Invalid local wheel directory.");
    }
    const wheelSources = wheelhouse
      ? ["--no-index", "--find-links", wheelhouse]
      : ["--index-url", acquisitionEndpoints.python];
    await checked(python, [
      "-I", "-m", "pip", "--isolated", "install", "--disable-pip-version-check", "--no-cache-dir",
      "--timeout", "15", "--retries", "1", ...wheelSources, "--only-binary=:all:", "--require-hashes",
      "-r", requirementsFile,
    ]);
    await checked(python, ["-m", "pip", "check"]);

    const counts = await verifyInstalled({
      ...(installPremiere ? { premiere: join(premiereDir, "dist", "cli.js") } : {}),
      resolve: join(resolveDir, "src", "server.py"),
      python,
    });

    await writeFile(temp, id, { flag: "wx", mode: 0o600 });
    await rename(temp, pointer);
    committed = true;
    let cleanupPending = false;
    if (previous) {
      try { await removeGeneration(previous); } catch { cleanupPending = true; }
    }
    return {
      installed: true,
      changed: true,
      upstreamTools: counts,
      cleanupPending,
      ...(!installPremiere ? { premiereSkipped: adapter.nativeEditorSupport("premiere").reason } : {}),
    };
  } finally {
    await rm(temp, { force: true });
    if (!committed) await removeGeneration(staging);
  }
}

export async function manageBackends(operation: "setup" | "repair" | "uninstall", sourceDir?: string) {
  const base = root();
  if (operation === "uninstall" && !existsSync(base)) return { installed: false, changed: false };
  await mkdir(base, { recursive: true, mode: 0o700 });
  const lock = join(base, "backend-install-lock");
  try {
    await mkdir(lock, { mode: 0o700 });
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
