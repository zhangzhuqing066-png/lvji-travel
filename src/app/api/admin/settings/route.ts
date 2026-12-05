import { NextRequest } from "next/server";
import { isAdminRequest } from "@/lib/admin-auth";
import { getDatabaseClient } from "@/storage/database/client";
import { ensureModelCatalog } from "@/lib/model-catalog";
import { resolveTrafficWeights } from "@/lib/model-traffic";
import type { AdminModelInfo, AdminSettingsPayload } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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

interface SettingsRow {
  active_model_id: string | null;
  temperature: string | null;
}

interface ModelUpdateInput {
  modelId?: string;
  displayName?: string;
  inputPricePerMillion?: number;
  outputPricePerMillion?: number;
  isEnabled?: boolean;
  trafficPercent?: number;
}

interface SettingsUpdateBody {
  activeModelId?: string;
  temperature?: number;
  models?: ModelUpdateInput[];
}

function mapModel(row: ModelRow): AdminModelInfo {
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
  };
}

async function loadPayload(): Promise<AdminSettingsPayload> {
  const client = getDatabaseClient();
  // 保证模型目录与全局配置已初始化（生产环境首次进入后台时自动播种）
  await ensureModelCatalog(client);
  const [settingsResult, modelsResult] = await Promise.all([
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

  if (settingsResult.error) {
    throw new Error(`读取全局配置失败: ${settingsResult.error.message}`);
  }
  if (modelsResult.error) {
    throw new Error(`读取模型列表失败: ${modelsResult.error.message}`);
  }

  const settings = (settingsResult.data as SettingsRow | null) ?? null;
  const models = ((modelsResult.data ?? []) as ModelRow[]).map(mapModel);

  const activeModelId = settings?.active_model_id ?? "doubao-seed-2-0-pro-260215";
  const trafficPlan = resolveTrafficWeights(
    models.map((model) => ({
      modelId: model.modelId,
      trafficPercent: model.trafficPercent,
      isActive: model.modelId === activeModelId,
      isEnabled: model.isEnabled,
    })),
  );

  return {
    activeModelId,
    temperature: Number(settings?.temperature ?? 0.9) || 0.9,
    models,
    trafficPlan,
  };
}

export async function GET(request: NextRequest) {
  if (!isAdminRequest(request)) {
    return Response.json({ error: "未登录或登录已过期" }, { status: 401 });
  }
  try {
    return Response.json(await loadPayload());
  } catch (error) {
    console.error("[admin] load settings failed:", error);
    return Response.json({ error: "配置读取失败，请稍后重试" }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  if (!isAdminRequest(request)) {
    return Response.json({ error: "未登录或登录已过期" }, { status: 401 });
  }

  let body: SettingsUpdateBody;
  try {
    body = (await request.json()) as SettingsUpdateBody;
  } catch {
    return Response.json({ error: "请求格式错误" }, { status: 400 });
  }

  const activeModelId =
    typeof body.activeModelId === "string" ? body.activeModelId.trim() : "";
  const hasTemperatureInput =
    body.temperature !== undefined && body.temperature !== null;
  const temperature = Number(body.temperature);

  if (!activeModelId) {
    return Response.json({ error: "请选择生效模型" }, { status: 400 });
  }
  if (
    hasTemperatureInput &&
    (!Number.isFinite(temperature) || temperature < 0 || temperature > 2)
  ) {
    return Response.json(
      { error: "temperature 需在 0 ~ 2 之间" },
      { status: 400 },
    );
  }

  try {
    const client = getDatabaseClient();

    // 校验模型存在且启用
    const { data: modelData, error: modelError } = await client
      .from("ai_models")
      .select("model_id, is_enabled")
      .eq("model_id", activeModelId)
      .maybeSingle();
    if (modelError) {
      throw new Error(`校验模型失败: ${modelError.message}`);
    }
    if (!modelData) {
      return Response.json({ error: "所选模型不存在" }, { status: 400 });
    }
    if ((modelData as { is_enabled: boolean | null }).is_enabled === false) {
      return Response.json({ error: "所选模型已停用" }, { status: 400 });
    }

    // 更新全局配置（单行，id 固定为 1）；未传 temperature 时沿用当前值
    const { data: currentSettings } = await client
      .from("admin_settings")
      .select("temperature")
      .eq("id", 1)
      .maybeSingle();
    const storedTemperature = Number(
      (currentSettings as { temperature: string | null } | null)?.temperature,
    );
    const nextTemperature = hasTemperatureInput
      ? temperature
      : Number.isFinite(storedTemperature) && storedTemperature >= 0
        ? storedTemperature
        : 0.9;

    const { error: upsertError } = await client.from("admin_settings").upsert(
      {
        id: 1,
        active_model_id: activeModelId,
        temperature: nextTemperature.toFixed(2),
        updated_at: new Date().toISOString(),
      },
      { onConflict: "id" },
    );
    if (upsertError) {
      throw new Error(`保存全局配置失败: ${upsertError.message}`);
    }

    // 更新模型计费参数（如有）
    const updates = Array.isArray(body.models) ? body.models : [];
    for (const item of updates) {
      const modelId = typeof item.modelId === "string" ? item.modelId.trim() : "";
      if (!modelId) continue;

      const payload: Record<string, unknown> = {
        updated_at: new Date().toISOString(),
      };

      // 单价可单独缺省（例如只调整流量占比），缺省时保持原值
      const hasPriceInput =
        item.inputPricePerMillion !== undefined || item.outputPricePerMillion !== undefined;
      if (hasPriceInput) {
        const inputPrice = Number(item.inputPricePerMillion);
        const outputPrice = Number(item.outputPricePerMillion);
        if (
          !Number.isFinite(inputPrice) ||
          inputPrice < 0 ||
          !Number.isFinite(outputPrice) ||
          outputPrice < 0
        ) {
          return Response.json(
            { error: `模型 ${modelId} 的单价需为不小于 0 的数字` },
            { status: 400 },
          );
        }
        payload.input_price_per_million = inputPrice.toFixed(4);
        payload.output_price_per_million = outputPrice.toFixed(4);
      }
      if (typeof item.isEnabled === "boolean") {
        payload.is_enabled = item.isEnabled;
      }
      if (item.trafficPercent !== undefined) {
        const traffic = Number(item.trafficPercent);
        if (!Number.isFinite(traffic) || traffic < 0 || traffic > 100) {
          return Response.json(
            { error: `模型 ${modelId} 的流量占比需在 0 ~ 100 之间` },
            { status: 400 },
          );
        }
        payload.traffic_percent = traffic.toFixed(2);
      }
      if (typeof item.displayName === "string" && item.displayName.trim()) {
        payload.display_name = item.displayName.trim().slice(0, 100);
      }

      const { error: updateError } = await client
        .from("ai_models")
        .update(payload)
        .eq("model_id", modelId);
      if (updateError) {
        throw new Error(`更新模型 ${modelId} 失败: ${updateError.message}`);
      }
    }

    return Response.json({ success: true, ...(await loadPayload()) });
  } catch (error) {
    console.error("[admin] save settings failed:", error);
    return Response.json({ error: "保存失败，请稍后重试" }, { status: 500 });
  }
}
