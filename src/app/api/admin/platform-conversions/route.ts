import type { NextRequest } from "next/server";
import { isAdminRequest } from "@/lib/admin-auth";
import { isPlatformTrackingEnabled } from "@/lib/platform-tracking-token";
import { readPlatformConversions } from "@/storage/database/platform-conversions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  if (!isAdminRequest(request)) {
    return Response.json({ error: "未登录或登录已过期" }, { status: 401 });
  }
  if (!isPlatformTrackingEnabled()) return new Response(null, { status: 204 });

  try {
    return Response.json(readPlatformConversions(), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("[admin] read platform conversions failed:", error);
    return Response.json({ error: "平台点击数据加载失败" }, { status: 500 });
  }
}
