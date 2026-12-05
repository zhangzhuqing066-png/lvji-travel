import crypto from "node:crypto";
import type { NextRequest } from "next/server";

/**
 * 内部管理后台鉴权：
 * - 单入口密码（环境变量 ADMIN_PASSWORD，未配置时使用内置初始密码）
 * - 登录成功后签发 HMAC 签名 session，写入 HttpOnly Cookie
 * - 所有后台接口 / 页面统一校验该 Cookie
 * - 用户端页面不提供任何后台入口
 */

export const ADMIN_COOKIE_NAME = "lvji_admin_session";
export const SESSION_MAX_AGE_SECONDS = 12 * 60 * 60;

const SESSION_TTL_MS = SESSION_MAX_AGE_SECONDS * 1000;

export function getAdminPassword(): string {
  return process.env.ADMIN_PASSWORD?.trim() || "lvji-admin-2026";
}

function getSecret(): string {
  return (
    process.env.ADMIN_SECRET?.trim() || `lvji-admin-session::${getAdminPassword()}`
  );
}

function signPayload(payload: string): string {
  return crypto.createHmac("sha256", getSecret()).update(payload).digest("hex");
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/** 生成 session token：v1.<过期时间戳>.<签名> */
export function createSessionToken(): string {
  const exp = Date.now() + SESSION_TTL_MS;
  const payload = `v1.${exp}`;
  return `${payload}.${signPayload(payload)}`;
}

/** 校验 session token 是否合法且未过期 */
export function verifySessionToken(token: string | undefined | null): boolean {
  if (!token) return false;
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  const [version, expText, signature] = parts;
  if (version !== "v1") return false;
  const exp = Number(expText);
  if (!Number.isFinite(exp) || exp < Date.now()) return false;
  return safeEqual(signature, signPayload(`${version}.${expText}`));
}

/** 判断当前请求是否来自已登录的管理员 */
export function isAdminRequest(request: NextRequest): boolean {
  return verifySessionToken(request.cookies.get(ADMIN_COOKIE_NAME)?.value);
}

/** 校验管理员密码 */
export function checkAdminPassword(input: string): boolean {
  return safeEqual(input, getAdminPassword());
}

/** 构造登录 Cookie 字符串 */
export function buildSessionCookie(token: string): string {
  const secure =
    process.env.COZE_PROJECT_ENV === "PROD" ? "; Secure" : "";
  return `${ADMIN_COOKIE_NAME}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_MAX_AGE_SECONDS}${secure}`;
}

/** 构造清除登录态的 Cookie 字符串 */
export function buildClearCookie(): string {
  return `${ADMIN_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}
