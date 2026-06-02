import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import { MCPClient } from "@/lib/mcp";

// Placeholder endpoint for querying or interacting with MCP integrations
export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const mcpServerUrl = process.env.MCP_SERVER_URL || "http://localhost:5000";
  const client = new MCPClient(mcpServerUrl);

  const tools = await client.listTools();

  return NextResponse.json({
    status: "ready",
    mcpServerUrl,
    availableTools: tools,
  });
}

export async function POST(req: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { toolName, arguments: args } = await req.json();
  const mcpServerUrl = process.env.MCP_SERVER_URL || "http://localhost:5000";
  const client = new MCPClient(mcpServerUrl);

  const result = await client.callTool(toolName, args);

  return NextResponse.json(result);
}
