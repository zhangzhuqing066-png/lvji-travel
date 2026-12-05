import { getDatabaseClient } from "@/storage/database/client";
import { getAdminPassword } from "@/lib/admin-auth";
import { calcCostYuan, getDefaultPlanModel, loadModelConfigById } from "@/lib/plan-telemetry";
import type { AdminLogEntry } from "@/lib/types";

/**
 * 后台冒烟测评执行器
 * ------------------------------------------------------------
 * 设计原则：
 * 1. 全部用例真实调用产品 HTTP 接口（端到端），不使用任何 mock 数据；
 * 2. 生成类用例只真实生成一次（1 天 1 城，控制耗时与成本），其余用例复用其响应做断言；
 * 3. 测评请求通过 `x-eval-source: 1` 标记来源，写入日志时与真实用户流量隔离，不污染运营统计。
 */

export interface EvalCaseOutcome {
  ok: boolean;
  detail: string;
}

interface EvalContext {
  baseUrl: string;
  adminCookie: string | null;
  planText: string | null;
  planStatus: number | null;
  planStartedAt: number;
}

interface EvalCase {
  id: string;
  name: string;
  category: string;
  run: (ctx: EvalContext) => Promise<EvalCaseOutcome>;
}

function getBaseUrl(): string {
  const port = process.env.DEPLOY_RUN_PORT ?? process.env.PORT ?? "5000";
  return `http://127.0.0.1:${port}`;
}

/** 将 SSE 中的 delta 内容合并为完整方案文本 */
function mergeDeltaText(sseText: string): string {
  let merged = "";
  for (const block of sseText.split("\n\n")) {
    if (!block.includes("event: delta")) continue;
    const line = block.split("\n").find((l) => l.startsWith("data: "));
    if (!line) continue;
    try {
      const payload = JSON.parse(line.slice(6)) as { content?: string };
      if (payload.content) merged += payload.content;
    } catch {
      // 忽略单条解析失败
    }
  }
  return merged;
}

/** 从 SSE 中提取 weather 事件的 data */
function extractWeather(sseText: string): { city?: string; summary?: string } | null {
  const match = /event: weather\ndata: (.+)/.exec(sseText);
  if (!match) return null;
  try {
    return JSON.parse(match[1]) as { city?: string; summary?: string };
  } catch {
    return null;
  }
}

async function loginAdmin(ctx: EvalContext): Promise<string | null> {
  try {
    const res = await fetch(`${ctx.baseUrl}/api/admin/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: getAdminPassword() }),
    });
    const setCookie = res.headers.get("set-cookie");
    if (res.status !== 200 || !setCookie) return null;
    return setCookie.split(";")[0];
  } catch {
    return null;
  }
}

export const EVAL_CASES: EvalCase[] = [
  {
    id: "home_accessible",
    name: "用户端首页可正常访问并渲染",
    category: "核心功能",
    run: async (ctx) => {
      const res = await fetch(`${ctx.baseUrl}/`);
      const html = await res.text();
      const ok = res.status === 200 && html.includes("旅迹");
      return { ok, detail: `HTTP ${res.status}｜页面含产品标识：${html.includes("旅迹")}｜HTML 长度 ${html.length}` };
    },
  },
  {
    id: "user_no_admin_entry",
    name: "用户端不暴露后台入口（安全基线）",
    category: "核心功能",
    run: async (ctx) => {
      const res = await fetch(`${ctx.baseUrl}/`);
      const html = await res.text();
      const exposed = html.includes("/admin");
      return { ok: !exposed, detail: exposed ? "首页检测到 /admin 字样，存在入口暴露风险" : "首页无任何后台入口引用" };
    },
  },
  {
    id: "admin_unauthorized",
    name: "未登录访问后台接口被拦截（401）",
    category: "内部后台",
    run: async (ctx) => {
      const res = await fetch(`${ctx.baseUrl}/api/admin/overview`);
      return { ok: res.status === 401, detail: `HTTP ${res.status}（预期 401）` };
    },
  },
  {
    id: "admin_page_guard",
    name: "未登录访问后台页面强制跳转登录",
    category: "内部后台",
    run: async (ctx) => {
      const res = await fetch(`${ctx.baseUrl}/admin`, { redirect: "manual" });
      const location = res.headers.get("location") ?? "";
      const ok = res.status === 307 || res.status === 302 ? location.includes("/admin/login") : false;
      return { ok, detail: `HTTP ${res.status}｜跳转目标：${location || "无"}` };
    },
  },
  {
    id: "admin_login",
    name: "管理员口令登录并签发会话",
    category: "内部后台",
    run: async (ctx) => {
      const cookie = await loginAdmin(ctx);
      ctx.adminCookie = cookie;
      return { ok: Boolean(cookie), detail: cookie ? `会话 Cookie 已签发：${cookie.split("=")[0]}` : "登录失败，未获得会话 Cookie" };
    },
  },
  {
    id: "admin_models",
    name: "后台模型清单可读取（含自定义模型）",
    category: "内部后台",
    run: async (ctx) => {
      if (!ctx.adminCookie) return { ok: false, detail: "缺少管理员会话，无法读取模型清单" };
      const res = await fetch(`${ctx.baseUrl}/api/admin/settings`, { headers: { cookie: ctx.adminCookie } });
      const payload = (await res.json()) as { models?: Array<{ modelId: string; isEnabled?: boolean; isCustom?: boolean }>; activeModelId?: string };
      const models = payload.models ?? [];
      const ok = res.status === 200 && models.length > 0;
      return {
        ok,
        detail: `HTTP ${res.status}｜模型 ${models.length} 个（启用 ${models.filter((m) => m.isEnabled !== false).length} 个 / 自定义 ${models.filter((m) => m.isCustom).length} 个）｜生效：${payload.activeModelId ?? "-"}`,
      };
    },
  },
  {
    id: "admin_model_test",
    name: "当前生效模型连通性可用",
    category: "内部后台",
    run: async (ctx) => {
      if (!ctx.adminCookie) return { ok: false, detail: "缺少管理员会话，无法测试模型" };
      const settingsRes = await fetch(`${ctx.baseUrl}/api/admin/settings`, { headers: { cookie: ctx.adminCookie } });
      const settings = (await settingsRes.json()) as { activeModelId?: string; temperature?: number };
      const modelId = settings.activeModelId ?? "doubao-seed-2-0-pro-260215";
      const res = await fetch(`${ctx.baseUrl}/api/admin/models/test`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: ctx.adminCookie },
        body: JSON.stringify({ modelId, temperature: settings.temperature ?? 0.6 }),
      });
      const payload = (await res.json()) as { ok?: boolean; reply?: string; error?: string; latencyMs?: number };
      return {
        ok: payload.ok === true,
        detail: `模型 ${modelId}｜结果：${payload.ok ? `连通（${payload.latencyMs}ms，回复「${payload.reply ?? ""}」）` : `不可用（${payload.error ?? "未知错误"}）`}`,
      };
    },
  },
  {
    id: "plan_validation",
    name: "缺少目的地等必填项时拒绝生成",
    category: "核心功能",
    run: async (ctx) => {
      const res = await fetch(`${ctx.baseUrl}/api/plan`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-eval-source": "1" },
        body: JSON.stringify({ days: 3, budget: "comfort" }),
      });
      return { ok: res.status === 400, detail: `HTTP ${res.status}（预期 400 参数校验拦截）` };
    },
  },
  {
    id: "plan_stream",
    name: "按需求流式生成个性化旅游方案",
    category: "核心功能",
    run: async (ctx) => {
      if (!ctx.adminCookie) return { ok: false, detail: "缺少管理员会话，无法隔离测评日志" };
      const startedAt = Date.now();
      ctx.planStartedAt = startedAt;
      const res = await fetch(`${ctx.baseUrl}/api/plan`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-eval-source": "1",
          cookie: ctx.adminCookie,
        },
        body: JSON.stringify({
          destination: "西安",
          days: 1,
          budget: "comfort",
          companions: ["独自出行"],
          preferences: ["历史文化", "美食之旅"],
          note: "后台冒烟测评自动生成",
        }),
      });
      const text = await res.text();
      ctx.planText = text;
      ctx.planStatus = res.status;
      const hasWeather = text.includes("event: weather");
      const hasDelta = text.includes("event: delta");
      const hasDone = text.includes("event: done");
      const ok = res.status === 200 && hasWeather && hasDelta && hasDone;
      return {
        ok,
        detail: `HTTP ${res.status}｜weather=${hasWeather} delta=${hasDelta} done=${hasDone}｜耗时 ${Date.now() - startedAt}ms｜方案字符数 ${mergeDeltaText(text).length}`,
      };
    },
  },
  {
    id: "weather_alert",
    name: "目的地实时气温提醒数据可用",
    category: "核心功能",
    run: async (ctx) => {
      if (!ctx.planText) return { ok: false, detail: "缺少生成结果，无法校验气温提醒" };
      const weather = extractWeather(ctx.planText);
      if (!weather?.summary) return { ok: false, detail: "SSE 未推送 weather 事件或缺少气温摘要" };
      const hasTemperature = /\d+\s*(℃|°C)/.test(weather.summary);
      const preview = weather.summary.replace(/\s+/g, " ").slice(0, 120);
      return {
        ok: hasTemperature,
        detail: `城市：${weather.city ?? "-"}｜含温度数值：${hasTemperature}｜摘要：${preview}`,
      };
    },
  },
  {
    id: "plan_hotel_price",
    name: "方案含具体酒店推荐及参考价格",
    category: "核心功能",
    run: async (ctx) => {
      if (!ctx.planText) return { ok: false, detail: "缺少生成结果，无法校验酒店推荐" };
      const plan = mergeDeltaText(ctx.planText);
      const hasHotel = /酒店|民宿|客栈|公寓/.test(plan);
      const hasPrice = /¥\s*\d+|\d+\s*元/.test(plan);
      return {
        ok: hasHotel && hasPrice,
        detail: `含住宿推荐：${hasHotel}｜含价格标注：${hasPrice}｜是否含"每晚/晚"表述：${/晚/.test(plan)}`,
      };
    },
  },
  {
    id: "plan_food_price",
    name: "方案含具体餐厅推荐及人均消费",
    category: "核心功能",
    run: async (ctx) => {
      if (!ctx.planText) return { ok: false, detail: "缺少生成结果，无法校验美食推荐" };
      const plan = mergeDeltaText(ctx.planText);
      const hasFood = /美食|餐|小吃|馆子/.test(plan);
      const hasPerCapita = /人均/.test(plan);
      return { ok: hasFood && hasPerCapita, detail: `含美食推荐：${hasFood}｜含人均消费标注：${hasPerCapita}` };
    },
  },
  {
    id: "monitor_overview",
    name: "数据监测聚合字段完整",
    category: "数据监测",
    run: async (ctx) => {
      if (!ctx.adminCookie) return { ok: false, detail: "缺少管理员会话，无法读取监测数据" };
      const res = await fetch(`${ctx.baseUrl}/api/admin/overview`, { headers: { cookie: ctx.adminCookie } });
      const payload = (await res.json()) as {
        summary?: { totalQueries?: number; totalTokens?: number; totalCostYuan?: number };
        topDestinations?: unknown[];
        budgetDistribution?: unknown[];
        preferenceDistribution?: unknown[];
      };
      const ok =
        res.status === 200 &&
        Boolean(payload.summary) &&
        Array.isArray(payload.topDestinations) &&
        Array.isArray(payload.budgetDistribution) &&
        Array.isArray(payload.preferenceDistribution);
      return {
        ok,
        detail: `HTTP ${res.status}｜查询 ${payload.summary?.totalQueries ?? 0} 次｜Token ${payload.summary?.totalTokens ?? 0}｜成本 ¥${payload.summary?.totalCostYuan ?? 0}｜目的地榜 ${payload.topDestinations?.length ?? 0} 项`,
      };
    },
  },
  {
    id: "monitor_cost_calc",
    name: "token 用量与成本口径正确",
    category: "数据监测",
    run: async (ctx) => {
      if (!ctx.adminCookie) return { ok: false, detail: "缺少管理员会话，无法校验成本" };
      const res = await fetch(`${ctx.baseUrl}/api/admin/logs?page=1&pageSize=1&source=eval`, { headers: { cookie: ctx.adminCookie } });
      const payload = (await res.json()) as { logs?: AdminLogEntry[] };
      const latest = payload.logs?.[0];
      if (!latest?.success || !ctx.planStartedAt || Date.parse(latest.createdAt) < ctx.planStartedAt) {
        return { ok: false, detail: "本次测评暂无已完成的查询日志，无法校验成本记录" };
      }
      const model = (await loadModelConfigById(latest.modelId)) ?? getDefaultPlanModel();
      const tokenConsistent = latest.totalTokens === latest.promptTokens + latest.completionTokens;
      const expected = calcCostYuan(
        latest.promptTokens, latest.completionTokens,
        model.inputPricePerMillion, model.outputPricePerMillion,
      );
      const costConsistent = latest.costYuan === expected;
      return {
        ok: tokenConsistent && costConsistent,
        detail: `模型 ${latest.modelId}｜输入 ${latest.promptTokens} + 输出 ${latest.completionTokens} = ${latest.totalTokens}｜成本 ¥${latest.costYuan.toFixed(6)}，预期 ¥${expected.toFixed(6)}`,
      };
    },
  },
];

export interface EvalRunSummary {
  total: number;
  passed: number;
  failed: number;
  durationMs: number;
}

/** 执行一次完整测评：逐条用例执行并落库，最后更新批次汇总 */
export async function executeEvalRun(runId: number): Promise<void> {
  const client = getDatabaseClient();
  const ctx: EvalContext = {
    baseUrl: getBaseUrl(),
    adminCookie: null,
    planText: null,
    planStatus: null,
    planStartedAt: 0,
  };
  const startedAt = Date.now();

  try {
    for (const evalCase of EVAL_CASES) {
      const caseStarted = Date.now();
      let outcome: EvalCaseOutcome;
      try {
        outcome = await evalCase.run(ctx);
      } catch (error) {
        outcome = {
          ok: false,
          detail: `执行异常：${error instanceof Error ? error.message : String(error)}`,
        };
      }
      await client.from("eval_results").insert({
        run_id: runId,
        case_id: evalCase.id,
        case_name: evalCase.name,
        category: evalCase.category,
        status: outcome.ok ? "passed" : "failed",
        duration_ms: Date.now() - caseStarted,
        detail: outcome.detail.slice(0, 1000),
      });
    }

    const { data: results } = await client
      .from("eval_results")
      .select("status")
      .eq("run_id", runId);
    const rows = (results ?? []) as Array<{ status: string }>;
    const passed = rows.filter((row) => row.status === "passed").length;

    await client
      .from("eval_runs")
      .update({
        status: "completed",
        total_cases: rows.length,
        passed_cases: passed,
        failed_cases: rows.length - passed,
        duration_ms: Date.now() - startedAt,
        finished_at: new Date().toISOString(),
      })
      .eq("id", runId);
  } catch (error) {
    console.error("[eval] execute run failed:", error);
    await client
      .from("eval_runs")
      .update({
        status: "failed",
        duration_ms: Date.now() - startedAt,
        finished_at: new Date().toISOString(),
      })
      .eq("id", runId);
  }
}
