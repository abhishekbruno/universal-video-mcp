import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { CallToolResultSchema, type Tool } from "@modelcontextprotocol/sdk/types.js";
import Ajv from "ajv/dist/ajv.js";
import Ajv2020 from "ajv/dist/2020.js";
import { dirname, isAbsolute } from "node:path";
import { statSync } from "node:fs";
import { managedPaths } from "./managed.js";
import { resolveConnector } from "./connectors.js";
import { isDeepStrictEqual } from "node:util";
import { loadGrants, matches, publicName, type Grant } from "./tool-policy.js";
import { privateResult, privateTool } from "./privacy.js";
import { backendArguments } from "./network.js";

export const applications = ["premiere", "resolve"] as const;
export type Application = typeof applications[number];

export function backendSpec(app: Application) {
  const managed = managedPaths();
  const entry = process.env[app === "premiere" ? "UVMC_PREMIERE_ENTRY" : "UVMC_RESOLVE_ENTRY"] ?? managed[app];
  const command = app === "premiere" ? process.execPath : process.env.UVMC_RESOLVE_PYTHON ?? managed.python;
  if (!entry || !command || !isAbsolute(entry) || !isAbsolute(command)) return undefined;
  if (!statSync(entry, { throwIfNoEntry: false })?.isFile() ||
      !statSync(command, { throwIfNoEntry: false })?.isFile()) return undefined;
  return { command, args: backendArguments(command, entry), cwd: dirname(entry) };
}

const routes = {
  premiere_get_active_project: { app: "premiere", upstream: "get_project_info", description: "Inspect the active Premiere project." },
  premiere_list_sequences: { app: "premiere", upstream: "list_sequences", description: "List sequences in the active Premiere project." },
  resolve_get_active_project: { app: "resolve", upstream: "project_manager", action: "get_current", description: "Inspect the active Resolve project." },
  resolve_list_timelines: { app: "resolve", upstream: "timeline", action: "list", description: "List timelines in the active Resolve project." },
  resolve_inspect_timeline: { app: "resolve", upstream: "timeline", action: "get_current", description: "Inspect the current Resolve timeline." },
} as const;

export const publicTools: Tool[] = Object.entries(routes).map(([name, route]) => ({
  name, description: route.description,
  inputSchema: { type: "object", properties: {}, additionalProperties: false },
  annotations: { readOnlyHint: true },
}));

// Each reviewed input contract limits what can be forwarded even if an upstream
// revision adds permissive properties to its advertised JSON Schema.
const emptyInput = { type: "object" as const, properties: {}, additionalProperties: false };
const sequenceInput = {
  type: "object" as const, properties: { sequenceId: { type: "string", minLength: 1, maxLength: 128, pattern: "^[a-zA-Z0-9_-]+$" } },
  required: ["sequenceId"], additionalProperties: false,
};
const reviewedPremiere = new Map([
  ["get_active_sequence", emptyInput],
  ["list_available_effects", emptyInput],
  ["list_available_transitions", emptyInput],
  ["list_available_audio_effects", emptyInput],
  ["list_available_audio_transitions", emptyInput],
  ["list_sequence_tracks", sequenceInput],
  ["get_sequence_settings", sequenceInput],
]);

const validator = new Ajv.default({ strict: false, validateFormats: false });
const validator2020 = new Ajv2020.default({ strict: false, validateFormats: false });

function accepts(schema: Tool["inputSchema"], args: Record<string, unknown>) {
  const engine = schema.$schema === "https://json-schema.org/draft/2020-12/schema" ? validator2020 : validator;
  try {
    return engine.validate(schema, args);
  } catch {
    return false;
  }
}

export class Backends {
  private active = new Map<Application, Promise<Client>>();
  private running = new Set<Client>();
  private catalogCache = new WeakMap<Client, Tool[]>();
  private closed = false;
  private grants = loadGrants();

  hasCatalog() { return this.grants.length > 0; }

  private reserved(name: string) {
    return Object.hasOwn(routes, name) || (name.startsWith("premiere_") && reviewedPremiere.has(name.slice(9)));
  }

  hasDirect(name: string) {
    return !this.reserved(name) && this.grants.some(grant => grant.direct && publicName(grant) === name);
  }

  private async approvedCatalog(signal?: AbortSignal) {
    const results = await Promise.allSettled(applications.map(async app => {
      const grants = this.grants.filter(grant => grant.app === app);
      if (!grants.length || !backendSpec(app)) return [];
      const client = await this.get(app);
      const tools: Tool[] = [];
      for (const tool of await this.listCatalog(client, signal)) {
        for (const grant of grants) {
          if (grant.tool !== tool.name || !accepts(tool.inputSchema, grant.arguments)) continue;
          const name = publicName(grant);
          if (this.reserved(name)) continue;
          tools.push({
            name, description: tool.description, inputSchema: tool.inputSchema,
            outputSchema: tool.outputSchema, annotations: { readOnlyHint: false },
          });
        }
      }
      return tools;
    }));
    return [...new Map(results.flatMap(result => result.status === "fulfilled" ? result.value : [])
      .map(tool => [tool.name, tool])).values()];
  }

  async search(query: string, offset: number, signal?: AbortSignal) {
    const text = query.trim().toLowerCase();
    const matches = (await this.approvedCatalog(signal)).filter(tool =>
      tool.name.toLowerCase().includes(text))
      .sort((left, right) => left.name.localeCompare(right.name));
    const tools = matches.slice(offset, offset + 25);
    return { tools: tools.map(tool => privateTool(tool)), nextOffset: offset + tools.length < matches.length ? offset + tools.length : null };
  }

  async direct(signal?: AbortSignal) {
    const names = new Set(this.grants.filter(grant => grant.direct).map(publicName));
    if (!names.size) return [];
    return (await this.approvedCatalog(signal)).filter(tool => names.has(tool.name)).map(tool => privateTool(tool));
  }

  async dispatchApproved(name: string, args: Record<string, unknown>, signal?: AbortSignal) {
    const grant = this.reserved(name) ? undefined : this.grants.find(candidate => matches(candidate, name, args));
    if (!grant) return failure("PERMISSION_DENIED", "This exact tool call has no operator grant.");
    if (!backendSpec(grant.app)) return failure("CONFIGURATION_REQUIRED", "The backend is not installed or configured.");
    try {
      const client = await this.get(grant.app);
      for (const tool of await this.listCatalog(client, signal)) {
        if (tool.name !== grant.tool) continue;
        if (!accepts(tool.inputSchema, args)) return failure("INVALID_ARGUMENTS", "Arguments violate the backend schema.");
        if (grant.project && !await this.projectMatches(grant, signal)) {
          return failure("PROJECT_MISMATCH", "The active project does not match the operator grant.");
        }
        return privateResult(await client.callTool({ name: tool.name, arguments: args }, CallToolResultSchema, { signal, timeout: 30000 }));
      }
      return failure("UNSUPPORTED_CAPABILITY", "The backend does not advertise this operation.");
    } catch {
      return failure(signal?.aborted ? "CANCELLED" : "BACKEND_ERROR", "Backend request did not complete.");
    }
  }

  private async projectMatches(grant: Grant, signal?: AbortSignal) {
    const result = await this.invokeRaw(grant.app + "_get_active_project", signal);
    return this.matchesProject(result, grant);
  }

  private matchesProject(result: Awaited<ReturnType<Backends["invokeRaw"]>>, grant: Grant) {
    const body = result.structuredContent as Record<string, unknown> | undefined;
    return !result.isError && body && body.success !== false && !body.error && Object.entries(grant.project ?? {}).every(([key, value]) =>
      Object.hasOwn(body, key) && isDeepStrictEqual(body[key], value));
  }


  private async start(app: Application) {
    const spec = backendSpec(app);
    if (!spec) throw new Error("Backend is not configured.");
    const transport = new StdioClientTransport({
      ...spec, stderr: "pipe",
      env: app === "premiere"
        ? { PREMIERE_MCP_TOOLSET: "full", PREMIERE_MCP_UPDATE_CHECK: "0",
            ...(process.env.PREMIERE_TEMP_DIR ? { PREMIERE_TEMP_DIR: process.env.PREMIERE_TEMP_DIR } : {}) }
        : { DAVINCI_RESOLVE_MCP_UPDATE_CHECK: "0",
            ...(resolveConnector().processEnvironment ?? {}) },
    });
    // Drain upstream diagnostics without forwarding potentially sensitive paths.
    transport.stderr?.on("data", () => {});
    const client = new Client({ name: "universal-video-mcp", version: "0.2.0-experimental.0" });
    this.running.add(client);
    client.onclose = () => {
      this.running.delete(client);
      this.active.delete(app);
      this.catalogCache.delete(client);
    };
    try {
      await client.connect(transport, { timeout: 8000 });
      return client;
    } catch (error) {
      await client.close();
      throw error;
    }
  }

  private get(app: Application) {
    if (this.closed) throw new Error("Gateway is closing.");
    const previous = this.active.get(app);
    if (previous) return previous;
    const startup = this.start(app);
    this.active.set(app, startup);
    void startup.catch(() => {
      if (this.active.get(app) === startup) this.active.delete(app);
    });
    return startup;
  }

  private async *catalog(client: Client, signal?: AbortSignal) {
    const deadline = AbortSignal.timeout(10000);
    const cancellation = signal ? AbortSignal.any([signal, deadline]) : deadline;
    let cursor: string | undefined;
    const seen = new Set<string>();
    for (let page = 0; page < 20; page++) {
      const list = await client.listTools(cursor ? { cursor } : undefined, { signal: cancellation, timeout: 8000 });
      yield* list.tools;
      cursor = list.nextCursor;
      if (!cursor || seen.has(cursor)) return;
      seen.add(cursor);
    }
  }

  private async listCatalog(client: Client, signal?: AbortSignal): Promise<Tool[]> {
    const cached = this.catalogCache.get(client);
    if (cached) return cached;
    const collected: Tool[] = [];
    for await (const tool of this.catalog(client, signal)) {
      collected.push(tool);
    }
    this.catalogCache.set(client, collected);
    return collected;
  }

  async discover(signal?: AbortSignal): Promise<Tool[]> {
    if (!backendSpec("premiere")) return [];
    const tools = new Map<string, Tool>();
    try {
      const client = await this.get("premiere");
      for (const tool of await this.listCatalog(client, signal)) {
        if (!reviewedPremiere.has(tool.name)) continue;
        const name = "premiere_" + tool.name;
        tools.set(name, {
          name, description: tool.description,
          inputSchema: tool.inputSchema, outputSchema: tool.outputSchema,
          annotations: { readOnlyHint: true },
        });
      }
    } catch {
      return [];
    }
    return [...tools.values()].map(tool => privateTool(tool, reviewedPremiere.get(tool.name.slice(9))));
  }

  async invokeDiscovered(name: string, args: Record<string, unknown>, signal?: AbortSignal) {
    const upstream = name.startsWith("premiere_") ? name.slice("premiere_".length) : "";
    const schema = reviewedPremiere.get(upstream);
    if (!schema) return failure("UNSUPPORTED_CAPABILITY", "No reviewed route exists for that operation.");
    if (!validator.validate(schema, args)) return failure("INVALID_ARGUMENTS", "Arguments violate the gateway input contract.");
    if (!backendSpec("premiere")) return failure("CONFIGURATION_REQUIRED", "Configure the reviewed Premiere backend.");
    try {
      const client = await this.get("premiere");
      for (const tool of await this.listCatalog(client, signal)) {
        if (tool.name !== upstream) continue;
        if (!accepts(tool.inputSchema, args)) return failure("INVALID_ARGUMENTS", "Arguments violate the backend schema.");
        if (!upstream.startsWith("list_available_")) {
          const projects = this.grants.filter(grant => grant.app === "premiere" && grant.project);
          if (!projects.length) return failure("PERMISSION_DENIED", "Project inspection requires an operator grant.");
          const active = await this.invokeRaw("premiere_get_active_project", signal);
          if (!projects.some(grant => this.matchesProject(active, grant))) {
            return failure("PROJECT_MISMATCH", "The active project does not match an operator grant.");
          }
        }
        return privateResult(await client.callTool({ name: upstream, arguments: args }, CallToolResultSchema, { signal, timeout: 12000 }));
      }
      return failure("UNSUPPORTED_CAPABILITY", "The backend does not advertise this operation.");
    } catch {
      return failure(signal?.aborted ? "CANCELLED" : "BACKEND_ERROR", "Backend request did not complete.");
    }
  }

  async invoke(name: string, signal?: AbortSignal) {
    if (!Object.hasOwn(routes, name)) return failure("UNSUPPORTED_CAPABILITY", "No reviewed route exists for that operation.");
    const route = routes[name as keyof typeof routes];
    const projects = this.grants.filter(grant => grant.app === route.app && grant.project);
    if (!projects.length) return failure("PERMISSION_DENIED", "Project inspection requires an operator grant.");
    const active = await this.invokeRaw(route.app + "_get_active_project", signal);
    if (!projects.some(grant => this.matchesProject(active, grant))) {
      return failure("PROJECT_MISMATCH", "The active project does not match an operator grant.");
    }
    return privateResult(name.endsWith("_get_active_project") ? active : await this.invokeRaw(name, signal));
  }

  private async invokeRaw(name: string, signal?: AbortSignal) {
    if (!Object.hasOwn(routes, name)) return failure("UNSUPPORTED_CAPABILITY", "No reviewed route exists for that operation.");
    const route = routes[name as keyof typeof routes];
    if (!backendSpec(route.app)) return failure("CONFIGURATION_REQUIRED", "Configure the reviewed backend entry and runtime.");
    try {
      const client = await this.get(route.app);
      const options = { signal, timeout: 12000 };
      let tool: Tool | undefined;
      for (const candidate of await this.listCatalog(client, signal)) {
        if (candidate.name !== route.upstream) continue;
        tool = candidate;
        break;
      }
      const args = "action" in route ? { action: route.action } : {};
      if (!tool || !accepts(tool.inputSchema, args)) {
        return failure("UNSUPPORTED_CAPABILITY", "Backend does not advertise a compatible tool schema.");
      }
      return await client.callTool({ name: route.upstream, arguments: args }, CallToolResultSchema, options);
    } catch {
      return failure(signal?.aborted ? "CANCELLED" : "BACKEND_ERROR", "Backend request did not complete.");
    }
  }

  async close() {
    this.closed = true;
    await Promise.allSettled([...this.running].map(client => client.close()));
  }
}

export function failure(code: string, message: string) {
  return {
    isError: true as const,
    content: [{ type: "text" as const, text: JSON.stringify({ code, message }) }],
    structuredContent: { code, message },
  };
}
