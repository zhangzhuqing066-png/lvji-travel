import { LINK_PLATFORMS } from "@/lib/platform-links";
import { verifyPlatformTrackingToken } from "@/lib/platform-tracking-token";
import { recordPlatformClick, recordPlatformExposure } from "@/storage/database/platform-conversions";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") {
    return new Response(null, { status: 403 });
  }

  let payload: Record<string, unknown>;
  try {
    const raw = await request.text();
    if (raw.length > 1_024) return new Response(null, { status: 413 });
    const data: unknown = JSON.parse(raw);
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      return new Response(null, { status: 400 });
    }
    payload = data as Record<string, unknown>;
  } catch {
    return new Response(null, { status: 400 });
  }

  const { token, platform, kind, surface, eventId } = payload;
  const trackedPlatform = LINK_PLATFORMS.find((item) => item === platform);
  if (!trackedPlatform || typeof token !== "string" || (kind !== "exposure" && kind !== "click")) {
    return new Response(null, { status: 400 });
  }
  const planId = verifyPlatformTrackingToken(token);
  if (!planId) return new Response(null, { status: 403 });

  try {
    if (kind === "exposure") {
      recordPlatformExposure(planId, trackedPlatform);
    } else {
      if ((surface !== "card" && surface !== "article") ||
          typeof eventId !== "string" || !/^[\da-f]{32}$/.test(eventId)) {
        return new Response(null, { status: 400 });
      }
      recordPlatformClick(planId, trackedPlatform, surface, eventId);
    }
    return new Response(null, { status: 204 });
  } catch (error) {
    console.error("[platform] record event failed:", error);
    return new Response(null, { status: 503 });
  }
}
