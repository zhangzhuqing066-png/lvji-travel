export interface PublicSearchHit {
  title?: string;
  snippet?: string;
  url?: string;
}

const HTML_ENTITIES: Record<string, string> = {
  amp: "&", apos: "'", gt: ">", lt: "<", nbsp: " ", quot: '"',
};

function plainText(value: string): string {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (_, entity: string) => {
      if (!entity.startsWith("#")) return HTML_ENTITIES[entity] ?? "";
      const hex = entity[1] === "x" || entity[1] === "X";
      const code = Number.parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10);
      return code <= 0x10ffff ? String.fromCodePoint(code) : "";
    })
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function itemField(item: string, tag: "title" | "description" | "link"): string {
  const value = new RegExp("<" + tag + ">([\\s\\S]*?)</" + tag + ">", "i").exec(item)?.[1];
  return plainText(value ?? "");
}

export async function searchIndexedPages(query: string, host?: string): Promise<PublicSearchHit[]> {
  const url = new URL("https://www.bing.com/search");
  url.search = new URLSearchParams({
    format: "rss",
    mkt: "zh-CN",
    q: host ? "site:" + host + " " + query : query,
  }).toString();
  const response = await fetch(url, {
    headers: { Accept: "application/rss+xml, application/xml;q=0.9" },
    next: { revalidate: 3_600 },
    signal: AbortSignal.timeout(6_000),
  });
  if (!response.ok) return [];
  const xml = await response.text();
  return Array.from(xml.matchAll(/<item>([\s\S]*?)<\/item>/gi), ([, item]) => ({
    title: itemField(item, "title").slice(0, 160),
    snippet: itemField(item, "description").slice(0, 220),
    url: itemField(item, "link"),
  })).slice(0, 12);
}

export async function fetchDestinationReferences(destination: string): Promise<string> {
  const [food, lodging] = await Promise.allSettled([
    searchIndexedPages(destination + " 特色美食 当地餐厅 人均消费"),
    searchIndexedPages(destination + " 住宿 酒店 民宿 推荐"),
  ]);
  // Search snippets are external reference material. Require both the place and the topic before using them.
  const city = destination.split(/[，,]/, 1)[0].replace(/市$/, "");
  const collect = (result: PromiseSettledResult<PublicSearchHit[]>, topic: RegExp) =>
    result.status === "fulfilled"
      ? [...new Set(result.value
          .map((item) => [item.title, item.snippet].filter(Boolean).join("："))
          .filter((text) => text.includes(city) && topic.test(text)))]
        .slice(0, 3).join("；")
      : "";
  const foodText = collect(food, /美食|餐厅|小吃|人均|restaurant|food/i);
  const lodgingText = collect(lodging, /酒店|住宿|客房|民宿|hotel/i);
  return [foodText && "【美食参考】" + foodText, lodgingText && "【住宿参考】" + lodgingText]
    .filter(Boolean).join("\n").slice(0, 900);
}
