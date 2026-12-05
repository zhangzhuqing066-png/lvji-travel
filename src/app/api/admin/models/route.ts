import { NextRequest } from "next/server";
import { isAdminRequest } from "@/lib/admin-auth";
import { getDatabaseClient } from "@/storage/database/client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 接口模型名允许字母、数字、点、下划线、冒号、连字符、斜杠 */
const API_MODEL_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,127}$/;

interface CreateModelBody {
  displayName?: string;
  baseUrl?: string;
  apiKey?: string;
  apiModel?: string;
  inputPricePerMillion?: number;
  outputPricePerMillion?: number;
}

interface UpdateModelBody extends CreateModelBody {
  modelId?: string;
}

interface ModelRow {
  model_id: string;
  sort_order: number | null;
}

interface CustomModelRow {
  model_id: string;
  is_custom: boolean | null;
  provider: string | null;
}

function normalizeBaseUrl(value: string | undefined): string {
  return typeof value === "string" ? value.trim() : "";
}

function isValidBaseUrl(url: string): boolean {
  if (!url) return false;
  if (!/^https?:\/\//i.test(url)) return false;
  try {
    const parsed = new URL(url);
    return Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

/** 自定义模型的内部标识：custom:<接口模型名>，便于日志与统计区分 */
function buildCustomModelId(apiModel: string): string {
  return `custom:${apiModel}`.slice(0, 128);
}

/** 新增自定义模型（需填写接口地址 + API Key + 接口模型名） */
export async function POST(request: NextRequest) {
  if (!isAdminRequest(request)) {
    return Response.json({ error: "未登录或登录已过期" }, { status: 401 });
  }

  let body: CreateModelBody;
  try {
    body = (await request.json()) as CreateModelBody;
  } catch {
    return Response.json({ error: "请求格式错误" }, { status: 400 });
  }

  const displayName =
    typeof body.displayName === "string" ? body.displayName.trim() : "";
  const baseUrl = normalizeBaseUrl(body.baseUrl);
  const apiKey = typeof body.apiKey === "string" ? body.apiKey.trim() : "";
  const apiModel =
    typeof body.apiModel === "string" ? body.apiModel.trim() : "";
  const inputPrice = Number(body.inputPricePerMillion);
  const outputPrice = Number(body.outputPricePerMillion);

  if (!displayName) {
    return Response.json({ error: "请填写模型显示名称" }, { status: 400 });
  }
  if (!isValidBaseUrl(baseUrl)) {
    return Response.json(
      { error: "请填写正确的接口地址（以 http:// 或 https:// 开头）" },
      { status: 400 },
    );
  }
  if (!apiKey) {
    return Response.json({ error: "请填写该模型的 API Key" }, { status: 400 });
  }
  if (!apiModel || !API_MODEL_PATTERN.test(apiModel)) {
    return Response.json(
      { error: "请填写接口模型名（如 deepseek-chat），仅支持字母、数字、点、下划线、冒号、斜杠、连字符" },
      { status: 400 },
    );
  }
  if (
    !Number.isFinite(inputPrice) ||
    inputPrice < 0 ||
    !Number.isFinite(outputPrice) ||
    outputPrice < 0
  ) {
    return Response.json(
      { error: "输入 / 输出单价需为不小于 0 的数字（元 / 百万 tokens）" },
      { status: 400 },
    );
  }

  const modelId = buildCustomModelId(apiModel);

  try {
    const client = getDatabaseClient();

    const { data: existing, error: existError } = await client
      .from("ai_models")
      .select("model_id")
      .eq("model_id", modelId)
      .maybeSingle();
    if (existError) throw new Error(`校验模型失败: ${existError.message}`);
    if (existing) {
      return Response.json(
        { error: `接口模型「${apiModel}」已接入，请使用不同的接口模型名或先删除原模型` },
        { status: 400 },
      );
    }

    const { data: maxRow } = await client
      .from("ai_models")
      .select("model_id, sort_order")
      .order("sort_order", { ascending: false })
      .limit(1)
      .maybeSingle();
    const nextSort = ((maxRow as ModelRow | null)?.sort_order ?? 0) + 1;

    const { error: insertError } = await client.from("ai_models").insert({
      model_id: modelId,
      display_name: displayName.slice(0, 100),
      input_price_per_million: inputPrice.toFixed(4),
      output_price_per_million: outputPrice.toFixed(4),
      is_enabled: true,
      is_custom: true,
      provider: "custom",
      base_url: baseUrl,
      api_key: apiKey,
      api_model: apiModel,
      sort_order: nextSort,
    });
    if (insertError) throw new Error(`新增模型失败: ${insertError.message}`);

    return Response.json({
      success: true,
      model: {
        modelId,
        displayName: displayName.slice(0, 100),
        inputPricePerMillion: inputPrice,
        outputPricePerMillion: outputPrice,
        isEnabled: true,
        isCustom: true,
        provider: "custom",
        baseUrl,
        apiModel,
        hasApiKey: true,
        trafficPercent: 0,
        sortOrder: nextSort,
      },
    });
  } catch (error) {
    console.error("[admin] create model failed:", error);
    return Response.json({ error: "新增模型失败，请稍后重试" }, { status: 500 });
  }
}

/** 更新自定义模型的接入信息（apiKey 留空表示不修改） */
export async function PUT(request: NextRequest) {
  if (!isAdminRequest(request)) {
    return Response.json({ error: "未登录或登录已过期" }, { status: 401 });
  }

  let body: UpdateModelBody;
  try {
    body = (await request.json()) as UpdateModelBody;
  } catch {
    return Response.json({ error: "请求格式错误" }, { status: 400 });
  }

  const modelId = typeof body.modelId === "string" ? body.modelId.trim() : "";
  if (!modelId) {
    return Response.json({ error: "缺少 modelId" }, { status: 400 });
  }

  const baseUrl = normalizeBaseUrl(body.baseUrl);
  const apiKey = typeof body.apiKey === "string" ? body.apiKey.trim() : "";
  const apiModel =
    typeof body.apiModel === "string" ? body.apiModel.trim() : "";
  const displayName =
    typeof body.displayName === "string" ? body.displayName.trim() : "";
  const inputPrice = Number(body.inputPricePerMillion);
  const outputPrice = Number(body.outputPricePerMillion);

  if (baseUrl && !isValidBaseUrl(baseUrl)) {
    return Response.json(
      { error: "接口地址需以 http:// 或 https:// 开头" },
      { status: 400 },
    );
  }
  if (apiModel && !API_MODEL_PATTERN.test(apiModel)) {
    return Response.json({ error: "接口模型名格式不正确" }, { status: 400 });
  }
  if (
    (body.inputPricePerMillion !== undefined &&
      (!Number.isFinite(inputPrice) || inputPrice < 0)) ||
    (body.outputPricePerMillion !== undefined &&
      (!Number.isFinite(outputPrice) || outputPrice < 0))
  ) {
    return Response.json({ error: "单价需为不小于 0 的数字" }, { status: 400 });
  }

  try {
    const client = getDatabaseClient();

    const { data: row, error: rowError } = await client
      .from("ai_models")
      .select("model_id, is_custom, provider")
      .eq("model_id", modelId)
      .maybeSingle();
    if (rowError) throw new Error(`查询模型失败: ${rowError.message}`);
    if (!row) return Response.json({ error: "模型不存在" }, { status: 404 });

    const target = row as CustomModelRow;
    if (!target.is_custom || target.provider !== "custom") {
      return Response.json(
        { error: "仅自定义模型支持编辑接入信息" },
        { status: 400 },
      );
    }

    const patch: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    if (displayName) patch.display_name = displayName.slice(0, 100);
    if (baseUrl) patch.base_url = baseUrl;
    if (apiKey) patch.api_key = apiKey;
    if (apiModel) patch.api_model = apiModel;
    if (body.inputPricePerMillion !== undefined) {
      patch.input_price_per_million = inputPrice.toFixed(4);
    }
    if (body.outputPricePerMillion !== undefined) {
      patch.output_price_per_million = outputPrice.toFixed(4);
    }

    const { error: updateError } = await client
      .from("ai_models")
      .update(patch)
      .eq("model_id", modelId);
    if (updateError) throw new Error(`更新模型失败: ${updateError.message}`);

    return Response.json({ success: true });
  } catch (error) {
    console.error("[admin] update model failed:", error);
    return Response.json({ error: "更新模型失败，请稍后重试" }, { status: 500 });
  }
}

/** 删除自定义模型（内置模型仅可停用） */
export async function DELETE(request: NextRequest) {
  if (!isAdminRequest(request)) {
    return Response.json({ error: "未登录或登录已过期" }, { status: 401 });
  }

  const modelId = new URL(request.url).searchParams.get("modelId")?.trim() ?? "";
  if (!modelId) {
    return Response.json({ error: "缺少 modelId 参数" }, { status: 400 });
  }

  try {
    const client = getDatabaseClient();

    const { data: row, error: rowError } = await client
      .from("ai_models")
      .select("model_id, is_custom")
      .eq("model_id", modelId)
      .maybeSingle();
    if (rowError) {
      throw new Error(`查询模型失败: ${rowError.message}`);
    }
    if (!row) {
      return Response.json({ error: "模型不存在" }, { status: 404 });
    }
    if (!(row as { is_custom: boolean | null }).is_custom) {
      return Response.json(
        { error: "内置模型不支持删除，可将其停用" },
        { status: 400 },
      );
    }

    const { data: settings } = await client
      .from("admin_settings")
      .select("active_model_id")
      .eq("id", 1)
      .maybeSingle();
    if (
      (settings as { active_model_id: string | null } | null)
        ?.active_model_id === modelId
    ) {
      return Response.json(
        { error: "该模型正在生效中，请先切换到其他模型再删除" },
        { status: 400 },
      );
    }

    const { error: deleteError } = await client
      .from("ai_models")
      .delete()
      .eq("model_id", modelId)
      .eq("is_custom", true);
    if (deleteError) {
      throw new Error(`删除模型失败: ${deleteError.message}`);
    }

    return Response.json({ success: true });
  } catch (error) {
    console.error("[admin] delete model failed:", error);
    return Response.json({ error: "删除失败，请稍后重试" }, { status: 500 });
  }
}
