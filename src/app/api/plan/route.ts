import { NextRequest } from "next/server";
import { SearchClient, Config, HeaderUtils } from "coze-coding-dev-sdk";
import type { TravelRequest, WeatherInfo } from "@/lib/types";
import { streamPlanChat } from "@/lib/llm-call";
import { structureWeatherReport } from "@/lib/weather-report";
import { fetchLocalWeather } from "@/lib/local-weather";
import { fetchDestinationReferences, searchIndexedPages } from "@/lib/public-search";
import { isAdminRequest } from "@/lib/admin-auth";
import { createPlatformTrackingToken } from "@/lib/platform-tracking-token";
import {
  buildLinkTableText,
  searchPlaceLinks,
  type PlaceDraft,
  type PlaceLink,
  type PlaceType,
} from "@/lib/place-links";
import {
  calcCostYuan,
  estimateTokens,
  getDefaultPlanModel,
  loadActivePlanModel,
  recordPlanQuery,
} from "@/lib/plan-telemetry";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BUDGET_LABEL: Record<string, string> = {
  economy: "经济型（追求性价比）",
  comfort: "舒适型（品质与性价比兼顾）",
  luxury: "豪华型（注重体验与品质）",
};

function buildSystemPrompt() {
  return `你是资深旅行规划师「旅迹」。你擅长结合用户的预算、同行人、旅行偏好与目的地实时气温，生成一份贴合并落地、具体到店名与价格的个性化旅游方案。

【地点评分规则】
行程、酒店、景点、美食中出现的每一个具体地点（景点 / 餐厅 / 酒店），都要给出 1-5 星评星与一位小数分值，格式严格为：★★★★☆ 4.3/5
- 依据口碑、人气、体验与性价比综合打分，星数与分值必须对应（5 星=4.6 以上，4 星=3.8-4.5，3 星=3.0-3.7，2 星=2.0-2.9，1 星=2.0 以下）
- 不同地点要拉开差异，禁止全部给满分

【平台链接规则】（非常重要）
- 每个具体地点的介绍信息下方，另起一行给出该地点的抖音与小红书入口，格式严格为：
  平台链接：[抖音](URL) ｜ [小红书](URL)
- 链接文字必须固定为「抖音」「小红书」，禁止写成裸 URL、禁止把完整地址直接贴在正文里（地址很长会把排版撑破）
- 链接行只写「平台链接：」+ 两个 Markdown 链接，不要加表情符号、不要加多余文字
- 链接只能原样复制【地点平台链接表】中给出的 URL，不得修改、拼接、省略参数，严禁自行编造任何 URL
- 链接表中标注「站内搜索页」的，照常按上述格式给出链接，不额外写说明文字（页面会自动标注「搜索页·请自行核实」）
- 若链接表中该地点某平台显示「未检索到」，则写成：平台链接：[抖音](URL) ｜ [小红书](URL) 后面紧跟 6 字以内的括注：（未检索到具体内容，请自行核实）
- 只允许抖音与小红书两个平台，禁止出现其他平台链接
- 在方案最后（出行与气温提醒之后）追加一行统一说明：标注为搜索页的链接表示未检索到该地点的具体图文或视频，请自行核实后再参考

排版要求（非常重要，直接决定界面是否好看）：
- 标题与正文一律不使用表情符号（emoji），标题只用纯文字
- 每日行程中的时段写成一个加粗小标题：**上午**、**下午**、**晚上**，不要写成【上午】这类括号形式
- 若使用 Markdown 表格，最多 4 列、单元格文字不超过 12 个字，避免表格挤爆版面；能不用表格就不用

输出要求（使用 Markdown，中文）：
## 目的地速览
（1-2 句概括目的地气质与适合这样玩的理由）

## 每日行程安排
（按游玩天数逐天列出，每天用 ### Day 1 · 主题 作为小标题，下面按 **上午** **下午** **晚上** 分段，写明具体活动与推荐地点；
  每天午/晚两餐务必标注具体餐厅店名、人均（如：午餐 @「某某餐馆」 人均 ¥xx）与评星；
  每个地点名称后紧跟评星，并在信息下方给出平台链接行；
  每天末尾标注当天住宿：宿「某某酒店」 参考 ¥xxx/晚 + 评星 + 平台链接行；
  节奏张弛有度）

## 酒店住宿推荐
（推荐 2-3 家具体酒店或民宿：名称 + 评星、所在区域或特色、参考价格 ¥xxx/晚、平台链接行；
  必须标注"价格仅供参考，以实际预订为准"；若有【当地美食与住宿实况参考】请优先采用其中真实信息）

## 必去景点推荐
（精选 3-6 个：名称 + 评星、一句"为什么值得去"，并与用户偏好呼应、平台链接行）

## 美食推荐
（推荐 4-6 家具体餐厅/老字号/人气小摊：名称 + 评星、招牌菜 1-2 道、人均消费 ¥xx、平台链接行；
  优先采用【当地美食与住宿实况参考】中的真实店名，避免凭空虚构；正餐与小吃兼顾）

## 预算分配建议
（按交通/住宿/餐饮/门票/购物等类别给出建议占比与日均参考金额，贴合用户的预算档位与游玩天数；
  住宿建议与上文推荐的酒店价格区间一致）

## 出行与气温提醒
（必须结合给定的【目的地近期气温】信息：气温偏低则提醒携带厚外套/保暖衣物与必备药品，气温偏高则提醒防晒补水，有降雨则提醒雨具，给出针对性、可执行的出行清单）`;
}

function buildUserPrompt(
  req: TravelRequest,
  weatherText: string,
  localRefs: string,
  linkTable: string,
) {
  const parts: string[] = [
    `【目的地】${req.destination}`,
    `【游玩天数】${req.days} 天${req.travelDate ? `（计划 ${req.travelDate} 出发）` : ""}`,
    `【预算档位】${BUDGET_LABEL[req.budget] ?? req.budget}`,
    `【同行人】${req.companions.length ? req.companions.join("、") : "未指定"}`,
    `【旅行偏好】${req.preferences.length ? req.preferences.join("、") : "无特别偏好，尝试多样体验"}`,
    req.note ? `【特别说明】${req.note}` : "",
  ].filter(Boolean);

  if (weatherText) {
    parts.push(`\n【目的地近期气温】\n${weatherText}`);
  } else {
    parts.push(
      "\n【目的地近期气温】\n（暂未获取到实时气温，请给出通用的季节性与行前穿衣建议）",
    );
  }

  if (localRefs) {
    parts.push(
      `\n【当地美食与住宿实况参考】\n（以下为网络检索碎片信息，请去伪存真、择优选用，价格仅作参考）\n${localRefs}`,
    );
  }

  parts.push(
    `\n【地点平台链接表】（由真实检索得到，只能原样使用，不得编造，不得使用其他平台）\n${linkTable}`,
  );

  parts.push(
    "\n请基于以上信息生成完整方案：每个具体地点都要带评星与平台链接行，酒店与餐厅推荐具体可查、价格标注清楚；未检索到链接的地点必须如实告知用户自行核实。",
  );
  return parts.join("\n");
}

/** 把结构化天气转成给模型看的紧凑文本（表格数据 + 原始片段） */
function formatWeatherForPrompt(weather: WeatherInfo): string {
  const lines: string[] = [];
  const current = weather.current;
  if (current) {
    const head = [
      current.date && `${current.date}`,
      current.weekday,
      current.condition,
      current.temp && `气温 ${current.temp}℃`,
      current.tempLow && current.tempHigh && `全天 ${current.tempLow}~${current.tempHigh}℃`,
      current.humidity && `湿度 ${current.humidity}`,
      current.wind,
      current.aqi && `空气质量 ${current.aqi}`,
    ]
      .filter(Boolean)
      .join("，");
    if (head) lines.push(`当前天气：${head}`);
  }
  if (weather.daily?.length) {
    lines.push(
      `每日预报：${weather.daily
        .map((day) =>
          [
            day.date,
            day.weekday,
            day.condition,
            day.tempLow && day.tempHigh
              ? `${day.tempLow}~${day.tempHigh}℃`
              : day.tempHigh
                ? `最高 ${day.tempHigh}℃`
                : day.tempLow
                  ? `最低 ${day.tempLow}℃`
                  : "",
          ]
            .filter(Boolean)
            .join(" "),
        )
        .join("；")}`,
    );
  }
  if (weather.summary) lines.push(`原始检索：${weather.summary}`);
  return lines.join("\n");
}

/** 让模型先梳理出本次方案要推荐的具名地点，用于后续平台链接检索 */
const PLACE_LIST_SYSTEM_PROMPT = `你是旅行内容编辑。根据用户需求与检索素材，列出本次方案将要推荐的具名地点清单。
只输出 JSON，不要任何解释、不要 Markdown 代码块，格式：
{"places":[{"name":"地点全名","type":"attraction"}]}
要求：
- name 必须是真实存在的具体地点名（餐厅写店名如「金花小阿妹·白族菜」，景点写景点名，酒店写酒店名），不得使用"当地特色小吃""市中心酒店"这类泛称
- type 只能取 attraction（景点）、restaurant（餐厅）、hotel（酒店）
- 数量 6-8 个，景点 3-4 个、餐厅 2-3 个、酒店 1-2 个`;

function buildPlaceListPrompt(req: TravelRequest, localRefs: string): string {
  const parts: string[] = [
    `【目的地】${req.destination}`,
    `【游玩天数】${req.days} 天`,
    `【预算档位】${BUDGET_LABEL[req.budget] ?? req.budget}`,
    `【同行人】${req.companions.length ? req.companions.join("、") : "未指定"}`,
    `【旅行偏好】${req.preferences.length ? req.preferences.join("、") : "多样的当地体验"}`,
    req.note ? `【特别说明】${req.note}` : "",
  ].filter(Boolean);

  if (localRefs) {
    parts.push(`\n【网络检索素材】（可优先从中选用真实店名）\n${localRefs}`);
  }
  parts.push("\n请按要求输出地点清单 JSON。");
  return parts.join("\n");
}

function parsePlaces(raw: string): PlaceDraft[] {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start === -1 || end <= start) return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.slice(start, end + 1));
  } catch {
    return [];
  }

  const list = (parsed as { places?: unknown }).places;
  if (!Array.isArray(list)) return [];

  const validTypes: PlaceType[] = ["attraction", "restaurant", "hotel"];
  const seen = new Set<string>();
  const places: PlaceDraft[] = [];

  for (const item of list) {
    const name = String((item as { name?: unknown })?.name ?? "").trim();
    const rawType = String((item as { type?: unknown })?.type ?? "").trim();
    const type = validTypes.includes(rawType as PlaceType)
      ? (rawType as PlaceType)
      : "attraction";
    if (!name || name.length > 40 || seen.has(name)) continue;
    seen.add(name);
    places.push({ name, type });
    if (places.length >= 8) break;
  }

  return places;
}

async function fetchWeather(
  destination: string,
  customHeaders: Record<string, string>,
): Promise<WeatherInfo> {
  try {
    const config = new Config();
    const client = new SearchClient(config, customHeaders);
    // 两路检索：当前实况/穿衣指数 + 未来逐日预报，合并后交给结构化解析
    const [currentRes, dailyRes] = await Promise.all([
      client.webSearch(`${destination} 天气预报 未来一周 气温 穿衣指数`, 5, true),
      client.webSearch(`${destination} 未来7天天气预报 每日 最高温 最低温 天气`, 5, true),
    ]);

    const summary = [currentRes.summary, dailyRes.summary]
      .map((item) => item?.trim())
      .filter(Boolean)
      .join("；");
    const snippets = [
      ...(currentRes.web_items ?? []),
      ...(dailyRes.web_items ?? []),
    ]
      .map((item) => item.snippet?.trim())
      .filter(Boolean)
      .slice(0, 7)
      .join("；");

    // 优先使用 AI 摘要，其次回退到搜索结果片段（避免导航文本等噪声混入）
    let text = (summary || snippets || "").slice(0, 2200);

    // 并发检索偶发空结果时，用最短 query 再补一次
    if (!text) {
      const retry = await client.webSearch(`${destination} 天气`, 5);
      text = (retry.web_items ?? [])
        .map((item) => item.snippet?.trim())
        .filter((item): item is string => Boolean(item))
        .slice(0, 3)
        .join("；")
        .slice(0, 1200);
    }

    if (!text) {
      return {
        city: destination,
        summary: "",
        available: false,
      };
    }

    return {
      city: destination,
      summary: text,
      available: true,
    };
  } catch (error) {
    console.error("[plan] weather search failed:", error);
    return {
      city: destination,
      summary: "",
      available: false,
    };
  }
}

/**
 * 并行检索当地的真实餐厅与酒店信息，注入给 LLM 作参考素材，
 * 让推荐尽量具体可查（店名、招牌、价格），降低凭空编造的概率。
 */
async function fetchLocalRefs(
  destination: string,
  customHeaders: Record<string, string>,
): Promise<string> {
  try {
    const config = new Config();
    const client = new SearchClient(config, customHeaders);
    const [foodRes, hotelRes] = await Promise.all([
      client.webSearch(`${destination} 必吃美食 特色餐厅 老字号 推荐 人均价格`, 5),
      client.webSearch(`${destination} 酒店 民宿 推荐 参考价格`, 5),
    ]);

    const snippet = (items: { snippet?: string }[] | undefined) =>
      (items ?? [])
        .map((item) => item.snippet?.trim())
        .filter((s): s is string => Boolean(s))
        .slice(0, 3)
        .join("；");

    const foodText = snippet(foodRes.web_items);
    const hotelText = snippet(hotelRes.web_items);

    const parts: string[] = [];
    if (foodText) parts.push(`【美食参考】${foodText}`);
    if (hotelText) parts.push(`【住宿参考】${hotelText}`);

    return parts.join("\n").slice(0, 900);
  } catch (error) {
    console.error("[plan] local refs search failed:", error);
    return "";
  }
}

export async function POST(request: NextRequest) {
  const customHeaders = HeaderUtils.extractForwardHeaders(request.headers);

  let req: TravelRequest;
  try {
    req = (await request.json()) as TravelRequest;
  } catch {
    return Response.json({ error: "请求体格式错误" }, { status: 400 });
  }

  if (!req.destination?.trim()) {
    return Response.json({ error: "请填写目的地" }, { status: 400 });
  }

  const destination = req.destination.trim();
  const source = request.headers.get("x-eval-source") === "1" && isAdminRequest(request) ? "eval" : "user";
  const usePublicSources = process.env.LVJI_SEARCH === "public";
  const useWebSearch = usePublicSources || process.env.LVJI_COZE_SEARCH !== "off";

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      // 客户端可能提前断开（关闭页面 / 中断请求），此时 enqueue 会抛错，静默跳过即可
      let streamClosed = false;
      const send = (event: string, data: unknown) => {
        if (streamClosed) return;
        try {
          controller.enqueue(
            encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`),
          );
        } catch {
          streamClosed = true;
        }
      };

      const startedAt = Date.now();
      const trackingToken = source === "user" ? createPlatformTrackingToken() : undefined;
      if (trackingToken) send("platform-tracking", { token: trackingToken });
      // 整条链路（检索 + 多次模型调用）可能持续数十秒，定时发 SSE 注释帧，
      // 避免网关把「长时间没有数据」的连接判为死连接而返回 502。
      const heartbeat = setInterval(() => {
        if (streamClosed) return;
        try {
          controller.enqueue(encoder.encode(": keep-alive\n\n"));
        } catch {
          streamClosed = true;
        }
      }, 10000);

      // 读取后台配置的模型与参数（不可用时回退默认模型）
      const defaultModel = getDefaultPlanModel();
      const modelConfig = await loadActivePlanModel().catch(() => defaultModel);
      // 实际生效模型（可能因主模型不可用而回退）
      let usedModel = modelConfig;

      let systemPrompt = "";
      let userPrompt = "";
      let outputText = "";
      let promptTokens = 0;
      let completionTokens = 0;
      // 多次模型调用的 usage 需全部来自 provider，否则整体退回估算
      let usageFromProvider = true;
      let isSuccess = true;
      let errorMessage: string | undefined;

      try {
        // 1. 并行查询：目的地实时气温 + 当地美食/住宿实况
        const [rawWeather, localRefs] = usePublicSources
          ? await Promise.all([
              fetchLocalWeather(destination),
              fetchDestinationReferences(destination),
            ])
          : useWebSearch
            ? await Promise.all([
                fetchWeather(destination, customHeaders),
                fetchLocalRefs(destination, customHeaders),
              ])
            : [{ city: destination, summary: "", available: false }, ""] as const;
        systemPrompt = buildSystemPrompt();

        // 2. 并行：把气温检索结果整理成表格数据 + 梳理本次要推荐的具名地点
        send("progress", {
          stage: "weather",
          text: "正在整理当地气温与未来预报…",
        });

        let places: PlaceDraft[] = [];
        const weatherTask = usePublicSources
          ? Promise.resolve({
              info: rawWeather,
              promptTokens: 0,
              completionTokens: 0,
              usageFromProvider: true,
            })
          : structureWeatherReport({
              city: destination,
              rawText: rawWeather.summary,
              available: rawWeather.available,
              model: usedModel,
              forwardHeaders: customHeaders,
            });
        const [weatherReport] = await Promise.all([
          weatherTask.then((report) => {
            send("weather", report.info);
            return report;
          }),
          (async () => {
            send("progress", {
              stage: "places",
              text: "正在梳理本次要推荐的景点、餐厅与酒店…",
            });
            try {
              let placeRaw = "";
              const placeResult = await streamPlanChat({
                model: usedModel,
                systemPrompt: PLACE_LIST_SYSTEM_PROMPT,
                userPrompt: buildPlaceListPrompt(req, localRefs),
                forwardHeaders: customHeaders,
                onDelta: (text: string) => {
                  placeRaw += text;
                },
              });
              places = parsePlaces(placeRaw);
              promptTokens += placeResult.promptTokens;
              completionTokens += placeResult.completionTokens;
              usageFromProvider = usageFromProvider && placeResult.usageFromProvider;
            } catch (error) {
              console.error("[plan] place list failed:", error);
            }
          })(),
        ]);

        const weather = weatherReport.info;
        promptTokens += weatherReport.promptTokens;
        completionTokens += weatherReport.completionTokens;
        usageFromProvider = usageFromProvider && weatherReport.usageFromProvider;

        let placeLinks: PlaceLink[] = [];
        if (places.length > 0) {
          send("progress", {
            stage: "links",
            text: useWebSearch
              ? `正在检索 ${places.length} 个地点的抖音 / 小红书内容…`
              : `正在生成 ${places.length} 个地点的抖音 / 小红书搜索链接…`,
          });
          try {
            placeLinks = await searchPlaceLinks(places, destination, customHeaders, {
              useWebSearch,
              lookup: usePublicSources ? searchIndexedPages : undefined,
            });
          } catch (error) {
            console.error("[plan] place link search failed:", error);
          }
        }
        send("places", { places: placeLinks });

        // 3. 构建提示词并流式生成旅游方案
        userPrompt = buildUserPrompt(
          req,
          formatWeatherForPrompt(weather),
          localRefs,
          buildLinkTableText(placeLinks),
        );

        const runGeneration = async (): Promise<void> => {
          const result = await streamPlanChat({
            model: usedModel,
            systemPrompt,
            userPrompt,
            forwardHeaders: customHeaders,
            onDelta: (text: string) => {
              outputText += text;
              send("delta", { content: text });
            },
          });
          promptTokens += result.promptTokens;
          completionTokens += result.completionTokens;
          usageFromProvider = usageFromProvider && result.usageFromProvider;
        };

        send("progress", {
          stage: "writing",
          text: "正在撰写行程方案（含评星与平台链接）…",
        });

        try {
          await runGeneration();
        } catch (primaryError) {
          // 后台配置的模型不可用且尚未输出任何内容时，自动回退默认模型重试一次
          const canFallback =
            usedModel.modelId !== defaultModel.modelId &&
            outputText.length === 0;
          if (!canFallback) throw primaryError;

          console.error(
            "[plan] active model unavailable, falling back to default:",
            primaryError,
          );
          send("notice", {
            message: "当前配置的模型暂不可用，已自动切换默认模型重新生成",
          });
          send("reset", {});
          outputText = "";
          promptTokens = 0;
          completionTokens = 0;
          usedModel = defaultModel;
          await runGeneration();
        }

        send("done", {});
      } catch (error) {
        isSuccess = false;
        errorMessage = error instanceof Error ? error.message : String(error);
        console.error("[plan] generation failed:", error);
        send("error", {
          message: "方案生成失败，请稍后重试",
        });
      } finally {
        clearInterval(heartbeat);

        // 4. 记录本次查询的 token 用量与成本（provider 未返回 usage 时按文本估算）
        if (!usageFromProvider) {
          promptTokens = estimateTokens(systemPrompt + userPrompt);
          completionTokens = estimateTokens(outputText);
        }
        const costYuan = calcCostYuan(
          promptTokens,
          completionTokens,
          usedModel.inputPricePerMillion,
          usedModel.outputPricePerMillion,
        );
        await recordPlanQuery({
          request: req,
          destination,
          modelId: usedModel.modelId,
          promptTokens,
          completionTokens,
          isEstimated: !usageFromProvider,
          costYuan,
          durationMs: Date.now() - startedAt,
          success: isSuccess,
          errorMessage,
          source,
        });
        try {
          controller.close();
        } catch {
          // 客户端已断开时流可能已被关闭
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
