import { getToken } from "next-auth/jwt";
import { NextRequest } from "next/server";

export async function GET(req: NextRequest) {
  const token = await getToken({ req, secret: process.env.NEXTAUTH_SECRET });

  if (!token?.accessToken) {
    return Response.json({
      hasAccessToken: false,
      graphStatus: null,
      message: "No Microsoft access token found. Sign out, then sign in again.",
    });
  }

  const response = await fetch("https://graph.microsoft.com/v1.0/me/photo", {
    headers: {
      Authorization: `Bearer ${token.accessToken}`,
    },
    cache: "no-store",
  });

  return Response.json({
    hasAccessToken: true,
    graphStatus: response.status,
    message:
      response.status === 200
        ? "Microsoft Graph can read the profile photo."
        : "Microsoft Graph did not return a profile photo. Check User.Read consent or whether the photo is available in Microsoft Graph.",
  });
}
