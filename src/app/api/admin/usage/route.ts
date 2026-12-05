import { NextRequest } from "next/server";
import { isAdminRequest } from "@/lib/admin-auth";
import { getDatabaseClient } from "@/storage/database/client";
import type { AdminUsagePayload, AdminUsageModelStat } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const PAGE_SIZE = 1000;
const MAX_ROWS = 5000;

type UsageRange = AdminUsagePayload["range"];

interface RawUsageRow {
  model_id: string;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  is_estimated: boolean;
  cost_yuan: string | number;
  duration_ms: number;
  success: boolean;
  created_at: string;
}

interface ModelNameRow {
  model_id: string;
  display_name: string | null;
}

const round6 = (value: number): number => Math.round(value * 1_000_000) / 1_000_000;

/** 上海时区当天 00:00 对应的时间戳 */
function startOfShanghaiDay(ms: number): number {
  const local = ms + SHANGHAI_OFFSET_MS;
  return Math.floor(local / DAY_MS) * DAY_MS - SHANGHAI_OFFSET_MS;
}

/** 本周一 00:00（上海时区） */
function startOfShanghaiWeek(ms: number): number {
  const dayStart = startOfShanghaiDay(ms);
  const localDayIndex = Math.floor((dayStart + SHANGHAI_OFFSET_MS) / DAY_MS);
  // 1970-01-01 为星期四：(localDayIndex + 4) % 7 → 0 表示周日
  const weekday = (localDayIndex + 4) % 7;
  const daysFromMonday = (weekday + 6) % 7;
  return dayStart - daysFromMonday * DAY_MS;
}

/** 本月 1 日 00:00（上海时区） */
function startOfShanghaiMonth(ms: number): number {
  const dayStart = startOfShanghaiDay(ms);
  const localDate = new Date(dayStart + SHANGHAI_OFFSET_MS);
  const monthStartLocal = Date.UTC(
    localDate.getUTCFullYear(),
    localDate.getUTCMonth(),
    1,
  );
  return monthStartLocal - SHANGHAI_OFFSET_MS;
}

function parseRange(value: string | null): UsageRange {
  if (value === "month" || value === "quarter" || value === "all") return value;
  return "week";
}

function rangeStartMs(range: UsageRange, now: number): number {
  if (range === "week") return startOfShanghaiWeek(now);
  if (range === "month") return startOfShanghaiMonth(now);
  if (range === "quarter") return startOfShanghaiDay(now) - 89 * DAY_MS;
  return 0;
}

/** 上海时区日期键 YYYY/MM/DD */
function shanghaiDayKey(ms: number): string {
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(ms));
}

async function fetchUsageRows(
  sinceIso: string | null,
  modelId: string,
): Promise<RawUsageRow[]> {
  const client = getDatabaseClient();
  const rows: RawUsageRow[] = [];

  for (let offset = 0; offset < MAX_ROWS; offset += PAGE_SIZE) {
    let query = client
      .from("plan_query_logs")
      .select(
        "model_id, prompt_tokens, completion_tokens, total_tokens, is_estimated, cost_yuan, duration_ms, success, created_at",
      )
      .eq("source", "user");
    if (sinceIso) query = query.gte("created_at", sinceIso);
    if (modelId !== "all") query = query.eq("model_id", modelId);

    const { data, error } = await query
      .order("created_at", { ascending: false })
      .range(offset, offset + PAGE_SIZE - 1);
    if (error) throw new Error(`查询用量日志失败: ${error.message}`);

    const pageRows = (data ?? []) as RawUsageRow[];
    rows.push(...pageRows);
    if (pageRows.length < PAGE_SIZE) break;
  }

  return rows;
}

export async function GET(request: NextRequest) {
  if (!isAdminRequest(request)) {
    return Response.json({ error: "未登录或登录已过期" }, { status: 401 });
  }

  const url = new URL(request.url);
  const range = parseRange(url.searchParams.get("range"));
  const modelFilter = url.searchParams.get("modelId")?.trim() || "all";
  const now = Date.now();
  const startMs = rangeStartMs(range, now);
  const sinceIso = startMs > 0 ? new Date(startMs).toISOString() : null;

  try {
    const client = getDatabaseClient();
    const [rows, modelsResult] = await Promise.all([
      fetchUsageRows(sinceIso, modelFilter),
      client.from("ai_models").select("model_id, display_name"),
    ]);
    if (modelsResult.error) {
      throw new Error(`读取模型列表失败: ${modelsResult.error.message}`);
    }

    const nameMap = new Map<string, string>();
    for (const item of (modelsResult.data ?? []) as ModelNameRow[]) {
      nameMap.set(item.model_id, item.display_name ?? item.model_id);
    }

    interface Aggregate {
      modelId: string;
      queries: number;
      successQueries: number;
      promptTokens: number;
      completionTokens: number;
      totalTokens: number;
      costYuan: number;
      durationSum: number;
      estimatedCount: number;
    }

    const perModel = new Map<string, Aggregate>();
    const perDay = new Map<
      string,
      { queries: number; tokens: number; cost: number }
    >();

    let totalQueries = 0;
    let totalSuccess = 0;
    let totalPrompt = 0;
    let totalCompletion = 0;
    let totalTokens = 0;
    let totalCost = 0;
    let totalDuration = 0;

    for (const row of rows) {
      const cost = Number(row.cost_yuan) || 0;
      const agg = perModel.get(row.model_id) ?? {
        modelId: row.model_id,
        queries: 0,
        successQueries: 0,
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        costYuan: 0,
        durationSum: 0,
        estimatedCount: 0,
      };
      agg.queries += 1;
      if (row.success) agg.successQueries += 1;
      agg.promptTokens += row.prompt_tokens ?? 0;
      agg.completionTokens += row.completion_tokens ?? 0;
      agg.totalTokens += row.total_tokens ?? 0;
      agg.costYuan += cost;
      agg.durationSum += row.duration_ms ?? 0;
      if (row.is_estimated) agg.estimatedCount += 1;
      perModel.set(row.model_id, agg);

      totalQueries += 1;
      if (row.success) totalSuccess += 1;
      totalPrompt += row.prompt_tokens ?? 0;
      totalCompletion += row.completion_tokens ?? 0;
      totalTokens += row.total_tokens ?? 0;
      totalCost += cost;
      totalDuration += row.duration_ms ?? 0;

      const createdMs = new Date(row.created_at).getTime();
      if (Number.isFinite(createdMs)) {
        const key = shanghaiDayKey(createdMs);
        const dayAgg = perDay.get(key) ?? { queries: 0, tokens: 0, cost: 0 };
        dayAgg.queries += 1;
        dayAgg.tokens += row.total_tokens ?? 0;
        dayAgg.cost += cost;
        perDay.set(key, dayAgg);
      }
    }

    const models: AdminUsageModelStat[] = [...perModel.values()]
      .sort((a, b) => b.queries - a.queries || b.totalTokens - a.totalTokens)
      .map((agg) => ({
        modelId: agg.modelId,
        displayName: nameMap.get(agg.modelId) ?? agg.modelId,
        queries: agg.queries,
        successQueries: agg.successQueries,
        promptTokens: agg.promptTokens,
        completionTokens: agg.completionTokens,
        totalTokens: agg.totalTokens,
        costYuan: round6(agg.costYuan),
        avgDurationMs: agg.queries > 0 ? Math.round(agg.durationSum / agg.queries) : 0,
        estimatedCount: agg.estimatedCount,
      }));

    const trendStart = Math.max(
      startOfShanghaiDay(now) - 30 * DAY_MS,
      startMs > 0 ? startOfShanghaiDay(startMs) : Number.MIN_SAFE_INTEGER,
    );
    const trendDays = Math.min(
      31,
      Math.max(1, Math.round((startOfShanghaiDay(now) - trendStart) / DAY_MS) + 1),
    );
    const dailyTrend = Array.from({ length: trendDays }, (_, index) => {
      const ms = trendStart + index * DAY_MS;
      const key = shanghaiDayKey(ms);
      const agg = perDay.get(key) ?? { queries: 0, tokens: 0, cost: 0 };
      return {
        date: key,
        label: key.slice(5),
        queries: agg.queries,
        tokens: agg.tokens,
        costYuan: round6(agg.cost),
      };
    });

    const payload: AdminUsagePayload = {
      range,
      rangeLabel:
        range === "week"
          ? "本周"
          : range === "month"
            ? "本月"
            : range === "quarter"
              ? "近 90 天"
              : "全部",
      sinceIso: sinceIso ?? "",
      modelId: modelFilter,
      summary: {
        queries: totalQueries,
        successQueries: totalSuccess,
        promptTokens: totalPrompt,
        completionTokens: totalCompletion,
        totalTokens,
        costYuan: round6(totalCost),
        avgDurationMs:
          totalQueries > 0 ? Math.round(totalDuration / totalQueries) : 0,
      },
      models,
      dailyTrend,
    };

    return Response.json(payload);
  } catch (error) {
    console.error("[admin] load usage failed:", error);
    return Response.json({ error: "用量统计加载失败，请稍后重试" }, { status: 500 });
  }
}
