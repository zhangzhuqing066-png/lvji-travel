/**
 * 抖音 / 小红书的「App 内跳转」能力。
 *
 * 手机浏览器直接打开 https://www.xiaohongshu.com/... 常常是 404（移动端 web 路由不支持），
 * 用户体验也很割裂。因此在移动端优先用官方 URL Scheme 唤起 App：
 * - 抖音：snssdk1128://
 * - 小红书：xhsdiscover://
 * Android 用 intent:// 并带 S.browser_fallback_url，未安装 App 时自动落回网页；
 * iOS 用 scheme + 可见性兜底（唤起成功页面会进入后台，兜底不再触发）。
 */

import { getLinkPlatform, type LinkPlatform } from "@/lib/platform-links";

export type PlatformKey = LinkPlatform;

const MOBILE_UA = /android|iphone|ipad|ipod|harmonyos|mobile|micromessenger/i;

const ANDROID_PACKAGE: Record<PlatformKey, string> = {
  douyin: "com.ss.android.ugc.aweme",
  xiaohongshu: "com.xingin.xhs",
};

/** 是否移动端（只在客户端调用，服务端渲染时返回 false） */
export function isMobileDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  return MOBILE_UA.test(navigator.userAgent);
}

export function isAndroid(): boolean {
  if (typeof navigator === "undefined") return false;
  return /android|harmonyos/i.test(navigator.userAgent);
}

/** 根据域名判断平台，非抖音/小红书返回 null */
export function detectPlatform(url: string): PlatformKey | null {
  return getLinkPlatform(url) ?? null;
}

/** 从站内搜索页地址里取回搜索关键词 */
export function parseSearchKeyword(url: string): string | null {
  try {
    const parsed = new URL(url);
    const keyword = parsed.searchParams.get("keyword") ?? parsed.searchParams.get("q");
    if (keyword) return keyword;
    const matched = /\/search\/([^/?#]+)/.exec(parsed.pathname);
    if (matched) return decodeURIComponent(matched[1]);
  } catch {
    return null;
  }
  return null;
}

/** 具体内容（视频 / 笔记）的 id */
function parseContentId(url: string): string | null {
  try {
    const { pathname } = new URL(url);
    const matched =
      /\/video\/(\w+)/.exec(pathname) ??
      /\/note\/(\w+)/.exec(pathname) ??
      /\/explore\/(\w+)/.exec(pathname) ??
      /\/discovery\/item\/(\w+)/.exec(pathname);
    return matched ? matched[1] : null;
  } catch {
    return null;
  }
}

/** 平台 App 的深链：内容页直达内容，搜索页进 App 内搜索 */
export function buildAppDeepLink(url: string): string | null {
  const platform = detectPlatform(url);
  if (!platform) return null;

  const contentId = parseContentId(url);
  const keyword = parseSearchKeyword(url);

  if (platform === "douyin") {
    if (contentId) return `snssdk1128://aweme/detail/${contentId}`;
    if (keyword) return `snssdk1128://search?keyword=${encodeURIComponent(keyword)}`;
    return "snssdk1128://";
  }

  if (contentId) return `xhsdiscover://discovery/item/${contentId}`;
  if (keyword) return `xhsdiscover://search/result?keyword=${encodeURIComponent(keyword)}`;
  return "xhsdiscover://";
}

/** Android intent 链接：未安装 App 时自动打开 browser_fallback_url */
export function buildAndroidIntent(url: string): string | null {
  const platform = detectPlatform(url);
  const deepLink = buildAppDeepLink(url);
  if (!platform || !deepLink) return null;

  const schemeEnd = deepLink.indexOf("://");
  const scheme = deepLink.slice(0, schemeEnd);
  const target = deepLink.slice(schemeEnd + 3);
  const fallback = encodeURIComponent(url);

  return `intent://${target}#Intent;scheme=${scheme};package=${ANDROID_PACKAGE[platform]};S.browser_fallback_url=${fallback};end`;
}

/**
 * 解析出移动端点击后应该打开的目标（纯函数，方便测试）。
 * 非移动端返回 null，交给浏览器默认的网页跳转。
 */
export interface MobileTarget {
  /** 平台 App 深链 */
  deepLink: string;
  /** Android intent 链接（带未安装时的网页兜底） */
  intent: string | null;
  /** 网页兜底地址 */
  fallback: string;
}

export function resolveMobileTarget(url: string, userAgent: string): MobileTarget | null {
  if (!MOBILE_UA.test(userAgent)) return null;
  const deepLink = buildAppDeepLink(url);
  if (!deepLink) return null;
  return {
    deepLink,
    intent: /android|harmonyos/i.test(userAgent) ? buildAndroidIntent(url) : null,
    fallback: url,
  };
}

/**
 * 移动端点击平台链接：唤起 App 并返回 true（调用方需要 preventDefault）。
 * 桌面端返回 false，交给默认的网页跳转。
 */
export function openInPlatformApp(url: string): boolean {
  if (typeof navigator === "undefined" || typeof window === "undefined") return false;

  const target = resolveMobileTarget(url, navigator.userAgent);
  if (!target) return false;

  if (target.intent) {
    window.location.href = target.intent;
    return true;
  }

  // iOS / 其他移动端：先唤起 scheme，1.2s 内页面仍在前台则回落到网页
  const startAt = Date.now();
  let leftPage = false;
  const onVisibilityChange = () => {
    if (document.visibilityState === "hidden") leftPage = true;
  };
  document.addEventListener("visibilitychange", onVisibilityChange);

  window.location.href = target.deepLink;

  window.setTimeout(() => {
    document.removeEventListener("visibilitychange", onVisibilityChange);
    if (!leftPage && document.visibilityState === "visible" && Date.now() - startAt < 4000) {
      window.location.href = target.fallback;
    }
  }, 1200);

  return true;
}
