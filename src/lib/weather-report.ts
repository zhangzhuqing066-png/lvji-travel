import { streamPlanChat } from "@/lib/llm-call";
import type { ActivePlanModel } from "@/lib/plan-telemetry";
import type { WeatherDay, WeatherInfo } from "@/lib/types";

const WEATHER_STRUCT_SYSTEM_PROMPT = `你是气象信息整理助手。把用户给出的天气检索文本整理成结构化 JSON，用于网页表格展示。
只输出 JSON，不要任何解释、不要 Markdown 代码块，格式：
{"current":{"date":"12-02","weekday":"周三","condition":"晴","temp":"12","tempLow":"2","tempHigh":"18","humidity":"66%","wind":"西风 2级","aqi":"26 优","sunrise":"07:49","sunset":"18:28","clothing":"建议穿薄外套"},"daily":[{"date":"12-02","weekday":"周三","condition":"晴","tempLow":"2","tempHigh":"18"}],"tips":["早晚温差大，建议带一件薄外套"]}
硬性要求：
- 只能使用文本中真实出现的数字与描述，禁止推测、补全或编造任何气温、天气、日期
- 温度只填数字（不带 ℃），最高/最低不明时省略该字段
- daily 只包含文本中明确给出的日期，最多 7 天；没有每日明细时输出空数组 []
- condition 用 2-6 个字概括（如 晴、多云、小雨、阴转多云）
- tips 给 1-3 条可执行的穿衣与出行提醒，必须与给出的气温/天气一致
- 整体无法识别时输出 {}`;

interface RawWeather {
  current?: Partial<WeatherInfo["current"]>;
  daily?: Partial<WeatherDay>[];
  tips?: string[];
}

function pickString(value: unknown, max = 40): string | undefined {
  if (typeof value !== "string" && typeof value !== "number") return undefined;
  const text = String(value).trim();
  if (!text) return undefined;
  return text.slice(0, max);
}

function pickTemp(value: unknown): string | undefined {
  const text = pickString(value, 12);
  if (!text) return undefined;
  const match = text.match(/-?\d+(?:\.\d+)?/);
  if (match) return match[0];
  return text.replace(/[^\d.-]/g, "") || undefined;
}

export interface WeatherReportResult {
  info: WeatherInfo;
  promptTokens: number;
  completionTokens: number;
  usageFromProvider: boolean;
}

/** 把天气检索文本整理成可渲染的表格结构；失败时回退为纯文本展示 */
export async function structureWeatherReport(params: {
  city: string;
  rawText: string;
  available: boolean;
  model: ActivePlanModel;
  forwardHeaders: Record<string, string>;
}): Promise<WeatherReportResult> {
  const base: WeatherInfo = {
    city: params.city,
    summary: params.rawText,
    available: params.available,
  };
  const empty: WeatherReportResult = {
    info: base,
    promptTokens: 0,
    completionTokens: 0,
    usageFromProvider: true,
  };

  if (!params.rawText) return empty;

  try {
    let raw = "";
    const result = await streamPlanChat({
      model: params.model,
      systemPrompt: WEATHER_STRUCT_SYSTEM_PROMPT,
      userPrompt: `【城市】${params.city}\n【天气检索文本】\n${params.rawText}`,
      forwardHeaders: params.forwardHeaders,
      onDelta: (text: string) => {
        raw += text;
      },
    });

    const usage = {
      promptTokens: result.promptTokens,
      completionTokens: result.completionTokens,
      usageFromProvider: result.usageFromProvider,
    };

    const start = raw.indexOf("{");
    const end = raw.lastIndexOf("}");
    if (start < 0 || end <= start) return { ...empty, ...usage };

    const parsed = JSON.parse(raw.slice(start, end + 1)) as RawWeather;
    const current = parsed.current ?? {};
    const daily = Array.isArray(parsed.daily) ? parsed.daily : [];

    const normalizedDaily: WeatherDay[] = daily
      .map((item) => ({
        date: pickString(item.date, 16) ?? "",
        weekday: pickString(item.weekday, 8),
        condition: pickString(item.condition, 12),
        tempLow: pickTemp(item.tempLow),
        tempHigh: pickTemp(item.tempHigh),
      }))
      .filter((item) => item.date && (item.condition || item.tempLow || item.tempHigh))
      .slice(0, 9);

    // 多来源可能给出同一天，按日期去重（保留信息更完整的一条）
    const dedupedDaily: WeatherDay[] = [];
    const seenDate = new Set<string>();
    for (const day of normalizedDaily) {
      const key = day.date.replace(/\D/g, "").slice(-4) || day.date;
      if (seenDate.has(key)) continue;
      seenDate.add(key);
      dedupedDaily.push(day);
    }
    const finalDaily = dedupedDaily.slice(0, 7);

    const normalizedCurrent: WeatherInfo["current"] = {
      date: pickString(current.date, 16),
      weekday: pickString(current.weekday, 8),
      condition: pickString(current.condition, 12),
      temp: pickTemp(current.temp),
      tempLow: pickTemp(current.tempLow),
      tempHigh: pickTemp(current.tempHigh),
      humidity: pickString(current.humidity, 12),
      wind: pickString(current.wind, 16),
      aqi: pickString(current.aqi, 24),
      sunrise: pickString(current.sunrise, 10),
      sunset: pickString(current.sunset, 10),
      clothing: pickString(current.clothing, 40),
    };

    const hasCurrent = Object.values(normalizedCurrent).some(Boolean);
    if (!hasCurrent && finalDaily.length === 0) return { ...empty, ...usage };

    return {
      info: {
        ...base,
        current: hasCurrent ? normalizedCurrent : undefined,
        daily: finalDaily,
        tips: buildRuleTips(normalizedCurrent, finalDaily),
      },
      ...usage,
    };
  } catch (error) {
    console.error("[weather] structure failed:", error);
    return empty;
  }
}

/** 基于气温/天气数值的规则化提醒，保证提醒与数据一致 */
function buildRuleTips(
  current: WeatherInfo["current"],
  daily: WeatherDay[],
): string[] {
  const tips: string[] = [];
  const lows = [current?.tempLow, ...daily.map((d) => d.tempLow)]
    .map((value) => Number.parseFloat(value ?? ""))
    .filter((value) => Number.isFinite(value));
  const highs = [current?.tempHigh, ...daily.map((d) => d.tempHigh)]
    .map((value) => Number.parseFloat(value ?? ""))
    .filter((value) => Number.isFinite(value));
  const conditions = [current?.condition, ...daily.map((d) => d.condition)]
    .filter((value): value is string => Boolean(value))
    .join(" ");

  const minLow = lows.length ? Math.min(...lows) : undefined;
  const maxHigh = highs.length ? Math.max(...highs) : undefined;

  if (minLow !== undefined && minLow <= 5) {
    tips.push(`最低气温约 ${minLow}℃，需备羽绒服或厚外套、围巾手套`);
  } else if (minLow !== undefined && minLow <= 12) {
    tips.push(`最低气温约 ${minLow}℃，早晚偏凉，建议带一件外套或针织衫`);
  }
  if (maxHigh !== undefined && maxHigh >= 30) {
    tips.push(`最高气温约 ${maxHigh}℃，注意防晒、补水和遮阳帽`);
  }
  if (minLow !== undefined && maxHigh !== undefined && maxHigh - minLow >= 10) {
    tips.push(`昼夜温差约 ${Math.round(maxHigh - minLow)}℃，建议洋葱式穿搭便于增减`);
  }
  if (/雨|雪|雷/.test(conditions)) {
    tips.push("预报有降水，随身带折叠伞或防水外套");
  }
  if (/雾|霾/.test(conditions)) {
    tips.push("有雾或霾，佩戴口罩并留意交通能见度");
  }
  if (/晴/.test(conditions) && maxHigh !== undefined && maxHigh >= 22) {
    tips.push("晴天紫外线较强，注意防晒并备好墨镜");
  }
  if (tips.length === 0) {
    tips.push("温差平稳，按当季常服出行即可，出发前再确认一次实时天气");
  }

  return tips;
}
