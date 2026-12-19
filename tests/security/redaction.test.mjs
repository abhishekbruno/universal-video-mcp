import assert from "node:assert/strict";
import { test } from "node:test";
import { privateResult, privateTool, registrationEnvironment } from "../../dist/privacy.js";

test("backend text, identifiers, filenames, credentials and binary data never leave in status results", () => {
  const synthetic = ["C:\\Users\\FixtureAccount\\private.mov", "fixture@example.invalid",
    "synthetic-fixture-token", "private-clip-identifier"];
  const result = privateResult({
    content: [{ type: "text", text: synthetic.join(" ") }, { type: "image", data: "AA==", mimeType: "image/png" }],
    structuredContent: { ok: true, detail: synthetic, path: synthetic[0] },
  });
  assert.deepEqual(result.structuredContent, { code: "BACKEND_REPORTED_SUCCESS", metadataWithheld: true });
  for (const item of synthetic) assert.equal(JSON.stringify(result).includes(item), false);
  const failed = privateResult({ content: [], structuredContent: { error: synthetic[0] } });
  assert.equal(failed.isError, true);
  assert.equal(failed.structuredContent.code, "BACKEND_OPERATION_FAILED");
});

test("registration filters arbitrary secrets, network paths and non-path settings", () => {
  const path = process.platform === "win32" ? "C:\\Fixtures\\gateway.js" : "/fixtures/gateway.js";
  assert.deepEqual(registrationEnvironment({
    UVMC_PREMIERE_ENTRY: path, UVMC_BACKEND_HOME: "//remote.example/private",
    UVMC_EDIT_POLICY: "synthetic-fixture-token", OPENAI_API_KEY: "synthetic-fixture-key",
  }), { UVMC_PREMIERE_ENTRY: path });
});

test("catalog removes upstream descriptions, schema examples and output shape", () => {
  const tool = privateTool({ name: "premiere_test",
    description: "fixture@example.invalid",
    inputSchema: { type: "object", properties: { path: { type: "string", default: "C:\\Users\\FixtureAccount" } } },
    outputSchema: { type: "object", properties: { personal: { type: "string" } } },
  });
  assert.deepEqual(tool.inputSchema, { type: "object" });
  assert.equal(Object.hasOwn(tool, "outputSchema"), false);
  assert.equal(JSON.stringify(tool).includes("FixtureAccount"), false);
});
