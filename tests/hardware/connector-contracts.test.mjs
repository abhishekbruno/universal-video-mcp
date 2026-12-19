import assert from "node:assert/strict";
import { test } from "node:test";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import {
  PREMIERE_FIXTURES,
  RESOLVE_FIXTURES,
  SimulatedEditorEnvironment,
  validatePremiereCompatibility,
  validateResolveCompatibility,
} from "../../dist/connector-sim.js";

const execute = promisify(execFile);
const cliEntry = fileURLToPath(new URL("../../dist/cli.js", import.meta.url));
const fixtureEntry = fileURLToPath(new URL("../fixture.mjs", import.meta.url));

test("dynamic capability registration exposes only active editor tools over STDIO", async () => {
  // 1. Standalone (no editor backends configured)
  const standaloneClient = new Client({ name: "cap-standalone", version: "1.0.0" });
  const emptyHome = await mkdtemp(join(tmpdir(), "uvmc-cap-empty-"));
  try {
    await standaloneClient.connect(new StdioClientTransport({
      command: process.execPath,
      args: [cliEntry],
      env: { UVMC_BACKEND_HOME: emptyHome },
    }));
    const list = (await standaloneClient.listTools()).tools;
    assert.ok(list.some(t => t.name === "bridge_capabilities"));
    assert.equal(list.some(t => t.name.startsWith("premiere_")), false);
    assert.equal(list.some(t => t.name.startsWith("resolve_")), false);

    const caps = await standaloneClient.callTool({ name: "bridge_capabilities", arguments: {} });
    assert.equal(caps.structuredContent.exposedEditors.premiere, false);
    assert.equal(caps.structuredContent.exposedEditors.resolve, false);
    assert.ok(caps.structuredContent.guidance.length >= 1);
    assert.equal(
      caps.structuredContent.subsystems.filter(s => s.availability === "always").every(s => s.active),
      true,
    );
  } finally {
    await standaloneClient.close();
    await rm(emptyHome, { recursive: true, force: true });
  }

  // 2. Resolve-only
  const resolveClient = new Client({ name: "cap-resolve", version: "1.0.0" });
  try {
    await resolveClient.connect(new StdioClientTransport({
      command: process.execPath,
      args: [cliEntry],
      env: {
        UVMC_RESOLVE_ENTRY: fixtureEntry,
        UVMC_RESOLVE_PYTHON: process.execPath,
      },
    }));
    const list = (await resolveClient.listTools()).tools;
    assert.equal(list.some(t => t.name.startsWith("resolve_")), true);
    assert.equal(list.some(t => t.name.startsWith("premiere_")), false);
  } finally {
    await resolveClient.close();
  }
});

test("standalone setup succeeds cleanly without editors while explicit --archives stays fail-closed", async () => {
  const dir = await mkdtemp(join(tmpdir(), "uvmc-standalone-setup-"));
  const emptyArchives = join(dir, "empty-archives");
  const fakeProfile = join(dir, "fake-home");
  try {
    // Isolate HOME/USERPROFILE so Downloads contains no pinned archives.
    const { stdout } = await execute(process.execPath, [cliEntry, "setup"], {
      env: {
        ...process.env,
        UVMC_BACKEND_HOME: join(dir, "managed"),
        USERPROFILE: fakeProfile,
        HOME: fakeProfile,
      },
    });
    const parsed = JSON.parse(stdout);
    assert.equal(parsed.status, "READY_STANDALONE");
    assert.ok(["standalone", "media-enabled"].includes(parsed.mode));
    assert.equal(parsed.backends.installed, false);

    // Explicit --archives with missing/empty dir MUST fail closed.
    await writeFile(join(dir, "placeholder"), "");
    await assert.rejects(
      execute(process.execPath, [cliEntry, "setup", "--archives", emptyArchives], {
        env: { ...process.env, UVMC_BACKEND_HOME: join(dir, "managed") },
      }),
      error => error.stderr.includes("BACKEND_MANAGEMENT_FAILED"),
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("portable certify harness runs without editors and exports sanitized JSON and Markdown", async () => {
  const statusOut = await execute(process.execPath, [cliEntry, "certify", "--status"]);
  const status = JSON.parse(statusOut.stdout);
  assert.equal(status.externalReportsReceived, 0);
  assert.equal(status.privacy.autoTransmitted, false);
  assert.equal(status.editors.length, 2);

  const dir = await mkdtemp(join(tmpdir(), "uvmc-certify-out-"));
  try {
    const outDir = join(dir, "reports");
    const exportRes = await execute(process.execPath, [
      cliEntry, "certify", "--editor", "premiere", "--output", outDir, "--confirm",
    ]);
    const summary = JSON.parse(exportRes.stdout);
    assert.equal(summary.exported, true);
    assert.equal(summary.editor, "premiere");

    const jsonText = await readFile(join(outDir, "certification-premiere.json"), "utf8");
    const mdText = await readFile(join(outDir, "certification-premiere.md"), "utf8");
    const report = JSON.parse(jsonText);
    assert.equal(report.verificationMode, "EXTERNAL_LIVE_HARNESS");
    assert.equal(report.steps.length, 12);
    assert.equal(report.privacy.autoTransmitted, false);
    assert.equal(jsonText.includes(dir), false);
    assert.equal(mdText.includes(dir), false);
    assert.match(mdText, /External Certification Report — premiere/);

    // Refuse overwrite
    await assert.rejects(
      execute(process.execPath, [cliEntry, "certify", "--editor", "premiere", "--output", outDir, "--confirm"]),
      error => error.stderr.includes("CERTIFY_FAILED"),
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("official compatibility validators and simulated editor lifecycle enforce contracts (SIMULATED_ONLY)", () => {
  // Premiere compatibility against official Adobe UXP v5 / CEP docs
  assert.equal(validatePremiereCompatibility({ type: "uxp", manifestVersion: 5, minAppVersion: "25.6.0", platform: "win32" }).compatible, true);
  assert.equal(validatePremiereCompatibility({ type: "uxp", manifestVersion: 4, minAppVersion: "25.6.0", platform: "win32" }).compatible, false);
  assert.equal(validatePremiereCompatibility({ type: "uxp", manifestVersion: 5, minAppVersion: "25.5.0", platform: "win32" }).compatible, false);
  assert.equal(validatePremiereCompatibility({ type: "cep", csxsVersion: "10.0", minAppVersion: "14.0", platform: "linux" }).compatible, false);

  // Resolve compatibility against official Blackmagic Design Studio scripting docs
  assert.equal(validateResolveCompatibility({
    edition: "studio", version: "19.1", scriptApiPresent: true, scriptLibraryPresent: true, externalScriptingEnabled: true,
  }).compatible, true);
  assert.equal(validateResolveCompatibility({
    edition: "free", version: "19.1", scriptApiPresent: true, scriptLibraryPresent: true, externalScriptingEnabled: true,
  }).compatible, false);
  assert.equal(validateResolveCompatibility({
    edition: "studio", version: "19.1", scriptApiPresent: false, scriptLibraryPresent: true, externalScriptingEnabled: true,
  }).compatible, false);

  // Official fixture shape checks
  assert.equal(PREMIERE_FIXTURES.uxpManifestV5.manifest_version, 5);
  assert.equal(PREMIERE_FIXTURES.getProjectInfo.success, true);
  assert.equal(RESOLVE_FIXTURES.getCurrentProject.success, true);
  assert.equal(RESOLVE_FIXTURES.renderSettings.ExportVideo, true);

  // Full 12-step simulated editor workflow + rollback + error injection + reconnect
  for (const app of ["premiere", "resolve"]) {
    const sim = new SimulatedEditorEnvironment(app);
    assert.equal(sim.verificationLevel, "SIMULATED_ONLY");

    const proj = sim.createProject("p1", "Demo");
    assert.equal(proj.verificationLevel, "SIMULATED_ONLY");
    sim.importMedia("m1", "clip.mov", 120);
    sim.createTimeline("t1", "Main", 24);
    sim.insertClip("t1", "c1", "m1", 0, 0);
    sim.trimClip("t1", "c1", 10, 90);
    sim.addTransition("t1", "c1", "Cross Dissolve");
    sim.adjustAudioGain("t1", "c1", -6);
    assert.equal(sim.saveProject().saved, true);
    assert.equal(sim.reopenProject().state.timelines[0].clips[0].audioGainDb, -6);

    const beforeRollback = sim.getState();
    assert.throws(() => sim.runTransaction(() => {
      sim.adjustAudioGain("t1", "c1", 12);
      sim.injectError("timeout");
      sim.trimClip("t1", "c1", 0, 30);
    }), /EDITOR_TIMEOUT/);
    assert.deepEqual(sim.getState(), beforeRollback);

    sim.injectError("schema_drift");
    assert.throws(() => sim.getActiveProject(), /SCHEMA_DRIFT/);
    sim.injectError("project_mismatch");
    assert.throws(() => sim.getActiveProject(), /PROJECT_MISMATCH/);
    sim.injectError("render_failure");
    assert.throws(() => sim.exportTimeline("t1", "j1", "bad.mp4"), /RENDER_FAILED/);

    // Disconnect & recover
    sim.injectError("disconnect");
    assert.throws(() => sim.getActiveProject(), /EDITOR_DISCONNECTED/);
    assert.equal(sim.isConnected(), false);
    sim.reconnect();
    assert.equal(sim.isConnected(), true);
    assert.equal(sim.exportTimeline("t1", "j2", "ok.mp4").job.status, "complete");
  }
});
