import { Config, LLMClient } from "coze-coding-dev-sdk";
import type { ActivePlanModel } from "@/lib/plan-telemetry";

/**
 * 统一的大模型流式调用层：
 * - provider = "platform"：走平台托管模型（coze-coding-dev-sdk）
 * - provider = "custom"：直连管理员配置的 OpenAI 兼容接口（/chat/completions 流式）
 *
 * 两种协议统一输出：增量文本回调 + token 用量（优先服务商真实 usage，缺失时估算）。
 */

export interface StreamChatParams {
  model: ActivePlanModel;
  systemPrompt: string;
  userPrompt: string;
  /** 透传上游请求头（平台托管模型用于链路鉴权，可选） */
  forwardHeaders?: Record<string, string>;
  onDelta: (text: string) => void;
}

export interface StreamChatResult {
  outputText: string;
  promptTokens: number;
  completionTokens: number;
  /** true 表示 token 用量来自服务商真实返回值，false 表示按字符估算 */
  usageFromProvider: boolean;
}

/** 粗略估算 token 数：中文约 1.6 字符 / token，英文约 4 字符 / token，取折中系数 */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.max(1, Math.ceil(text.length / 1.6));
}

/** 规整自定义模型的接口地址，兼容填写完整 /chat/completions 的情况 */
export function buildChatCompletionsUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, "");
  if (/\/chat\/completions$/i.test(trimmed)) return trimmed;
  return `${trimmed}/chat/completions`;
}

function extractChunkText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    let text = "";
    for (const part of content) {
      const piece = (part as { text?: unknown })?.text;
      if (typeof piece === "string") text += piece;
    }
    return text;
  }
  return "";
}

/** 平台托管模型：coze-coding-dev-sdk 流式生成 */
async function streamPlatformModel(
  params: StreamChatParams,
): Promise<StreamChatResult> {
  const { model, systemPrompt, userPrompt, forwardHeaders, onDelta } = params;
  const client = new LLMClient(new Config(), forwardHeaders);

  const generator = client.stream(
    [
      { role: "system" as const, content: systemPrompt },
      { role: "user" as const, content: userPrompt },
    ],
    {
      model: model.modelId,
      temperature: model.temperature,
      thinking: "disabled",
    },
  );

  let outputText = "";
  let promptTokens = 0;
  let completionTokens = 0;
  let usageFromProvider = false;

  for await (const chunk of generator) {
    const usage = (
      chunk as {
        usage_metadata?: {
          input_tokens?: number;
          output_tokens?: number;
        };
      }
    ).usage_metadata;
    if (usage && typeof usage.input_tokens === "number") {
      promptTokens = usage.input_tokens;
      completionTokens = usage.output_tokens ?? 0;
      usageFromProvider = true;
    }

    const text = extractChunkText(chunk.content as unknown);
    if (text) {
      outputText += text;
      onDelta(text);
    }
  }

  if (!usageFromProvider) {
    promptTokens = estimateTokens(systemPrompt + userPrompt);
    completionTokens = estimateTokens(outputText);
  }
  if (!outputText) {
    throw new Error("模型未返回有效内容");
  }

  return { outputText, promptTokens, completionTokens, usageFromProvider };
}

interface OpenAIStreamChunk {
  choices?: Array<{
    delta?: { content?: string | null };
    finish_reason?: string | null;
  }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  } | null;
  error?: { message?: string } | string;
}

/** 自定义模型：直连 OpenAI 兼容接口，解析 SSE 流 */
async function streamCustomModel(
  params: StreamChatParams,
): Promise<StreamChatResult> {
  const { model, systemPrompt, userPrompt, onDelta } = params;

  const baseUrl = (model.baseUrl ?? "").trim();
  const apiKey = (model.apiKey ?? "").trim();
  const apiModel = (model.apiModel ?? "").trim() || model.modelId;

  if (!baseUrl) throw new Error("自定义模型缺少接口地址");
  if (!apiKey) throw new Error("自定义模型缺少 API Key");

  const endpoint = buildChatCompletionsUrl(baseUrl);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 180_000);

  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: apiModel,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        temperature: model.temperature,
        stream: true,
        stream_options: { include_usage: true },
      }),
      signal: controller.signal,
    });
  } catch (error) {
    clearTimeout(timer);
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`连接自定义模型接口失败：${message}`);
  }

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    clearTimeout(timer);
    throw new Error(
      `自定义模型接口返回 ${response.status}：${detail.slice(0, 300) || "无响应内容"}`,
    );
  }
  if (!response.body) {
    clearTimeout(timer);
    throw new Error("自定义模型接口未返回流式响应体");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let outputText = "";
  let promptTokens = 0;
  let completionTokens = 0;
  let usageFromProvider = false;

  const handleLine = (rawLine: string): void => {
    const line = rawLine.trim();
    if (!line.startsWith("data:")) return;
    const payload = line.slice(5).trim();
    if (!payload || payload === "[DONE]") return;

    let chunk: OpenAIStreamChunk;
    try {
      chunk = JSON.parse(payload) as OpenAIStreamChunk;
    } catch {
      return; // 忽略心跳或非 JSON 帧
    }

    if (chunk.error) {
      const message =
        typeof chunk.error === "string"
          ? chunk.error
          : chunk.error.message ?? "自定义模型接口返回错误";
      throw new Error(message);
    }

    const delta = chunk.choices?.[0]?.delta?.content;
    if (typeof delta === "string" && delta) {
      outputText += delta;
      onDelta(delta);
    }

    if (chunk.usage && typeof chunk.usage.prompt_tokens === "number") {
      promptTokens = chunk.usage.prompt_tokens;
      completionTokens = chunk.usage.completion_tokens ?? 0;
      usageFromProvider = true;
    }
  };

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let newlineIndex = buffer.indexOf("\n");
      while (newlineIndex >= 0) {
        const line = buffer.slice(0, newlineIndex);
        buffer = buffer.slice(newlineIndex + 1);
        handleLine(line);
        newlineIndex = buffer.indexOf("\n");
      }
    }
    if (buffer.trim()) handleLine(buffer);
  } finally {
    clearTimeout(timer);
    reader.releaseLock();
  }

  if (!usageFromProvider) {
    promptTokens = estimateTokens(systemPrompt + userPrompt);
    completionTokens = estimateTokens(outputText);
  }
  if (!outputText) {
    throw new Error("自定义模型接口未返回有效内容");
  }

  return { outputText, promptTokens, completionTokens, usageFromProvider };
}

/** 统一入口：按 provider 分发到平台托管模型或自定义接口 */
export async function streamPlanChat(
  params: StreamChatParams,
): Promise<StreamChatResult> {
  if (params.model.provider === "custom") {
    return streamCustomModel(params);
  }
  return streamPlatformModel(params);
}
