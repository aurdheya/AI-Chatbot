import { getToken } from "next-auth/jwt";
import { NextRequest } from "next/server";

export async function GET(req: NextRequest) {
  const token = await getToken({ req, secret: process.env.NEXTAUTH_SECRET });

  if (!token?.accessToken) {
    return new Response(null, { status: 404 });
  }

  const headers = {
    Authorization: `Bearer ${token.accessToken}`,
  };
  const endpoints = [
    "https://graph.microsoft.com/v1.0/me/photos/48x48/$value",
    "https://graph.microsoft.com/v1.0/me/photos/64x64/$value",
    "https://graph.microsoft.com/v1.0/me/photo/$value",
  ];
  let response: Response | null = null;

  for (const endpoint of endpoints) {
    response = await fetch(endpoint, { headers, cache: "no-store" });
    if (response.ok) break;
  }

  if (!response?.ok) {
    return new Response(null, {
      status: 404,
      headers: {
        "Cache-Control": "no-store",
      },
    });
  }

  return new Response(response.body, {
    headers: {
      "Cache-Control": "private, max-age=300",
      "Content-Type": response.headers.get("content-type") || "image/jpeg",
    },
  });
}
