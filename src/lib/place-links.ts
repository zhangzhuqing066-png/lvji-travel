import { Config, SearchClient } from "coze-coding-dev-sdk";
import type { PublicSearchHit } from "@/lib/public-search";
import type { PlaceLinkInfo } from "@/lib/types";

export type PlaceType = PlaceLinkInfo["type"];

/** 与前端共用的链接结构 */
export type PlaceLink = PlaceLinkInfo;

export interface PlaceDraft {
  name: string;
  type: PlaceType;
}

/** 只允许抖音与小红书两个平台，其余域名一律丢弃 */
const DOUYIN_HOSTS = ["douyin.com", "iesdouyin.com"];
const XHS_HOSTS = ["xiaohongshu.com", "xhslink.com"];

/** 站内搜索页、作者主页、话题页不是具体内容，不能当作推荐地点的链接 */
const BLOCKED_PATH_PATTERNS = [
  /\/search(\/|$)/,
  /\/user\//,
  /\/tag\//,
  /\/channel(\/|$)/,
  /\/discover\/?$/,
];

export const NOT_FOUND_TEXT = "未检索到该地点的抖音/小红书图文或视频，请自行核实";

/** 校验 URL 是否属于指定平台域名，返回规范化后的 https 地址 */
export function matchPlatformUrl(
  url: string | undefined,
  hosts: string[],
): string | undefined {
  if (!url) return undefined;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return undefined;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return undefined;
  const host = parsed.hostname.toLowerCase();
  const matched = hosts.some((h) => host === h || host.endsWith(`.${h}`));
  if (!matched) return undefined;
  if (BLOCKED_PATH_PATTERNS.some((pattern) => pattern.test(parsed.pathname))) {
    return undefined;
  }
  parsed.protocol = "https:";
  return parsed.toString();
}

/** 平台站内搜索页（真实可访问，关键词即地点名，确保与推荐地点相关） */
export function buildPlatformSearchUrl(
  platform: "douyin" | "xiaohongshu",
  placeName: string,
  destination: string,
): string {
  const keyword = encodeURIComponent(`${destination} ${placeName}`.trim());
  // 不加 source 等额外参数：移动端 web 路由对未知参数会直接 404
  return platform === "douyin"
    ? `https://www.douyin.com/search/${keyword}`
    : `https://www.xiaohongshu.com/search_result?keyword=${keyword}`;
}

/** 取地点名中最具区分度的片段，用于判断搜索结果是否真的与该地点相关 */
function placeKey(placeName: string): string {
  return placeName.replace(/[「」『』·・\s（）()【】]/g, "").slice(0, 4);
}

function pickBestUrl(
  items: { title?: string; snippet?: string; url?: string }[],
  hosts: string[],
  placeName: string,
): string | undefined {
  const key = placeKey(placeName);

  const candidates = items
    .map((item) => ({
      url: matchPlatformUrl(item.url, hosts),
      title: item.title ?? "",
      snippet: item.snippet ?? "",
    }))
    .filter(
      (item): item is { url: string; title: string; snippet: string } =>
        Boolean(item.url),
    );

  if (candidates.length === 0) return undefined;

  // 相关性打分：标题命中 > 摘要命中 > 链接本身包含地点名；全部未命中视为不相关
  const scored = candidates
    .map((item) => {
      let score = 0;
      if (key && item.title.includes(key)) score += 3;
      if (key && item.snippet.includes(key)) score += 2;
      try {
        const decodedPath = decodeURIComponent(item.url);
        if (key && decodedPath.includes(key)) score += 4;
      } catch {
        // 链接无法解码时忽略
      }
      return { url: item.url, score };
    })
    .filter((item) => item.score > 0);

  if (scored.length === 0) return undefined;
  scored.sort((a, b) => b.score - a.score);
  return scored[0].url;
}

type Lookup = (query: string, host: string) => Promise<PublicSearchHit[]>;

function fallbackLinks(place: PlaceDraft, destination: string): PlaceLink {
  return {
    ...place,
    douyin: buildPlatformSearchUrl("douyin", place.name, destination),
    xiaohongshu: buildPlatformSearchUrl("xiaohongshu", place.name, destination),
    douyinSearch: true,
    xiaohongshuSearch: true,
  };
}

async function searchPlaceLink(
  lookup: Lookup,
  place: PlaceDraft,
  destination: string,
): Promise<PlaceLink> {
  const queries: {
    platform: "douyin" | "xiaohongshu";
    hosts: string[];
    query: string;
  }[] = [
    {
      platform: "douyin",
      hosts: DOUYIN_HOSTS,
      query: `${place.name} ${destination} 抖音 探店 视频`,
    },
    {
      platform: "xiaohongshu",
      hosts: XHS_HOSTS,
      query: `${place.name} ${destination} 小红书 攻略 笔记`,
    },
  ];

  const result = fallbackLinks(place, destination);

  const settled = await Promise.allSettled(
    queries.map((query) => lookup(query.query, query.hosts[0])),
  );

  settled.forEach((entry, index) => {
    const q = queries[index];
    const url =
      entry.status === "fulfilled"
        ? pickBestUrl(entry.value, q.hosts, place.name)
        : undefined;
    if (url) {
      result[q.platform] = url;
      result[q.platform === "douyin" ? "douyinSearch" : "xiaohongshuSearch"] = false;
    }
  });

  return result;
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;

  const run = async (): Promise<void> => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await worker(items[index]);
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, () => run()),
  );
  return results;
}

/**
 * 为每个推荐地点检索抖音 / 小红书内容链接。
 * 只接受两个平台的真实搜索命中。其余地点回退为已标注的站内搜索页。
 */
export async function searchPlaceLinks(
  places: PlaceDraft[],
  destination: string,
  customHeaders: Record<string, string>,
  options?: { concurrency?: number; timeoutMs?: number; useWebSearch?: boolean; lookup?: Lookup },
): Promise<PlaceLink[]> {
  if (places.length === 0) return [];
  if (options?.useWebSearch === false) {
    return places.map((place) => fallbackLinks(place, destination));
  }

  const client = options?.lookup ? null : new SearchClient(new Config(), customHeaders);
  const lookup: Lookup = options?.lookup ?? (async (query) =>
    (await client?.advancedSearch(query, { count: 10, needUrl: true }))?.web_items ?? []);
  const concurrency = options?.concurrency ?? 4;
  const timeoutMs = options?.timeoutMs ?? 16000;

  const tasks = mapWithConcurrency(places, concurrency, (place) =>
    searchPlaceLink(lookup, place, destination),
  );

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<PlaceLink[]>((resolve) => {
    timer = setTimeout(() => resolve(places.map((place) => fallbackLinks(place, destination))), timeoutMs);
  });

  try {
    return await Promise.race([tasks, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** 生成注入给 LLM 的链接表文本（仅包含真实链接，未命中的显式标注为未检索到） */
export function buildLinkTableText(links: PlaceLink[]): string {
  if (links.length === 0) {
    return "（本次未检索到任何地点的抖音/小红书内容，所有地点均需提示用户自行核实）";
  }

  const typeLabel: Record<PlaceType, string> = {
    attraction: "景点",
    restaurant: "餐厅",
    hotel: "酒店",
  };

  const describe = (
    url: string | undefined,
    isSearch: boolean | undefined,
  ): string => {
    if (!url) return NOT_FOUND_TEXT;
    return isSearch ? `${url}（站内搜索页）` : url;
  };

  return links
    .map((link) => {
      const douyin = describe(link.douyin, link.douyinSearch);
      const xhs = describe(link.xiaohongshu, link.xiaohongshuSearch);
      return `- ${link.name}（${typeLabel[link.type]}）｜抖音：${douyin}｜小红书：${xhs}`;
    })
    .join("\n");
}

/** 收集链接表中允许出现的 URL，供服务端做输出校验 */
export function collectAllowedUrls(links: PlaceLink[]): Set<string> {
  const set = new Set<string>();
  links.forEach((link) => {
    if (link.douyin) set.add(link.douyin);
    if (link.xiaohongshu) set.add(link.xiaohongshu);
  });
  return set;
}
