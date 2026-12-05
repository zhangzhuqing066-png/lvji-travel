import { NextRequest } from "next/server";
import { isAdminRequest } from "@/lib/admin-auth";
import { getDatabaseClient } from "@/storage/database/client";
import type { AdminModelInfo, AdminOverview } from "@/lib/types";
import { LOG_COLUMNS, toLogEntry, type RawLogRow } from "@/lib/admin-logs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 统计窗口：最近 90 天的查询日志 */
const WINDOW_DAYS = 90;
const BUDGET_ORDER = ["economy", "comfort", "luxury"] as const;
const BUDGET_LABEL: Record<string, string> = {
  economy: "经济型",
  comfort: "舒适型",
  luxury: "豪华型",
};

interface SettingsRow {
  active_model_id: string | null;
  temperature: string | null;
}

interface ModelRow {
  model_id: string;
  display_name: string | null;
  input_price_per_million: string | null;
  output_price_per_million: string | null;
  is_enabled: boolean | null;
  is_custom: boolean | null;
  provider: string | null;
  base_url: string | null;
  api_model: string | null;
  api_key: string | null;
  traffic_percent: string | null;
  sort_order: number | null;
}

const round6 = (value: number): number => Math.round(value * 1_000_000) / 1_000_000;

/** 上海时区日期键（YYYY/MM/DD） */
function shanghaiDayKey(ms: number): string {
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(ms));
}

/** 分页拉取统计窗口内的查询日志（每页 1000，最多 5000 条） */
async function fetchLogsSince(sinceIso: string): Promise<RawLogRow[]> {
  const client = getDatabaseClient();
  const pageSize = 1000;
  const maxRows = 5000;
  const rows: RawLogRow[] = [];

  for (let offset = 0; offset < maxRows; offset += pageSize) {
    const { data, error } = await client
      .from("plan_query_logs")
      .select(LOG_COLUMNS)
      .gte("created_at", sinceIso)
      .eq("source", "user")
      .order("created_at", { ascending: false })
      .range(offset, offset + pageSize - 1);

    if (error) throw new Error(`查询日志失败: ${error.message}`);
    const pageRows = (data ?? []) as RawLogRow[];
    rows.push(...pageRows);
    if (pageRows.length < pageSize) break;
  }

  return rows;
}

export async function GET(request: NextRequest) {
  if (!isAdminRequest(request)) {
    return Response.json({ error: "未登录或登录已过期" }, { status: 401 });
  }

  try {
    const client = getDatabaseClient();
    const sinceIso = new Date(
      Date.now() - WINDOW_DAYS * 24 * 60 * 60 * 1000,
    ).toISOString();

    const [logs, countResult, settingsResult, modelsResult] = await Promise.all([
      fetchLogsSince(sinceIso),
      client
        .from("plan_query_logs")
        .select("*", { count: "exact", head: true })
        .eq("source", "user"),
      client
        .from("admin_settings")
        .select("active_model_id, temperature")
        .eq("id", 1)
        .maybeSingle(),
      client
        .from("ai_models")
        .select(
          "model_id, display_name, input_price_per_million, output_price_per_million, is_enabled, is_custom, provider, base_url, api_model, api_key, traffic_percent, sort_order",
        )
        .order("sort_order", { ascending: true }),
    ]);

    if (countResult.error) {
      throw new Error(`统计总查询数失败: ${countResult.error.message}`);
    }
    if (settingsResult.error) {
      throw new Error(`读取全局配置失败: ${settingsResult.error.message}`);
    }
    if (modelsResult.error) {
      throw new Error(`读取模型列表失败: ${modelsResult.error.message}`);
    }

    let totalTokens = 0;
    let totalCost = 0;
    let durationSum = 0;
    let successCount = 0;

    const destinationCounter = new Map<string, number>();
    const preferenceCounter = new Map<string, number>();
    const companionCounter = new Map<string, number>();
    const budgetCounter = new Map<string, number>();
    const dayCounter = new Map<string, { queries: number; tokens: number; cost: number }>();

    for (const log of logs) {
      const tokens = Number(log.total_tokens) || 0;
      const cost = Number(log.cost_yuan) || 0;
      totalTokens += tokens;
      totalCost += cost;
      durationSum += Number(log.duration_ms) || 0;
      if (log.success) successCount += 1;

      destinationCounter.set(
        log.destination,
        (destinationCounter.get(log.destination) ?? 0) + 1,
      );
      budgetCounter.set(
        log.budget_level,
        (budgetCounter.get(log.budget_level) ?? 0) + 1,
      );
      for (const preference of log.preferences ?? []) {
        preferenceCounter.set(
          preference,
          (preferenceCounter.get(preference) ?? 0) + 1,
        );
      }
      for (const companion of log.companions ?? []) {
        companionCounter.set(
          companion,
          (companionCounter.get(companion) ?? 0) + 1,
        );
      }

      const dayKey = shanghaiDayKey(new Date(log.created_at).getTime());
      const day = dayCounter.get(dayKey) ?? { queries: 0, tokens: 0, cost: 0 };
      day.queries += 1;
      day.tokens += tokens;
      day.cost += cost;
      dayCounter.set(dayKey, day);
    }

    const todayKey = shanghaiDayKey(Date.now());
    const today = dayCounter.get(todayKey) ?? { queries: 0, tokens: 0, cost: 0 };

    const dailyTrend = Array.from({ length: 7 }, (_, index) => {
      const ms = Date.now() - (6 - index) * 24 * 60 * 60 * 1000;
      const key = shanghaiDayKey(ms);
      const aggregate = dayCounter.get(key) ?? { queries: 0, tokens: 0, cost: 0 };
      return {
        date: key,
        label: key.slice(5),
        queries: aggregate.queries,
        tokens: aggregate.tokens,
        costYuan: round6(aggregate.cost),
      };
    });

    const topDestinations = [...destinationCounter.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([name, count]) => ({ name, count }));

    const knownBudgets = new Set<string>(BUDGET_ORDER);
    const extraBudgets = [...budgetCounter.keys()].filter(
      (level) => !knownBudgets.has(level),
    );
    const budgetDistribution = [...BUDGET_ORDER, ...extraBudgets].map(
      (level) => ({
        level,
        label: BUDGET_LABEL[level] ?? level,
        count: budgetCounter.get(level) ?? 0,
      }),
    );

    // 偏好 / 同行人均为多选，百分比按「该类全部勾选次数」为分母（构成比，合计 100%）
    const preferenceTotal = [...preferenceCounter.values()].reduce(
      (sum, value) => sum + value,
      0,
    );
    const companionTotal = [...companionCounter.values()].reduce(
      (sum, value) => sum + value,
      0,
    );
    const toPercent = (count: number, total: number): number =>
      total > 0 ? Math.round((count / total) * 1000) / 10 : 0;

    const preferenceDistribution = [...preferenceCounter.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([name, count]) => ({
        name,
        count,
        percent: toPercent(count, preferenceTotal),
      }));

    const companionDistribution = [...companionCounter.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([name, count]) => ({
        name,
        count,
        percent: toPercent(count, companionTotal),
      }));

    const models: AdminModelInfo[] = ((modelsResult.data ?? []) as ModelRow[]).map(
      (row) => {
        const provider = row.provider === "custom" ? "custom" : "platform";
        return {
          modelId: row.model_id,
          displayName: row.display_name ?? row.model_id,
          inputPricePerMillion: Number(row.input_price_per_million) || 0,
          outputPricePerMillion: Number(row.output_price_per_million) || 0,
          isEnabled: row.is_enabled !== false,
          isCustom: row.is_custom === true,
          provider,
          baseUrl: row.base_url ?? "",
          apiModel: row.api_model ?? "",
          hasApiKey: provider === "custom" && Boolean(row.api_key),
          trafficPercent: Number(row.traffic_percent) || 0,
          sortOrder: row.sort_order ?? 0,
        } as AdminModelInfo;
      },
    );

    const settings = (settingsResult.data as SettingsRow | null) ?? null;

    const overview: AdminOverview = {
      summary: {
        windowDays: WINDOW_DAYS,
        totalQueries: Number(countResult.count) || 0,
        totalTokens,
        totalCostYuan: round6(totalCost),
        avgDurationMs: logs.length ? Math.round(durationSum / logs.length) : 0,
        successRate: logs.length ? successCount / logs.length : 0,
        todayQueries: today.queries,
        todayTokens: today.tokens,
        todayCostYuan: round6(today.cost),
        avgQueriesPerDay: Math.round((logs.length / WINDOW_DAYS) * 100) / 100,
      },
      dailyTrend,
      topDestinations,
      budgetDistribution,
      preferenceDistribution,
      companionDistribution,
      recentLogs: logs.slice(0, 12).map(toLogEntry),
      activeModelId: settings?.active_model_id ?? "doubao-seed-2-0-pro-260215",
      temperature: Number(settings?.temperature ?? 0.9) || 0.9,
      models,
    };

    return Response.json(overview);
  } catch (error) {
    console.error("[admin] overview failed:", error);
    return Response.json({ error: "数据加载失败，请稍后重试" }, { status: 500 });
  }
}
