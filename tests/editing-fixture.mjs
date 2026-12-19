import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";

const server = new Server({ name: "editing-fixture", version: "1.0.0" }, { capabilities: { tools: {} } });
const names = ["get_project_info", "create_project", "trim_clip", "project_manager", "media_pool",
  "import_media", "create_sequence", "add_to_timeline", "apply_effect", "adjust_audio_levels", "color_correct", "export_sequence"];
server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: names.map(name => ({
    name, inputSchema: { type: "object", ...(name === "create_project" ? {
      required: ["name", "location"], properties: { name: { type: "string" }, location: { type: "string" } },
    } : {}) },
  })),
}));
server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
  const result = params.name === "get_project_info" ? { path: "D:/test/approved.prproj" } :
    params.name === "project_manager" ? { id: "other" } : { ok: true, args: params.arguments };
  return { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result };
});
await server.connect(new StdioServerTransport());
