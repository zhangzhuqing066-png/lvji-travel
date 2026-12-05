import type { AdminLogEntry } from "@/lib/types";

export const LOG_COLUMNS =
  "id, destination, days, budget_level, companions, preferences, model_id, prompt_tokens, completion_tokens, total_tokens, is_estimated, cost_yuan, duration_ms, success, error_message, created_at";

export interface RawLogRow {
  id: number;
  destination: string;
  days: number;
  budget_level: string;
  companions: string[] | null;
  preferences: string[] | null;
  model_id: string;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  is_estimated: boolean;
  cost_yuan: string | number;
  duration_ms: number;
  success: boolean;
  error_message: string | null;
  created_at: string;
}

export function toLogEntry(row: RawLogRow): AdminLogEntry {
  return {
    id: row.id,
    destination: row.destination,
    days: row.days,
    budgetLevel: row.budget_level,
    companions: row.companions ?? [],
    preferences: row.preferences ?? [],
    modelId: row.model_id,
    promptTokens: row.prompt_tokens,
    completionTokens: row.completion_tokens,
    totalTokens: row.total_tokens,
    isEstimated: row.is_estimated,
    costYuan: Math.round((Number(row.cost_yuan) || 0) * 1_000_000) / 1_000_000,
    durationMs: row.duration_ms,
    success: row.success,
    errorMessage: row.error_message,
    createdAt: row.created_at,
  };
}
