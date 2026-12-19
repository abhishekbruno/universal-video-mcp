#!/usr/bin/env node
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { backendSpec, Backends, failure, publicTools } from "./backends.js";

import { manageBackends } from "./managed.js";
import { manageJsonClient, type JsonClient } from "./antigravity.js";
import { manageCodex } from "./codex.js";
import { discoverApplications } from "./discovery.js";
import { connectorDiagnostics } from "./connectors.js";

const diagnostics = {
  name: "bridge_doctor", description: "Report runtime and local backend configuration.",
  inputSchema: { type: "object" as const, properties: {}, additionalProperties: false },
  annotations: { readOnlyHint: true },
};

async function report() {
  const discovery = await discoverApplications();
  return {
    platform: process.platform, architecture: process.arch, node: process.version,
    discoveryWarnings: discovery.diagnostics,
    connectors: connectorDiagnostics(),
    applications: discovery.applications.map(({ application, candidates }) => ({
      application, candidates,
      state: candidates.length ? "DETECTED" : "NOT_DETECTED",
      backendConfigured: Boolean(backendSpec(application)),
      liveConnectivityVerified: false,
    })),
  };
}

const proxyTools = [
  {
    name: "bridge_search_tools", description: "Find approved backend tools and their original schemas.",
    inputSchema: { type: "object" as const, properties: { query: { type: "string", maxLength: 160 }, offset: { type: "integer", minimum: 0, maximum: 200 } }, required: ["query"], additionalProperties: false },
  },
  {
    name: "bridge_call_tool", description: "Invoke a tool with an exact operator-approved argument object.",
    inputSchema: { type: "object" as const, properties: { name: { type: "string" }, arguments: { type: "object" } }, required: ["name", "arguments"], additionalProperties: false },
  },
];

async function serve() {
  const backends = new Backends();
  const server = new Server({ name: "universal-video-mcp", version: "0.1.0" }, { capabilities: { tools: {} } });
  server.setRequestHandler(ListToolsRequestSchema, async (_, { signal }) => ({ tools: [diagnostics, ...publicTools, ...await backends.discover(signal), ...(backends.hasCatalog() ? proxyTools : []), ...await backends.direct(signal)] }));
  server.setRequestHandler(CallToolRequestSchema, async ({ params }, { signal }) => {
    if (backends.hasCatalog() && params.name === "bridge_search_tools") {
      const args = params.arguments ?? {};
      const offset = Object.hasOwn(args, "offset") ? args.offset : 0;
      if (typeof args.query !== "string" || args.query.length > 160 || typeof offset !== "number" ||
          !Number.isInteger(offset) || offset < 0 || offset > 200 ||
          Object.keys(args).some(key => key !== "query" && key !== "offset")) {
        return failure("INVALID_ARGUMENTS", "Provide a query of up to 160 characters and an optional offset from 0 to 200.");
      }
      const result = await backends.search(args.query, offset, signal);
      return { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result };
    }
    if (backends.hasCatalog() && params.name === "bridge_call_tool") {
      const args = params.arguments ?? {};
      if (typeof args.name !== "string" || !args.arguments || typeof args.arguments !== "object" ||
          Array.isArray(args.arguments) || Object.keys(args).length !== 2) {
        return failure("INVALID_ARGUMENTS", "Provide a tool name and argument object.");
      }
      return backends.dispatchApproved(args.name, args.arguments as Record<string, unknown>, signal);
    }
    if (backends.hasCatalog() && backends.hasDirect(params.name)) {
      return backends.dispatchApproved(params.name, params.arguments ?? {}, signal);
    }
    if (params.name !== diagnostics.name && !publicTools.some(tool => tool.name === params.name)) {
      if (!params.name.startsWith("premiere_") && Object.keys(params.arguments ?? {}).length) {
        return failure("INVALID_ARGUMENTS", "This operation accepts no arguments.");
      }
      return backends.invokeDiscovered(params.name, params.arguments ?? {}, signal);
    }
    if (Object.keys(params.arguments ?? {}).length) return failure("INVALID_ARGUMENTS", "This tool accepts no arguments.");
    if (params.name === diagnostics.name) {
      const result = await report();
      return { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result };
    }
    return backends.invoke(params.name, signal);
  });
  server.onclose = () => { void backends.close(); };
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => { void server.close().then(() => backends.close()); });
  }
  await server.connect(new StdioServerTransport());
}

function isClient(value: string): value is JsonClient | "codex" {
  return ["antigravity", "claude-code", "gemini", "codex"].includes(value);
}

function manageClient(client: JsonClient | "codex", operation: "setup" | "repair" | "uninstall") {
  return client === "codex" ? manageCodex(operation) : manageJsonClient(client, operation);
}

const [command = "serve", ...args] = process.argv.slice(2);
if (command === "rollback" && args.length === 4 && args[0] === "--client" &&
    isClient(args[1]) && args[1] !== "codex" && args[2] === "--backup") {
  try {
    const client = await manageJsonClient(args[1], "rollback", args[3]);
    console.log(JSON.stringify({ client }, null, 2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Client rollback failed.");
    process.exitCode = 1;
  }
} else if ((command === "setup" || command === "repair") &&
    args.length === 4 && args[0] === "--archives" && args[2] === "--client" &&
    isClient(args[3])) {
  try {
    const backends = await manageBackends(command, args[1]);
    const client = await manageClient(args[3], command);
    console.log(JSON.stringify({ backends, client, ...await report() }, null, 2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Combined setup failed.");
    process.exitCode = 1;
  }
} else if ((command === "setup" || command === "repair" || command === "uninstall") &&
    (args.length === 0 || (args.length === 2 && args[0] === "--archives" && command !== "uninstall"))) {
  try {
    const backends = await manageBackends(command, args[1]);
    console.log(JSON.stringify({ backends, ...(command === "uninstall" ? {} : await report()) }, null, 2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Backend management failed.");
    process.exitCode = 1;
  }
} else if ((command === "setup" || command === "repair" || command === "uninstall") &&
    args.length === 2 && args[0] === "--client" && isClient(args[1])) {
  try {
    const client = await manageClient(args[1], command);
    console.log(JSON.stringify({ client, ...(command === "uninstall" ? {} : await report()) }, null, 2));
  } catch (error) {
    console.error("Client registration failed:", error instanceof Error ? error.message.split("\n")[0] : "unexpected error");
    process.exitCode = 1;
  }
} else if (["doctor", "status", "list-applications"].includes(command) && args.length === 0) {
  console.log(JSON.stringify(await report(), null, 2));
} else if (command === "serve" && args.length === 0) {
  await serve();
} else {
  console.error("Usage: universal-video-mcp [serve|setup|doctor|status|list-applications|repair|uninstall] [--archives directory] [--client codex|antigravity|claude-code|gemini]");
  console.error("       universal-video-mcp rollback --client antigravity|claude-code|gemini --backup <file>");
  process.exitCode = 2;
}
