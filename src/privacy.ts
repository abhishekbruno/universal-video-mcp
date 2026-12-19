import type { Tool } from "@modelcontextprotocol/sdk/types.js";
import { isAbsolute } from "node:path";

const localPathSettings = [
  "UVMC_PREMIERE_ENTRY", "UVMC_PREMIERE_EXE", "UVMC_RESOLVE_ENTRY", "UVMC_RESOLVE_EXE",
  "UVMC_RESOLVE_PYTHON", "UVMC_BACKEND_HOME", "UVMC_EDIT_POLICY", "UVMC_RESOLVE_SCRIPT_API", "PREMIERE_TEMP_DIR",
];

export function registrationEnvironment(env: NodeJS.ProcessEnv = process.env) {
  return Object.fromEntries(localPathSettings.flatMap(key => {
    const value = env[key];
    return value && isAbsolute(value) && !/^[\\/]{2}|^(?:https?|file):|[\x00-\x1f]/i.test(value) ? [[key, value]] : [];
  }));
}

// Never format unexpected exception text, command lines, or upstream stderr.
export function reportFailure(code: string, message: string) {
  console.error(JSON.stringify({ code, message }));
  process.exitCode = 1;
}

export function privateResult(result: Record<string, unknown>) {
  const body = result.structuredContent as Record<string, unknown> | undefined;
  const failed = result.isError || body?.success === false || body?.ok === false || Boolean(body?.error);
  const success = body?.success === true || body?.ok === true;
  const summary = failed ? { code: "BACKEND_OPERATION_FAILED", metadataWithheld: true } :
    { code: success ? "BACKEND_REPORTED_SUCCESS" : "BACKEND_RESPONDED", metadataWithheld: true };
  return {
    isError: Boolean(failed),
    content: [{ type: "text" as const, text: JSON.stringify(summary) }],
    structuredContent: summary,
  };
}

export function privateTool(tool: Tool, reviewedInput?: Tool["inputSchema"]): Tool {
  return {
    name: tool.name,
    description: "Invoke this locally approved backend operation.",
    inputSchema: reviewedInput ?? { type: "object" },
    annotations: tool.annotations,
  };
}
