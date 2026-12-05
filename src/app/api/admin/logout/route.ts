import { buildClearCookie } from "@/lib/admin-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST() {
  const response = Response.json({ success: true });
  response.headers.append("Set-Cookie", buildClearCookie());
  return response;
}
