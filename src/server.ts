/**
 * MCP Server setup — supports stdio (default) and HTTP/SSE transports.
 */
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { SSEServerTransport } from "@modelcontextprotocol/sdk/server/sse.js";
import {
  ListToolsRequestSchema,
  CallToolRequestSchema,
  type CallToolResult,
} from "@modelcontextprotocol/sdk/types.js";
import { createServer as createHttpServer, IncomingMessage, ServerResponse } from "http";
import { allTools } from "./tools/index.js";
import { handleToolCall } from "./toolHandler.js";
import { setConfig, closeBrowser } from "./context.js";
import type { CypressMcpConfig } from "./types.js";
import { VERSION } from "./version.js";

function createMcpServer(): Server {
  const server = new Server(
    { name: "cypress-mcp", version: VERSION },
    { capabilities: { tools: {} } }
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: allTools,
  }));

  server.setRequestHandler(CallToolRequestSchema, async (request): Promise<CallToolResult> => {
    const result = await handleToolCall(
      request.params.name,
      (request.params.arguments ?? {}) as Record<string, unknown>
    );
    return result as CallToolResult;
  });

  return server;
}

export async function startStdio(config: CypressMcpConfig): Promise<void> {
  setConfig(config);

  const server = createMcpServer();
  const transport = new StdioServerTransport();

  process.on("SIGINT", async () => {
    await closeBrowser();
    process.exit(0);
  });

  process.on("SIGTERM", async () => {
    await closeBrowser();
    process.exit(0);
  });

  await server.connect(transport);
  console.error(`cypress-mcp v${VERSION} running on stdio`);
}

export async function startHttp(config: CypressMcpConfig): Promise<void> {
  setConfig(config);
  const port = config.port ?? 8932;

  const sseTransports = new Map<string, SSEServerTransport>();

  const httpServer = createHttpServer(
    async (req: IncomingMessage, res: ServerResponse) => {
      const url = new URL(req.url ?? "/", `http://localhost:${port}`);

      // Health check
      if (url.pathname === "/health") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ status: "ok", version: VERSION }));
        return;
      }

      // SSE endpoint — clients connect here
      if (url.pathname === "/sse") {
        const server = createMcpServer();
        const transport = new SSEServerTransport("/message", res);
        const sessionId = transport.sessionId;
        sseTransports.set(sessionId, transport);

        res.on("close", () => {
          sseTransports.delete(sessionId);
        });

        await server.connect(transport);
        return;
      }

      // POST messages from client
      if (url.pathname === "/message" && req.method === "POST") {
        const sessionId = url.searchParams.get("sessionId");
        if (!sessionId) {
          res.writeHead(400);
          res.end("Missing sessionId");
          return;
        }
        const transport = sseTransports.get(sessionId);
        if (!transport) {
          res.writeHead(404);
          res.end("Session not found");
          return;
        }
        await transport.handlePostMessage(req, res);
        return;
      }

      res.writeHead(404);
      res.end("Not found");
    }
  );

  process.on("SIGINT", async () => {
    await closeBrowser();
    httpServer.close();
    process.exit(0);
  });

  await new Promise<void>((resolve) => httpServer.listen(port, resolve));
  console.error(`cypress-mcp v${VERSION} running on http://localhost:${port}/sse`);
}
