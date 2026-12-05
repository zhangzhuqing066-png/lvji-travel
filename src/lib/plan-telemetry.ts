import { getDatabaseClient } from "@/storage/database/client";
import { pickModelByTraffic, resolveTrafficWeights } from "@/lib/model-traffic";
import { getOllamaConfig } from "@/lib/ollama-config";
import type { TravelRequest } from "@/lib/types";

/**
 * 旅游规划运行时的模型配置与计量统计：
 * - 从后台配置（admin_settings + ai_models）读取当前生效模型
 * - token 用量 → 成本换算
 * - 每次查询写入 plan_query_logs（供运营台做 token/成本/频率分析）
 */

export interface ActivePlanModel {
  modelId: string;
  temperature: number;
  displayName: string;
  inputPricePerMillion: number;
  outputPricePerMillion: number;
  /** 平台托管模型 or 自定义 OpenAI 兼容接口 */
  provider: "platform" | "custom";
  baseUrl?: string;
  apiKey?: string;
  apiModel?: string;
}

export const DEFAULT_PLAN_MODEL: ActivePlanModel = {
  modelId: "doubao-seed-2-0-pro-260215",
  temperature: 0.9,
  displayName: "豆包 Seed 2.0 Pro",
  inputPricePerMillion: 0.8,
  outputPricePerMillion: 8,
  provider: "platform",
};

export function getDefaultPlanModel(): ActivePlanModel {
  const ollama = getOllamaConfig();
  if (!ollama) return DEFAULT_PLAN_MODEL;

  return {
    ...ollama,
    displayName: ollama.modelId,
    temperature: 0.6,
    inputPricePerMillion: 0,
    outputPricePerMillion: 0,
    provider: "custom",
  };
}

interface SettingsRow {
  active_model_id: string | null;
  temperature: string | null;
}

interface ModelRow {
  display_name: string | null;
  input_price_per_million: string | null;
  output_price_per_million: string | null;
  provider: string | null;
  base_url: string | null;
  api_key: string | null;
  api_model: string | null;
}

interface TrafficModelRow extends ModelRow {
  model_id: string;
  traffic_percent: string | null;
}

function toPrice(value: string | null | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

function toModelConfig(
  modelId: string,
  temperature: number,
  model: ModelRow | null,
): ActivePlanModel {
  const provider = model?.provider === "custom" ? "custom" : "platform";
  return {
    modelId,
    temperature,
    displayName: model?.display_name ?? modelId,
    inputPricePerMillion: toPrice(
      model?.input_price_per_million,
      DEFAULT_PLAN_MODEL.inputPricePerMillion,
    ),
    outputPricePerMillion: toPrice(
      model?.output_price_per_million,
      DEFAULT_PLAN_MODEL.outputPricePerMillion,
    ),
    provider,
    baseUrl: model?.base_url ?? undefined,
    apiKey: model?.api_key ?? undefined,
    apiModel: model?.api_model ?? undefined,
  };
}

/** 按模型标识读取完整模型配置（用于连通性测试等场景），不存在时返回 null */
export async function loadModelConfigById(
  modelId: string,
): Promise<ActivePlanModel | null> {
  try {
    const client = getDatabaseClient();
    const { data, error } = await client
      .from("ai_models")
      .select(
        "display_name, input_price_per_million, output_price_per_million, provider, base_url, api_key, api_model",
      )
      .eq("model_id", modelId)
      .maybeSingle();
    if (error) throw new Error(`读取模型信息失败: ${error.message}`);
    if (!data) return null;
    return toModelConfig(modelId, DEFAULT_PLAN_MODEL.temperature, data as ModelRow);
  } catch (error) {
    console.error("[plan] load model by id failed:", error);
    return null;
  }
}

/**
 * 读取本次请求应使用的模型配置。
 * 支持 A/B 测试：按后台为各模型配置的流量占比做加权随机分流，主模型承接剩余流量。
 * 数据库不可用或未初始化时回退到默认模型，保证用户端主流程不受影响。
 */
export async function loadActivePlanModel(): Promise<ActivePlanModel> {
  const defaultModel = getDefaultPlanModel();

  try {
    const client = getDatabaseClient();
    const { data, error } = await client
      .from("admin_settings")
      .select("active_model_id, temperature")
      .eq("id", 1)
      .maybeSingle();

    if (error) throw new Error(`读取全局配置失败: ${error.message}`);
    if (!data) return defaultModel;

    const row = data as SettingsRow;
    const activeModelId = row.active_model_id?.trim() || defaultModel.modelId;
    const rawTemperature = Number(row.temperature);
    const temperature = Number.isFinite(rawTemperature)
      ? Math.min(Math.max(rawTemperature, 0), 2)
      : defaultModel.temperature;

    const { data: modelData, error: modelError } = await client
      .from("ai_models")
      .select(
        "model_id, display_name, input_price_per_million, output_price_per_million, provider, base_url, api_key, api_model, traffic_percent",
      )
      .eq("is_enabled", true)
      .order("sort_order", { ascending: true });

    if (modelError) throw new Error(`读取模型信息失败: ${modelError.message}`);
    const rows = (modelData ?? []) as TrafficModelRow[];
    if (rows.length === 0) {
      return { ...defaultModel, temperature };
    }

    const weights = resolveTrafficWeights(
      rows.map((item) => ({
        modelId: item.model_id,
        trafficPercent: Number(item.traffic_percent) || 0,
        isActive: item.model_id === activeModelId,
        isEnabled: true,
      })),
    );
    const chosenId = pickModelByTraffic(weights, Math.random()) ?? activeModelId;
    const chosenRow = rows.find((item) => item.model_id === chosenId) ?? null;

    if (weights.length > 1) {
      console.log(
        `[plan] traffic split: ${weights
          .map((item) => `${item.modelId}=${item.percent}%`)
          .join(", ")} -> ${chosenId}`,
      );
    }

    return toModelConfig(chosenId, temperature, chosenRow);
  } catch (error) {
    console.error("[plan] load active model failed:", error);
    return defaultModel;
  }
}

/** 按「元 / 百万 tokens」单价计算本次调用成本（单位：元，保留 6 位小数） */
export function calcCostYuan(
  promptTokens: number,
  completionTokens: number,
  inputPricePerMillion: number,
  outputPricePerMillion: number,
): number {
  const cost =
    (promptTokens / 1_000_000) * inputPricePerMillion +
    (completionTokens / 1_000_000) * outputPricePerMillion;
  return Math.round(cost * 1_000_000) / 1_000_000;
}

/** 兜底 token 估算：中文约 1 token/字，其余按 4 字符/token */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  const cjkCount = (text.match(/[\u4e00-\u9fff]/g) ?? []).length;
  const otherCount = Math.max(text.length - cjkCount, 0);
  return Math.ceil(cjkCount + otherCount / 4);
}

export interface RecordPlanQueryParams {
  request: TravelRequest;
  destination: string;
  modelId: string;
  promptTokens: number;
  completionTokens: number;
  isEstimated: boolean;
  costYuan: number;
  durationMs: number;
  success: boolean;
  errorMessage?: string;
  /** 日志来源：user 真实用户请求 / eval 后台测评请求（统计时隔离，避免污染运营数据） */
  source?: "user" | "eval";
}

/** 写入查询日志（失败不影响用户请求） */
export async function recordPlanQuery(
  params: RecordPlanQueryParams,
): Promise<void> {
  try {
    const client = getDatabaseClient();
    const { error } = await client.from("plan_query_logs").insert({
      destination: params.destination.slice(0, 100),
      days: Number.isFinite(params.request.days) ? params.request.days : 1,
      budget_level: params.request.budget ?? "comfort",
      companions: params.request.companions ?? [],
      preferences: params.request.preferences ?? [],
      model_id: params.modelId,
      prompt_tokens: Math.max(params.promptTokens, 0),
      completion_tokens: Math.max(params.completionTokens, 0),
      total_tokens: Math.max(params.promptTokens + params.completionTokens, 0),
      is_estimated: params.isEstimated,
      cost_yuan: params.costYuan.toFixed(6),
      duration_ms: Math.max(params.durationMs, 0),
      success: params.success,
      error_message: params.errorMessage?.slice(0, 500) ?? null,
      source: params.source ?? "user",
    });
    if (error) throw new Error(`写入查询日志失败: ${error.message}`);
  } catch (error) {
    console.error("[plan] record query log failed:", error);
  }
}
