import { NextRequest } from "next/server";
import { HeaderUtils } from "coze-coding-dev-sdk";
import { isAdminRequest } from "@/lib/admin-auth";
import {
  getDefaultPlanModel,
  loadModelConfigById,
  type ActivePlanModel,
} from "@/lib/plan-telemetry";
import { streamPlanChat } from "@/lib/llm-call";
import { getOllamaConfig } from "@/lib/ollama-config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TEST_TIMEOUT_MS = 20_000;

interface TestBody {
  modelId?: string;
  temperature?: number;
}

/** 从任意异常中提取可读的错误信息 */
function extractErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  if (error && typeof error === "object") {
    const maybe = error as {
      message?: unknown;
      error?: unknown;
      detail?: unknown;
    };
    if (typeof maybe.message === "string") return maybe.message;
    if (typeof maybe.error === "string") return maybe.error;
    if (typeof maybe.detail === "string") return maybe.detail;
    try {
      return JSON.stringify(error).slice(0, 300);
    } catch {
      return "未知错误";
    }
  }
  return "未知错误";
}

/**
 * 测试模型连通性：
 * - 平台托管模型 → 走 SDK 最小探测
 * - 自定义模型 → 直连其接口地址 + API Key 做一次真实生成
 */
export async function POST(request: NextRequest) {
  if (!isAdminRequest(request)) {
    return Response.json({ error: "未登录或登录已过期" }, { status: 401 });
  }

  let body: TestBody;
  try {
    body = (await request.json()) as TestBody;
  } catch {
    return Response.json({ error: "请求格式错误" }, { status: 400 });
  }

  const modelId = typeof body.modelId === "string" ? body.modelId.trim() : "";
  if (!modelId) {
    return Response.json({ error: "缺少 modelId" }, { status: 400 });
  }

  const rawTemperature = Number(body.temperature);
  const temperature =
    Number.isFinite(rawTemperature) &&
    rawTemperature >= 0 &&
    rawTemperature <= 2
      ? rawTemperature
      : 0.6;

  const stored = await loadModelConfigById(modelId);
  const model: ActivePlanModel = stored
    ? { ...stored, temperature }
    : { ...getDefaultPlanModel(), modelId, temperature };

  const ollama = getOllamaConfig();
  const timeoutMs = ollama && model.baseUrl === ollama.baseUrl ? 90_000 : TEST_TIMEOUT_MS;
  const startedAt = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () =>
          reject(new Error(`测试超时（${timeoutMs / 1000} 秒内无响应）`)),
        timeoutMs,
      );
    });

    const run = streamPlanChat({
      model,
      systemPrompt: "你是模型连通性测试助手，只按用户要求回复。",
      userPrompt: "这是一次连通性测试，请只回复两个字：正常",
      forwardHeaders: HeaderUtils.extractForwardHeaders(request.headers),
      onDelta: () => {
        /* 结果统一从返回值读取 */
      },
    });

    const result = await Promise.race([run, timeout]);

    return Response.json({
      ok: true,
      provider: model.provider,
      reply: result.outputText.trim().slice(0, 60),
      latencyMs: Date.now() - startedAt,
      promptTokens: result.promptTokens,
      completionTokens: result.completionTokens,
    });
  } catch (error) {
    const message = extractErrorMessage(error);
    console.error("[admin] test model failed:", modelId, message);
    return Response.json({
      ok: false,
      provider: model.provider,
      error: message.slice(0, 300),
      latencyMs: Date.now() - startedAt,
    });
  } finally {
    clearTimeout(timer);
  }
}
