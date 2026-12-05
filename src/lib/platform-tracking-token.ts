import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";

const TRACKING_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const TOKEN_CONTEXT = "lvji-platform-tracking/v1:";

function getTrackingSecret(): string | undefined {
  return process.env.LVJI_DATABASE === "sqlite" ? process.env.ADMIN_SECRET?.trim() || undefined : undefined;
}

export function isPlatformTrackingEnabled(): boolean {
  return Boolean(getTrackingSecret());
}

function signature(payload: string, secret: string): Buffer {
  return createHmac("sha256", secret).update(TOKEN_CONTEXT).update(payload).digest();
}

export function createPlatformTrackingToken(): string | undefined {
  const secret = getTrackingSecret();
  if (!secret) return undefined;

  const payload = `${randomUUID()}.${Date.now() + TRACKING_TOKEN_TTL_MS}`;
  return `${payload}.${signature(payload, secret).toString("base64url")}`;
}

export function verifyPlatformTrackingToken(token: string): string | undefined {
  const secret = getTrackingSecret();
  if (!secret) return undefined;

  const parts = /^([\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12})\.(\d{13})\.([\w-]{43})$/.exec(token);
  if (!parts || Number(parts[2]) <= Date.now()) return undefined;

  const expected = signature(`${parts[1]}.${parts[2]}`, secret);
  const supplied = Buffer.from(parts[3], "base64url");
  return supplied.length === expected.length && timingSafeEqual(supplied, expected)
    ? parts[1]
    : undefined;
}
