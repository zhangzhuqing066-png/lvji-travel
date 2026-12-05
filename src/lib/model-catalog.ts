import type { SupabaseClient } from "@supabase/supabase-js";
import { getOllamaConfig } from "@/lib/ollama-config";

/**
 * 内置模型清单：平台当前可用的模型及参考计费单价（元 / 百万 tokens）。
 * 单价为参考值，管理员可在后台按实际计费口径调整。
 */
export interface BuiltinModelSeed {
  modelId: string;
  displayName: string;
  inputPricePerMillion: number;
  outputPricePerMillion: number;
  sortOrder: number;
}

export const DEFAULT_ACTIVE_MODEL_ID = "doubao-seed-2-0-pro-260215";

export const BUILTIN_MODELS: BuiltinModelSeed[] = [
  {
    modelId: "doubao-seed-2-0-pro-260215",
    displayName: "豆包 Seed 2.0 Pro · 旗舰规划",
    inputPricePerMillion: 0.8,
    outputPricePerMillion: 8,
    sortOrder: 1,
  },
  {
    modelId: "doubao-seed-2-1-turbo-260628",
    displayName: "豆包 Seed 2.1 Turbo · 高性价比",
    inputPricePerMillion: 0.5,
    outputPricePerMillion: 4,
    sortOrder: 2,
  },
  {
    modelId: "doubao-seed-2-0-lite-260215",
    displayName: "豆包 Seed 2.0 Lite · 均衡低成本",
    inputPricePerMillion: 0.3,
    outputPricePerMillion: 3,
    sortOrder: 3,
  },
  {
    modelId: "doubao-seed-2-0-mini-260215",
    displayName: "豆包 Seed 2.0 Mini · 轻量高并发",
    inputPricePerMillion: 0.1,
    outputPricePerMillion: 0.8,
    sortOrder: 4,
  },
  {
    modelId: "glm-5-2-260617",
    displayName: "智谱 GLM-5.2",
    inputPricePerMillion: 1,
    outputPricePerMillion: 4,
    sortOrder: 5,
  },
  {
    modelId: "glm-5-0-260211",
    displayName: "智谱 GLM-5.0",
    inputPricePerMillion: 1,
    outputPricePerMillion: 4,
    sortOrder: 6,
  },
  {
    modelId: "glm-5-turbo-260316",
    displayName: "智谱 GLM-5 Turbo",
    inputPricePerMillion: 0.6,
    outputPricePerMillion: 2.4,
    sortOrder: 7,
  },
  {
    modelId: "minimax-m2-5-260212",
    displayName: "MiniMax M2.5",
    inputPricePerMillion: 0.8,
    outputPricePerMillion: 4,
    sortOrder: 8,
  },
  {
    modelId: "minimax-m2-7-260318",
    displayName: "MiniMax M2.7",
    inputPricePerMillion: 1,
    outputPricePerMillion: 5,
    sortOrder: 9,
  },
  {
    modelId: "qwen-3-5-plus-260215",
    displayName: "通义千问 3.5 Plus",
    inputPricePerMillion: 0.8,
    outputPricePerMillion: 2,
    sortOrder: 10,
  },
];

/**
 * 保证模型目录与全局配置存在（生产环境首次访问后台时自动初始化，幂等）。
 * - 模型表为空时播种内置模型清单
 * - 全局配置单行（id=1）缺失时补齐
 */
export async function ensureModelCatalog(client: SupabaseClient): Promise<void> {
  const ollama = process.env.LVJI_DATABASE === "sqlite" ? getOllamaConfig() : null;
  const { count, error: countError } = await client
    .from("ai_models")
    .select("id", { count: "exact", head: true });
  if (countError) {
    throw new Error(`检查模型目录失败: ${countError.message}`);
  }

  if (!count || count === 0) {
    const entries = ollama
      ? [{
          model_id: ollama.modelId,
          display_name: `Ollama · ${ollama.modelId}`,
          input_price_per_million: 0,
          output_price_per_million: 0,
          is_enabled: true,
          is_custom: false,
          provider: "custom",
          base_url: ollama.baseUrl,
          api_key: ollama.apiKey,
          api_model: ollama.modelId,
          sort_order: 1,
        }]
      : BUILTIN_MODELS.map((model) => ({
        model_id: model.modelId,
        display_name: model.displayName,
        input_price_per_million: model.inputPricePerMillion.toFixed(4),
        output_price_per_million: model.outputPricePerMillion.toFixed(4),
        is_enabled: true,
        is_custom: false,
        provider: "platform",
        sort_order: model.sortOrder,
      }));
    const { error: insertError } = await client.from("ai_models").upsert(
      entries,
      { onConflict: "model_id", ignoreDuplicates: true },
    );
    if (insertError) {
      throw new Error(`初始化模型目录失败: ${insertError.message}`);
    }
  }

  const { data: settingsRow, error: settingsError } = await client
    .from("admin_settings")
    .select("id")
    .eq("id", 1)
    .maybeSingle();
  if (settingsError) {
    throw new Error(`检查全局配置失败: ${settingsError.message}`);
  }
  if (!settingsRow) {
    const { error: upsertError } = await client.from("admin_settings").upsert(
      {
        id: 1,
        active_model_id: ollama?.modelId ?? DEFAULT_ACTIVE_MODEL_ID,
        temperature: ollama ? "0.60" : "0.90",
        updated_at: new Date().toISOString(),
      },
      { onConflict: "id", ignoreDuplicates: true },
    );
    if (upsertError) {
      throw new Error(`初始化全局配置失败: ${upsertError.message}`);
    }
  }
}
