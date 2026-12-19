import { execFile } from "node:child_process";
import { accessSync, constants, existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { statfs } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join } from "node:path";
import { promisify } from "node:util";
import { applications, type Application } from "./backends.js";

const defaultExec = promisify(execFile);

export type OperatingSystem = "windows" | "macos" | "linux" | "unknown";

export type NativeEditorSupport = {
  supported: boolean;
  automationInterface: string;
  reason?: string;
};

export type EditorCandidate = {
  executable: string;
  version?: string;
  source: string;
};

export type ResolveConnectorPaths = {
  scriptApi?: string;
  scriptLibrary?: string;
  processEnvironment?: {
    RESOLVE_SCRIPT_API: string;
    RESOLVE_SCRIPT_LIB: string;
  };
};

export type RawGpuProbeEntry = {
  vendorHint: string;
  nameHint?: string;
  memoryBytes?: number | null;
  sharedMemoryBytes?: number | null;
  unifiedMemory?: boolean;
  driverStatus?: "compatible" | "incompatible" | "unknown";
  virtual?: boolean;
  deviceNodePresent?: boolean;
};

export type VirtualizationProbe = {
  virtualized: boolean;
  kind: "none" | "vm" | "container" | "unknown";
};

export type StorageProbe = {
  totalBytes: number | null;
  availableBytes: number | null;
};

export type ExecFn = (
  file: string,
  args: string[],
  options?: { timeout?: number; windowsHide?: boolean },
) => Promise<{ stdout: string; stderr: string }>;

export interface PlatformAdapter {
  readonly os: OperatingSystem;
  readonly nodePlatform: string;
  managedInstallerSupported(arch: string): boolean;
  managedHomeDir(env?: NodeJS.ProcessEnv): string;
  managedResolveRequirementsFile(arch: string): string;
  pythonLaunchCandidates(arch: string): Array<{ command: string; prefixArgs: string[] }>;
  discoverNpmCliPath(execPath: string): string | undefined;
  pipNullConfigPath(): string;
  nativeEditorSupport(app: Application): NativeEditorSupport;
  editorExecutableNames(app: Application): string[];
  managedPythonPath(venvDir: string): string;
  discoverApplications(
    env?: NodeJS.ProcessEnv,
    exec?: ExecFn,
  ): Promise<{ applications: { application: Application; candidates: EditorCandidate[] }[]; diagnostics: string[] }>;
  resolveConnectorPaths(env?: NodeJS.ProcessEnv): ResolveConnectorPaths;
  probeGraphicsDevices(exec?: ExecFn): Promise<RawGpuProbeEntry[]>;
  probeVirtualization(exec?: ExecFn): Promise<VirtualizationProbe>;
  probeHardwareSnapshot?(exec?: ExecFn): Promise<{ graphics: RawGpuProbeEntry[]; virtualization: VirtualizationProbe }>;
  probeAvailableMemoryBytes?(exec?: ExecFn): Promise<number | null>;
  probeStorage(targetPath?: string): Promise<StorageProbe>;
}

const VM_KEYWORDS = [
  "vmware",
  "virtualbox",
  "vbox",
  "qemu",
  "kvm",
  "hyper-v",
  "xen",
  "parallels",
  "amazon ec2",
  "google compute",
  "bhyve",
  "bochs",
  "virtual machine",
];

const VIRTUAL_GPU_KEYWORDS = [
  "microsoft basic display",
  "microsoft hyper-v",
  "vmware",
  "virtualbox",
  "qxl",
  "virtio",
  "parallels",
  "llvmpipe",
  "swiftshader",
  "red hat",
  "bochs",
];

function isReadableFile(path: string): boolean {
  try {
    accessSync(path, constants.R_OK);
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

function isExistingFile(path: string): boolean {
  return Boolean(statSync(path, { throwIfNoEntry: false })?.isFile());
}

function isDirectory(path: string): boolean {
  return Boolean(statSync(path, { throwIfNoEntry: false })?.isDirectory());
}

function runExec(exec: ExecFn | undefined, file: string, args: string[], timeout: number) {
  if (exec) return exec(file, args, { timeout, windowsHide: true });
  return defaultExec(file, args, { timeout, windowsHide: true, encoding: "utf8" });
}

function matchesAnyKeyword(value: string | undefined, keywords: string[]): boolean {
  if (!value) return false;
  const lower = value.toLowerCase();
  return keywords.some(keyword => lower.includes(keyword));
}

function inferVendorFromPciOrText(pnpId: string | undefined, compat: string | undefined, name: string | undefined): string {
  const combined = `${pnpId ?? ""} ${compat ?? ""} ${name ?? ""}`.toLowerCase();
  if (/ven_10de|0x10de|\bnvidia\b/.test(combined)) return "nvidia";
  if (/ven_1002|0x1002|\bamd\b|\bati\b|\bradeon\b|\badvanced micro devices\b/.test(combined)) return "amd";
  if (/ven_8086|0x8086|\bintel\b/.test(combined)) return "intel";
  if (/\bapple\b/.test(combined)) return "apple";
  return compat?.trim() || "unknown";
}

function normalizeDriverStatus(status: string | undefined): "compatible" | "incompatible" | "unknown" {
  if (!status) return "unknown";
  const lower = status.toLowerCase();
  if (lower === "ok" || lower === "degraded") return lower === "ok" ? "compatible" : "incompatible";
  if (lower === "error") return "incompatible";
  return "unknown";
}

async function defaultProbeStorage(targetPath?: string): Promise<StorageProbe> {
  try {
    const info = await statfs(targetPath ?? process.cwd());
    const bsize = Number(info.bsize);
    const blocks = Number(info.blocks);
    const bavail = Number(info.bavail);
    if (!Number.isFinite(bsize) || bsize <= 0) return { totalBytes: null, availableBytes: null };
    return {
      totalBytes: Number.isFinite(blocks) ? Math.max(0, Math.round(blocks * bsize)) : null,
      availableBytes: Number.isFinite(bavail) ? Math.max(0, Math.round(bavail * bsize)) : null,
    };
  } catch {
    return { totalBytes: null, availableBytes: null };
  }
}

function createCandidateCollector(allowedNames: Record<Application, string[]>, caseInsensitive: boolean) {
  const found = new Map<Application, EditorCandidate[]>();
  const normalize = (value: string) => (caseInsensitive ? value.toLowerCase() : value);

  function add(app: Application, candidate: EditorCandidate): boolean {
    const path = candidate.executable;
    if (!path || !isAbsolute(path)) return false;
    const base = normalize(basename(path));
    const names = allowedNames[app].map(normalize);
    const matchesName = app === "premiere" && !caseInsensitive
      ? names.some(name => base === name) || /^Adobe Premiere Pro(?: |$)/i.test(basename(path))
      : names.includes(base);
    if (!matchesName || !isExistingFile(path)) return false;
    const existing = found.get(app) ?? [];
    if (!existing.some(item => normalize(item.executable) === normalize(path))) {
      existing.push(candidate);
      found.set(app, existing);
    }
    return true;
  }

  return { found, add };
}

function finalizeDiscovery(found: Map<Application, EditorCandidate[]>, diagnostics: string[]) {
  return {
    applications: applications.map(application => ({ application, candidates: found.get(application) ?? [] })),
    diagnostics,
  };
}

function parseWindowsGpuRows(raw: unknown): RawGpuProbeEntry[] {
  if (!raw) return [];
  const rows = Array.isArray(raw) ? raw : [raw];
  const entries: RawGpuProbeEntry[] = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const record = row as Record<string, unknown>;
    const compat = typeof record.AdapterCompatibility === "string" ? record.AdapterCompatibility : undefined;
    const name = typeof record.Name === "string" ? record.Name : undefined;
    const pnpId = typeof record.PNPDeviceID === "string" ? record.PNPDeviceID : undefined;
    const status = typeof record.Status === "string" ? record.Status : undefined;
    const ram = typeof record.AdapterRAM === "number" && Number.isFinite(record.AdapterRAM) && record.AdapterRAM > 0
      ? record.AdapterRAM
      : null;
    const vendorHint = inferVendorFromPciOrText(pnpId, compat, name);
    const isVirtual = matchesAnyKeyword(name, VIRTUAL_GPU_KEYWORDS) || matchesAnyKeyword(compat, VIRTUAL_GPU_KEYWORDS);
    entries.push({
      vendorHint,
      nameHint: name,
      memoryBytes: ram,
      sharedMemoryBytes: null,
      unifiedMemory: false,
      driverStatus: normalizeDriverStatus(status),
      virtual: isVirtual,
      deviceNodePresent: true,
    });
  }
  return entries;
}

function parseWindowsVirtualization(raw: unknown): VirtualizationProbe {
  if (!raw || typeof raw !== "object") return { virtualized: false, kind: "unknown" };
  const record = raw as Record<string, unknown>;
  const manufacturer = typeof record.Manufacturer === "string" ? record.Manufacturer.toLowerCase() : "";
  const model = typeof record.Model === "string" ? record.Model.toLowerCase() : "";
  const combined = `${manufacturer} ${model}`;
  if (matchesAnyKeyword(combined, VM_KEYWORDS) || (manufacturer.includes("microsoft") && model.includes("virtual"))) {
    return { virtualized: true, kind: "vm" };
  }
  return { virtualized: false, kind: "none" };
}

function defaultDiscoverNpmCli(execPath: string): string | undefined {
  const binDir = dirname(execPath);
  const candidates = [
    join(binDir, "node_modules", "npm", "bin", "npm-cli.js"),
    join(binDir, "..", "lib", "node_modules", "npm", "bin", "npm-cli.js"),
  ];
  return candidates.find(candidate => isExistingFile(candidate));
}

function customBackendHome(env: NodeJS.ProcessEnv): string | undefined {
  const override = env.UVMC_BACKEND_HOME;
  if (!override) return undefined;
  if (!isAbsolute(override)) throw new Error("Backend home must be absolute.");
  return override;
}

export function createWindowsAdapter(): PlatformAdapter {
  const filenames: Record<Application, string[]> = {
    premiere: ["Adobe Premiere Pro.exe"],
    resolve: ["Resolve.exe"],
  };

  return {
    os: "windows",
    nodePlatform: "win32",
    managedInstallerSupported(arch: string) {
      return arch === "x64" || arch === "arm64";
    },
    managedHomeDir(env: NodeJS.ProcessEnv = process.env) {
      return customBackendHome(env) ?? join(homedir(), ".universal-video-mcp");
    },
    managedResolveRequirementsFile(arch: string) {
      return arch === "arm64" ? "resolve-windows-arm64.txt" : "resolve-windows-x64.txt";
    },
    pythonLaunchCandidates(arch: string) {
      if (arch === "arm64") {
        return [
          { command: "py.exe", prefixArgs: ["-3.12-arm64"] },
          { command: "py.exe", prefixArgs: ["-3.12"] },
          { command: "python3.12", prefixArgs: [] },
          { command: "python.exe", prefixArgs: [] },
        ];
      }
      return [
        { command: "py.exe", prefixArgs: ["-3.12-64"] },
        { command: "py.exe", prefixArgs: ["-3.12"] },
        { command: "python3.12", prefixArgs: [] },
        { command: "python.exe", prefixArgs: [] },
      ];
    },
    discoverNpmCliPath: defaultDiscoverNpmCli,
    pipNullConfigPath() {
      return "NUL";
    },
    nativeEditorSupport(app: Application): NativeEditorSupport {
      if (app === "premiere") {
        return { supported: true, automationInterface: "CEP / UXP" };
      }
      return { supported: true, automationInterface: "Resolve Python Scripting API (fusionscript.dll)" };
    },
    editorExecutableNames(app: Application) {
      return [...filenames[app]];
    },
    managedPythonPath(venvDir: string) {
      return join(venvDir, "Scripts", "python.exe");
    },
    async discoverApplications(env: NodeJS.ProcessEnv = process.env, exec?: ExecFn) {
      const { found, add } = createCandidateCollector(filenames, true);
      const diagnostics: string[] = [];

      for (const app of applications) {
        const path = env[app === "premiere" ? "UVMC_PREMIERE_EXE" : "UVMC_RESOLVE_EXE"];
        if (path && !add(app, { executable: path, source: "operator" })) {
          diagnostics.push(`Invalid ${app} executable override.`);
        }
      }

      const programDirs = new Set([env.ProgramW6432, env.ProgramFiles].filter(Boolean));
      for (const directory of programDirs) {
        if (!directory) continue;
        const adobe = join(directory, "Adobe");
        if (isDirectory(adobe)) {
          try {
            for (const child of readdirSync(adobe, { withFileTypes: true })) {
              if (child.isDirectory() && /^Adobe Premiere Pro(?: |$)/i.test(child.name)) {
                add("premiere", { executable: join(adobe, child.name, filenames.premiere[0]), source: "standard-path" });
              }
            }
          } catch {
            diagnostics.push("Could not enumerate standard Adobe installation directory.");
          }
        }
        add("resolve", { executable: join(directory, "Blackmagic Design", "DaVinci Resolve", filenames.resolve[0]), source: "standard-path" });
      }

      const command = [
        `$ProgressPreference = "SilentlyContinue"; Get-CimInstance Win32_Process -ErrorAction Stop -Filter "Name = 'Adobe Premiere Pro.exe' OR Name = 'Resolve.exe'" |`,
        'ForEach-Object { @{ executable=$_.ExecutablePath; source="process" } | ConvertTo-Json -Compress };',
        '$roots=@("HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*","HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*","HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*");',
        'Get-ItemProperty $roots -ErrorAction SilentlyContinue | Where-Object { $_.InstallLocation -and $_.DisplayName -match "^(Adobe Premiere Pro|DaVinci Resolve)" } |',
        'ForEach-Object { $exe=if($_.DisplayName -match "^Adobe") {"Adobe Premiere Pro.exe"} else {"Resolve.exe"}; @{ executable=(Join-Path $_.InstallLocation $exe); version=$_.DisplayVersion; source="registry" } | ConvertTo-Json -Compress }',
        '; foreach ($root in @("HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\App Paths","HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\App Paths")) {',
        'foreach ($file in @("Adobe Premiere Pro.exe","Resolve.exe")) {',
        '$key = Get-Item -LiteralPath (Join-Path $root $file) -ErrorAction SilentlyContinue;',
        'if ($key) { @{ executable=$key.GetValue(""); source="app-paths" } | ConvertTo-Json -Compress } } }; exit 0',
      ].join(" ");
      try {
        const powershell = join(env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
        const { stdout } = await runExec(
          exec,
          powershell,
          ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(command, "utf16le").toString("base64")],
          7000,
        );
        for (const line of stdout.trim().split(/\r?\n/).filter(Boolean)) {
          const result = JSON.parse(line) as EditorCandidate;
          if (typeof result.executable !== "string") continue;
          const app = basename(result.executable).toLowerCase() === filenames.premiere[0].toLowerCase() ? "premiere" : "resolve";
          add(app, result);
        }
      } catch {
        diagnostics.push("Windows process or registry discovery could not complete.");
      }

      return finalizeDiscovery(found, diagnostics);
    },
    resolveConnectorPaths(env: NodeJS.ProcessEnv = process.env): ResolveConnectorPaths {
      const executable = env.UVMC_RESOLVE_EXE;
      const files = env.ProgramW6432 ?? env.ProgramFiles;
      const data = env.ProgramData ?? env.PROGRAMDATA;
      const installation = executable && isAbsolute(executable) &&
        basename(executable).toLowerCase() === "resolve.exe" && isReadableFile(executable)
        ? dirname(executable)
        : files && join(files, "Blackmagic Design", "DaVinci Resolve");
      const api = env.UVMC_RESOLVE_SCRIPT_API ?? (data && join(data, "Blackmagic Design", "DaVinci Resolve", "Support", "Developer", "Scripting"));
      const library = installation && join(installation, "fusionscript.dll");
      const modulePath = api && isAbsolute(api) && join(api, "Modules", "DaVinciResolveScript.py");
      const scriptApi = modulePath && isReadableFile(modulePath) ? api : undefined;
      const scriptLibrary = library && isAbsolute(library) && isReadableFile(library) ? library : undefined;
      const processEnvironment = scriptApi && scriptLibrary
        ? { RESOLVE_SCRIPT_API: scriptApi, RESOLVE_SCRIPT_LIB: scriptLibrary }
        : undefined;
      return { scriptApi, scriptLibrary, processEnvironment };
    },
    async probeGraphicsDevices(exec?: ExecFn): Promise<RawGpuProbeEntry[]> {
      const command = [
        '$ProgressPreference = "SilentlyContinue";',
        'Get-CimInstance Win32_VideoController -ErrorAction Stop |',
        'Select-Object AdapterCompatibility, Name, AdapterRAM, Status, PNPDeviceID |',
        'ConvertTo-Json -Compress',
      ].join(" ");
      try {
        const powershell = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
        const { stdout } = await runExec(
          exec,
          powershell,
          ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(command, "utf16le").toString("base64")],
          5000,
        );
        const trimmed = stdout.trim();
        if (!trimmed) return [];
        return parseWindowsGpuRows(JSON.parse(trimmed));
      } catch {
        return [];
      }
    },
    async probeVirtualization(exec?: ExecFn): Promise<VirtualizationProbe> {
      const command = [
        '$ProgressPreference = "SilentlyContinue";',
        'Get-CimInstance Win32_ComputerSystem -ErrorAction Stop |',
        'Select-Object Manufacturer, Model, HypervisorPresent |',
        'ConvertTo-Json -Compress',
      ].join(" ");
      try {
        const powershell = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
        const { stdout } = await runExec(
          exec,
          powershell,
          ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(command, "utf16le").toString("base64")],
          5000,
        );
        const trimmed = stdout.trim();
        if (!trimmed) return { virtualized: false, kind: "unknown" };
        return parseWindowsVirtualization(JSON.parse(trimmed));
      } catch {
        return { virtualized: false, kind: "unknown" };
      }
    },
    async probeHardwareSnapshot(exec?: ExecFn): Promise<{ graphics: RawGpuProbeEntry[]; virtualization: VirtualizationProbe }> {
      const command = [
        '$ProgressPreference = "SilentlyContinue";',
        '$g = @(Get-CimInstance Win32_VideoController -ErrorAction SilentlyContinue | Select-Object AdapterCompatibility, Name, AdapterRAM, Status, PNPDeviceID);',
        '$c = Get-CimInstance Win32_ComputerSystem -ErrorAction SilentlyContinue | Select-Object Manufacturer, Model, HypervisorPresent;',
        '@{ graphics=$g; computer=$c } | ConvertTo-Json -Depth 4 -Compress',
      ].join(" ");
      try {
        const powershell = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
        const { stdout } = await runExec(
          exec,
          powershell,
          ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(command, "utf16le").toString("base64")],
          6000,
        );
        const trimmed = stdout.trim();
        if (!trimmed) return { graphics: [], virtualization: { virtualized: false, kind: "unknown" } };
        const parsed = JSON.parse(trimmed) as { graphics?: unknown; computer?: unknown };
        return {
          graphics: parseWindowsGpuRows(parsed.graphics),
          virtualization: parseWindowsVirtualization(parsed.computer),
        };
      } catch {
        return { graphics: [], virtualization: { virtualized: false, kind: "unknown" } };
      }
    },
    probeStorage: defaultProbeStorage,
  };
}

export function createMacOSAdapter(): PlatformAdapter {
  const filenames: Record<Application, string[]> = {
    premiere: ["Adobe Premiere Pro"],
    resolve: ["Resolve"],
  };

  return {
    os: "macos",
    nodePlatform: "darwin",
    managedInstallerSupported(arch: string) {
      return arch === "x64" || arch === "arm64";
    },
    managedHomeDir(env: NodeJS.ProcessEnv = process.env) {
      return customBackendHome(env) ?? join(homedir(), "Library", "Application Support", "universal-video-mcp");
    },
    managedResolveRequirementsFile() {
      return "resolve-posix.txt";
    },
    pythonLaunchCandidates() {
      return [
        { command: "python3.12", prefixArgs: [] },
        { command: "python3", prefixArgs: [] },
        { command: "python", prefixArgs: [] },
      ];
    },
    discoverNpmCliPath: defaultDiscoverNpmCli,
    pipNullConfigPath() {
      return "/dev/null";
    },
    nativeEditorSupport(app: Application): NativeEditorSupport {
      if (app === "premiere") {
        return { supported: true, automationInterface: "CEP / UXP" };
      }
      return { supported: true, automationInterface: "Resolve Python Scripting API (fusionscript.so)" };
    },
    editorExecutableNames(app: Application) {
      return [...filenames[app]];
    },
    managedPythonPath(venvDir: string) {
      return join(venvDir, "bin", "python3");
    },
    async discoverApplications(env: NodeJS.ProcessEnv = process.env) {
      const { found, add } = createCandidateCollector(filenames, false);
      const diagnostics: string[] = [];

      for (const app of applications) {
        const path = env[app === "premiere" ? "UVMC_PREMIERE_EXE" : "UVMC_RESOLVE_EXE"];
        if (path && !add(app, { executable: path, source: "operator" })) {
          diagnostics.push(`Invalid ${app} executable override.`);
        }
      }

      const appsDir = "/Applications";
      if (isDirectory(appsDir)) {
        try {
          for (const entry of readdirSync(appsDir, { withFileTypes: true })) {
            if (entry.isDirectory() && /^Adobe Premiere Pro(?: |$)/i.test(entry.name)) {
              const bundleDir = join(appsDir, entry.name);
              const candidateApp = join(bundleDir, `${entry.name}.app`, "Contents", "MacOS", entry.name);
              add("premiere", { executable: candidateApp, source: "standard-path" });
            }
          }
        } catch {
          diagnostics.push("Could not enumerate /Applications for Premiere Pro.");
        }
      }
      add("resolve", {
        executable: "/Applications/DaVinci Resolve/DaVinci Resolve.app/Contents/MacOS/Resolve",
        source: "standard-path",
      });

      return finalizeDiscovery(found, diagnostics);
    },
    resolveConnectorPaths(env: NodeJS.ProcessEnv = process.env): ResolveConnectorPaths {
      const executable = env.UVMC_RESOLVE_EXE;
      const defaultApi = "/Library/Application Support/Blackmagic Design/DaVinci Resolve/Developer/Scripting";
      const api = env.UVMC_RESOLVE_SCRIPT_API ?? defaultApi;
      const library = executable && isAbsolute(executable) && basename(executable) === "Resolve" && isReadableFile(executable)
        ? join(dirname(dirname(executable)), "Libraries", "Fusion", "fusionscript.so")
        : "/Applications/DaVinci Resolve/DaVinci Resolve.app/Contents/Libraries/Fusion/fusionscript.so";
      const modulePath = api && isAbsolute(api) && join(api, "Modules", "DaVinciResolveScript.py");
      const scriptApi = modulePath && isReadableFile(modulePath) ? api : undefined;
      const scriptLibrary = library && isAbsolute(library) && isReadableFile(library) ? library : undefined;
      const processEnvironment = scriptApi && scriptLibrary
        ? { RESOLVE_SCRIPT_API: scriptApi, RESOLVE_SCRIPT_LIB: scriptLibrary }
        : undefined;
      return { scriptApi, scriptLibrary, processEnvironment };
    },
    async probeGraphicsDevices(exec?: ExecFn): Promise<RawGpuProbeEntry[]> {
      try {
        const { stdout } = await runExec(exec, "system_profiler", ["SPDisplaysDataType", "-json"], 5000);
        const parsed = JSON.parse(stdout) as { SPDisplaysDataType?: Array<Record<string, unknown>> };
        const items = Array.isArray(parsed.SPDisplaysDataType) ? parsed.SPDisplaysDataType : [];
        return items.map(item => {
          const model = typeof item.sppci_model === "string" ? item.sppci_model : "";
          const vendorRaw = typeof item.spdisplays_vendor === "string" ? item.spdisplays_vendor : model;
          const vramText = typeof item.spdisplays_vram === "string" ? item.spdisplays_vram
            : typeof item.spdisplays_vram_shared === "string" ? item.spdisplays_vram_shared : "";
          const memMatch = vramText.match(/(\d+(?:\.\d+)?)\s*(GB|MB)/i);
          let memoryBytes: number | null = null;
          if (memMatch) {
            const value = Number(memMatch[1]);
            memoryBytes = memMatch[2].toUpperCase() === "GB"
              ? Math.round(value * 1024 * 1024 * 1024)
              : Math.round(value * 1024 * 1024);
          }
          const isApple = /apple/i.test(vendorRaw) || /apple/i.test(model);
          return {
            vendorHint: isApple ? "apple" : inferVendorFromPciOrText(undefined, vendorRaw, model),
            nameHint: model,
            memoryBytes: isApple ? null : memoryBytes,
            sharedMemoryBytes: isApple ? memoryBytes : null,
            unifiedMemory: isApple,
            driverStatus: "compatible",
            virtual: matchesAnyKeyword(model, VIRTUAL_GPU_KEYWORDS),
            deviceNodePresent: true,
          };
        });
      } catch {
        return [];
      }
    },
    async probeVirtualization(exec?: ExecFn): Promise<VirtualizationProbe> {
      try {
        const { stdout } = await runExec(exec, "sysctl", ["-n", "kern.hv_vmm_present"], 3000);
        const val = stdout.trim();
        if (val === "1") return { virtualized: true, kind: "vm" };
        if (val === "0") return { virtualized: false, kind: "none" };
        return { virtualized: false, kind: "unknown" };
      } catch {
        return { virtualized: false, kind: "unknown" };
      }
    },
    async probeAvailableMemoryBytes(exec?: ExecFn): Promise<number | null> {
      try {
        const { stdout } = await runExec(exec, "vm_stat", [], 3000);
        const pageSizeMatch = stdout.match(/page size of (\d+) bytes/i);
        const pageSize = pageSizeMatch ? Number(pageSizeMatch[1]) : 4096;
        if (!Number.isFinite(pageSize) || pageSize <= 0) return null;
        let pages = 0;
        let matched = false;
        for (const label of ["Pages free", "Pages inactive", "Pages speculative", "Pages purgeable"]) {
          const m = stdout.match(new RegExp(`${label}:\\s*(\\d+)`, "i"));
          if (m) {
            pages += Number(m[1]);
            matched = true;
          }
        }
        return matched ? pages * pageSize : null;
      } catch {
        return null;
      }
    },
    probeStorage: defaultProbeStorage,
  };
}

export function createLinuxAdapter(): PlatformAdapter {
  const filenames: Record<Application, string[]> = {
    premiere: [],
    resolve: ["resolve"],
  };

  return {
    os: "linux",
    nodePlatform: "linux",
    managedInstallerSupported(arch: string) {
      return arch === "x64" || arch === "arm64";
    },
    managedHomeDir(env: NodeJS.ProcessEnv = process.env) {
      const custom = customBackendHome(env);
      if (custom) return custom;
      const xdg = env.XDG_DATA_HOME && isAbsolute(env.XDG_DATA_HOME)
        ? env.XDG_DATA_HOME
        : join(homedir(), ".local", "share");
      return join(xdg, "universal-video-mcp");
    },
    managedResolveRequirementsFile() {
      return "resolve-posix.txt";
    },
    pythonLaunchCandidates() {
      return [
        { command: "python3.12", prefixArgs: [] },
        { command: "python3", prefixArgs: [] },
        { command: "python", prefixArgs: [] },
      ];
    },
    discoverNpmCliPath: defaultDiscoverNpmCli,
    pipNullConfigPath() {
      return "/dev/null";
    },
    nativeEditorSupport(app: Application): NativeEditorSupport {
      if (app === "premiere") {
        return {
          supported: false,
          automationInterface: "unavailable",
          reason: "Adobe Premiere Pro is not available on Linux.",
        };
      }
      return { supported: true, automationInterface: "Resolve Python Scripting API (fusionscript.so)" };
    },
    editorExecutableNames(app: Application) {
      return [...filenames[app]];
    },
    managedPythonPath(venvDir: string) {
      return join(venvDir, "bin", "python3");
    },
    async discoverApplications(env: NodeJS.ProcessEnv = process.env) {
      const { found, add } = createCandidateCollector(filenames, false);
      const diagnostics: string[] = [
        "Adobe Premiere Pro is not available on Linux; only DaVinci Resolve discovery applies.",
      ];

      const resolveOverride = env.UVMC_RESOLVE_EXE;
      if (resolveOverride && !add("resolve", { executable: resolveOverride, source: "operator" })) {
        diagnostics.push("Invalid resolve executable override.");
      }
      add("resolve", { executable: "/opt/resolve/bin/resolve", source: "standard-path" });

      return finalizeDiscovery(found, diagnostics);
    },
    resolveConnectorPaths(env: NodeJS.ProcessEnv = process.env): ResolveConnectorPaths {
      const executable = env.UVMC_RESOLVE_EXE;
      const defaultApi = "/opt/resolve/Developer/Scripting";
      const api = env.UVMC_RESOLVE_SCRIPT_API ?? defaultApi;
      const library = executable && isAbsolute(executable) && basename(executable) === "resolve" && isReadableFile(executable)
        ? join(dirname(dirname(executable)), "libs", "Fusion", "fusionscript.so")
        : "/opt/resolve/libs/Fusion/fusionscript.so";
      const modulePath = api && isAbsolute(api) && join(api, "Modules", "DaVinciResolveScript.py");
      const scriptApi = modulePath && isReadableFile(modulePath) ? api : undefined;
      const scriptLibrary = library && isAbsolute(library) && isReadableFile(library) ? library : undefined;
      const processEnvironment = scriptApi && scriptLibrary
        ? { RESOLVE_SCRIPT_API: scriptApi, RESOLVE_SCRIPT_LIB: scriptLibrary }
        : undefined;
      return { scriptApi, scriptLibrary, processEnvironment };
    },
    async probeGraphicsDevices(exec?: ExecFn): Promise<RawGpuProbeEntry[]> {
      const entries: RawGpuProbeEntry[] = [];
      let renderNodePresent = false;
      try {
        if (isDirectory("/dev/dri")) {
          renderNodePresent = readdirSync("/dev/dri").some(name => /^renderD\d+$/.test(name));
        }
      } catch {
        renderNodePresent = false;
      }

      try {
        if (isDirectory("/sys/class/drm")) {
          const cards = readdirSync("/sys/class/drm").filter(name => /^card\d+$/.test(name));
          for (const card of cards) {
            const vendorFile = join("/sys/class/drm", card, "device", "vendor");
            if (!isReadableFile(vendorFile)) continue;
            const rawVendor = readFileSync(vendorFile, "utf8").trim().toLowerCase();
            const vendorHint = inferVendorFromPciOrText(rawVendor, rawVendor, undefined);
            entries.push({
              vendorHint,
              memoryBytes: null,
              sharedMemoryBytes: null,
              unifiedMemory: false,
              driverStatus: "unknown",
              virtual: rawVendor === "0x1af4" || rawVendor === "0x15ad" || rawVendor === "0x1234" || rawVendor === "0x1b36",
              deviceNodePresent: renderNodePresent,
            });
          }
        }
      } catch {
        // Fall through to lspci fallback.
      }

      if (!entries.length) {
        try {
          const { stdout } = await runExec(exec, "lspci", ["-nn"], 4000);
          for (const line of stdout.split(/\r?\n/)) {
            if (!/(?:VGA compatible controller|3D controller|Display controller)/i.test(line)) continue;
            const vendorHint = inferVendorFromPciOrText(line, line, line);
            entries.push({
              vendorHint,
              nameHint: line,
              memoryBytes: null,
              sharedMemoryBytes: null,
              unifiedMemory: false,
              driverStatus: "unknown",
              virtual: matchesAnyKeyword(line, VIRTUAL_GPU_KEYWORDS),
              deviceNodePresent: renderNodePresent,
            });
          }
        } catch {
          return [];
        }
      }

      return entries;
    },
    async probeVirtualization(): Promise<VirtualizationProbe> {
      try {
        if (existsSync("/.dockerenv") || existsSync("/run/.containerenv")) {
          return { virtualized: true, kind: "container" };
        }
        const dmiFiles = ["/sys/class/dmi/id/product_name", "/sys/class/dmi/id/sys_vendor"];
        for (const file of dmiFiles) {
          if (!isReadableFile(file)) continue;
          const text = readFileSync(file, "utf8").trim();
          if (matchesAnyKeyword(text, VM_KEYWORDS)) {
            return { virtualized: true, kind: "vm" };
          }
        }
        return { virtualized: false, kind: "none" };
      } catch {
        return { virtualized: false, kind: "unknown" };
      }
    },
    probeStorage: defaultProbeStorage,
  };
}

export function createFallbackAdapter(nodePlatform: string = process.platform): PlatformAdapter {
  return {
    os: "unknown",
    nodePlatform,
    managedInstallerSupported() {
      return false;
    },
    managedHomeDir(env: NodeJS.ProcessEnv = process.env) {
      return customBackendHome(env) ?? join(homedir(), ".universal-video-mcp");
    },
    managedResolveRequirementsFile() {
      return "resolve-posix.txt";
    },
    pythonLaunchCandidates() {
      return [
        { command: "python3.12", prefixArgs: [] },
        { command: "python3", prefixArgs: [] },
      ];
    },
    discoverNpmCliPath: defaultDiscoverNpmCli,
    pipNullConfigPath() {
      return "/dev/null";
    },
    nativeEditorSupport(): NativeEditorSupport {
      return {
        supported: false,
        automationInterface: "unavailable",
        reason: `Native editor integration is not supported on platform '${nodePlatform}'.`,
      };
    },
    editorExecutableNames() {
      return [];
    },
    managedPythonPath(venvDir: string) {
      return join(venvDir, "bin", "python3");
    },
    async discoverApplications() {
      return {
        applications: applications.map(application => ({ application, candidates: [] })),
        diagnostics: [`Native application discovery is not supported on platform '${nodePlatform}'.`],
      };
    },
    resolveConnectorPaths(): ResolveConnectorPaths {
      return {};
    },
    async probeGraphicsDevices(): Promise<RawGpuProbeEntry[]> {
      return [];
    },
    async probeVirtualization(): Promise<VirtualizationProbe> {
      return { virtualized: false, kind: "unknown" };
    },
    probeStorage: defaultProbeStorage,
  };
}

export function getPlatformAdapter(platform: string = process.platform): PlatformAdapter {
  if (platform === "win32") return createWindowsAdapter();
  if (platform === "darwin") return createMacOSAdapter();
  if (platform === "linux") return createLinuxAdapter();
  return createFallbackAdapter(platform);
}
