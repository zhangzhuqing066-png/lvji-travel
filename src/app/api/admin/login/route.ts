import { NextRequest } from "next/server";
import {
  buildSessionCookie,
  checkAdminPassword,
  createSessionToken,
} from "@/lib/admin-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 简单的内存级登录失败限速：同一 IP 1 分钟内最多 5 次失败 */
const MAX_ATTEMPTS = 5;
const WINDOW_MS = 60 * 1000;
const attempts = new Map<string, { count: number; resetAt: number }>();

function resolveClientIp(request: NextRequest): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]?.trim() || "unknown";
  return request.headers.get("x-real-ip") ?? "unknown";
}

export async function POST(request: NextRequest) {
  const ip = resolveClientIp(request);
  const now = Date.now();
  const record = attempts.get(ip);

  if (record && record.resetAt > now && record.count >= MAX_ATTEMPTS) {
    return Response.json(
      { error: "尝试次数过多，请 1 分钟后再试" },
      { status: 429 },
    );
  }

  let body: { password?: string };
  try {
    body = (await request.json()) as { password?: string };
  } catch {
    return Response.json({ error: "请求格式错误" }, { status: 400 });
  }

  const password = typeof body.password === "string" ? body.password : "";
  if (!password || !checkAdminPassword(password)) {
    const next =
      record && record.resetAt > now
        ? { count: record.count + 1, resetAt: record.resetAt }
        : { count: 1, resetAt: now + WINDOW_MS };
    attempts.set(ip, next);
    return Response.json({ error: "访问口令错误" }, { status: 401 });
  }

  attempts.delete(ip);
  const response = Response.json({ success: true });
  response.headers.append("Set-Cookie", buildSessionCookie(createSessionToken()));
  return response;
}
