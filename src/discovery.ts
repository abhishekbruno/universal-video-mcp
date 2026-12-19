import { execFile } from "node:child_process";
import { readdirSync, statSync } from "node:fs";
import { isAbsolute, join, basename } from "node:path";
import { promisify } from "node:util";
import { applications, type Application } from "./backends.js";

const execute = promisify(execFile);
const filenames: Record<Application, string> = { premiere: "Adobe Premiere Pro.exe", resolve: "Resolve.exe" };

type Candidate = { executable: string; version?: string; source: string };

export async function discoverApplications() {
  const found = new Map<Application, Candidate[]>();
  const diagnostics: string[] = [];
  function add(app: Application, candidate: Candidate) {
    const path = candidate.executable;
    if (!isAbsolute(path) || basename(path).toLowerCase() !== filenames[app].toLowerCase() ||
        !statSync(path, { throwIfNoEntry: false })?.isFile()) return false;
    const existing = found.get(app) ?? [];
    if (!existing.some(item => item.executable.toLowerCase() === path.toLowerCase())) {
      existing.push(candidate);
      found.set(app, existing);
    }
    return true;
  }

  if (process.platform === "win32") {
    for (const app of applications) {
      const path = process.env[app === "premiere" ? "UVMC_PREMIERE_EXE" : "UVMC_RESOLVE_EXE"];
      if (path && !add(app, { executable: path, source: "operator" })) diagnostics.push(`Invalid ${app} executable override.`);
    }
    const programs = new Set([process.env.ProgramW6432, process.env.ProgramFiles].filter(Boolean));
    for (const directory of programs) {
      if (!directory) continue;
      const programs = directory;
      const adobe = join(programs, "Adobe");
      if (statSync(adobe, { throwIfNoEntry: false })?.isDirectory()) {
        for (const child of readdirSync(adobe, { withFileTypes: true })) {
          if (child.isDirectory() && /^Adobe Premiere Pro(?: |$)/i.test(child.name)) {
            add("premiere", { executable: join(adobe, child.name, filenames.premiere), source: "standard-path" });
          }
        }
      }
      add("resolve", { executable: join(programs, "Blackmagic Design", "DaVinci Resolve", filenames.resolve), source: "standard-path" });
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
      const powershell = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
      const { stdout } = await execute(powershell, ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(command, "utf16le").toString("base64")], { timeout: 7000, windowsHide: true });
      for (const line of stdout.trim().split(/\r?\n/).filter(Boolean)) {
        const result = JSON.parse(line) as Candidate;
        if (typeof result.executable !== "string") continue;
        const app = basename(result.executable).toLowerCase() === filenames.premiere.toLowerCase() ? "premiere" : "resolve";
        add(app, result);
      }
    } catch {
      diagnostics.push("Windows process or registry discovery could not complete.");
    }
  } else {
    diagnostics.push("Native application discovery is currently Windows-only.");
  }
  return {
    applications: applications.map(application => ({ application, candidates: found.get(application) ?? [] })),
    diagnostics,
  };
}
