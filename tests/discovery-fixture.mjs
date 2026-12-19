import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";

const server = new Server({ name: "discovery-fixture", version: "1.0.0" }, { capabilities: { tools: {} } });
server.setRequestHandler(ListToolsRequestSchema, async ({ params }) => {
  if (!params?.cursor) {
    return { tools: [{ name: "execute_extendscript", inputSchema: { type: "object" } }], nextCursor: "reviewed-tools" };
  }
  return { tools: [{
    name: "list_sequence_tracks",
    inputSchema: { $schema: "https://json-schema.org/draft/2020-12/schema", type: "object", properties: { sequenceId: { type: "string" } }, required: ["sequenceId"] },
  }] };
});
server.setRequestHandler(CallToolRequestSchema, async ({ params }) => ({
  content: [{ type: "text", text: JSON.stringify(params.arguments) }],
  structuredContent: params.arguments,
}));
await server.connect(new StdioServerTransport());
