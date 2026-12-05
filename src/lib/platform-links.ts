export const LINK_PLATFORMS = ["douyin", "xiaohongshu"] as const;
export type LinkPlatform = (typeof LINK_PLATFORMS)[number];
export type LinkSurface = "card" | "article";

const HOSTS: Record<LinkPlatform, readonly string[]> = {
  douyin: ["douyin.com", "iesdouyin.com"],
  xiaohongshu: ["xiaohongshu.com", "xhslink.com"],
};

export function getLinkPlatform(href: string): LinkPlatform | undefined {
  try {
    const url = new URL(href);
    if (url.protocol !== "https:" && url.protocol !== "http:") return undefined;
    return LINK_PLATFORMS.find((platform) =>
      HOSTS[platform].some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`)),
    );
  } catch {
    return undefined;
  }
}

export interface PlatformConversion {
  platform: LinkPlatform;
  exposedPlans: number;
  clickedPlans: number;
  clicks: number;
  cardClicks: number;
  articleClicks: number;
}

export interface PlatformConversions {
  windowDays: number;
  platforms: PlatformConversion[];
}
