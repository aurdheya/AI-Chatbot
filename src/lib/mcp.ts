/**
 * Model Context Protocol (MCP) Integration Skeleton
 * Exposes schema types and placeholder methods for future integration
 * with external MCP servers (e.g., database tools, file system access, browser automation tools).
 */

export interface MCPTool {
  name: string;
  description: string;
  inputSchema: {
    type: "object";
    properties: Record<string, unknown>;
    required?: string[];
  };
}

export interface MCPResource {
  uri: string;
  name: string;
  description?: string;
  mimeType?: string;
}

export class MCPClient {
  private serverUrl: string;

  constructor(serverUrl: string) {
    this.serverUrl = serverUrl;
  }

  /**
   * List all tools available on the MCP Server
   */
  async listTools(): Promise<MCPTool[]> {
    try {
      const response = await fetch(`${this.serverUrl}/tools`);
      if (!response.ok) throw new Error("Failed to fetch tools");
      return await response.json();
    } catch (error) {
      console.error("MCP listTools error:", error);
      // Return skeleton tool examples if offline/not configured
      return [
        {
          name: "playwright_run_test",
          description: "Execute a generated Playwright test script locally to verify correctness",
          inputSchema: {
            type: "object",
            properties: {
              script: { type: "string", description: "The Playwright TypeScript code to run" },
            },
            required: ["script"],
          },
        },
        {
          name: "jira_create_bug",
          description: "Create a new bug report ticket in Jira from test results",
          inputSchema: {
            type: "object",
            properties: {
              summary: { type: "string" },
              description: { type: "string" },
              projectKey: { type: "string" },
            },
            required: ["summary", "description", "projectKey"],
          },
        },
      ];
    }
  }

  /**
   * Execute a tool on the MCP Server
   */
  async callTool(name: string, args: Record<string, unknown>): Promise<unknown> {
    try {
      const response = await fetch(`${this.serverUrl}/tools/call`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, arguments: args }),
      });
      if (!response.ok) throw new Error(`Failed to call tool ${name}`);
      return await response.json();
    } catch (error) {
      console.error(`MCP callTool (${name}) error:`, error);
      return {
        isError: true,
        content: [{ type: "text", text: `MCP Server at ${this.serverUrl} is not reachable.` }],
      };
    }
  }
}
