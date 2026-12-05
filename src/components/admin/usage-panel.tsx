"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Coins, MessageSquare, RefreshCw, Timer, TrendingUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SectionCard } from "@/components/admin/section-card";
import type { AdminSettingsPayload, AdminUsagePayload } from "@/lib/types";

const RANGE_OPTIONS: { value: AdminUsagePayload["range"]; label: string }[] = [
  { value: "week", label: "本周" },
  { value: "month", label: "本月" },
  { value: "quarter", label: "近 90 天" },
  { value: "all", label: "全部" },
];

function formatInt(value: number): string {
  return value.toLocaleString("zh-CN");
}

function formatTokens(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
  return formatInt(value);
}

function formatCost(value: number): string {
  if (value === 0) return "¥0";
  if (value < 0.01) return `¥${value.toFixed(6)}`;
  if (value < 1) return `¥${value.toFixed(4)}`;
  return `¥${value.toFixed(2)}`;
}

function formatDuration(ms: number): string {
  if (ms <= 0) return "-";
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

export function UsagePanel() {
  const router = useRouter();
  const [range, setRange] = useState<AdminUsagePayload["range"]>("week");
  const [modelId, setModelId] = useState("all");
  const [data, setData] = useState<AdminUsagePayload | null>(null);
  const [models, setModels] = useState<{ modelId: string; displayName: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const handleUnauthorized = useCallback(() => {
    router.replace("/admin/login");
  }, [router]);

  const loadUsage = useCallback(
    async (nextRange: AdminUsagePayload["range"], nextModelId: string) => {
      setLoading(true);
      setError("");
      try {
        const response = await fetch(
          `/api/admin/usage?range=${nextRange}&modelId=${encodeURIComponent(nextModelId)}`,
          { cache: "no-store" },
        );
        if (response.status === 401) {
          handleUnauthorized();
          return;
        }
        if (!response.ok) throw new Error("load failed");
        setData((await response.json()) as AdminUsagePayload);
      } catch {
        setError("用量数据加载失败，请稍后重试");
      } finally {
        setLoading(false);
      }
    },
    [handleUnauthorized],
  );

  useEffect(() => {
    void (async () => {
      try {
        const response = await fetch("/api/admin/settings", { cache: "no-store" });
        if (response.status === 401) {
          handleUnauthorized();
          return;
        }
        if (response.ok) {
          const payload = (await response.json()) as AdminSettingsPayload;
          setModels(
            payload.models.map((model) => ({
              modelId: model.modelId,
              displayName: model.displayName,
            })),
          );
        }
      } catch {
        // 模型清单加载失败不影响用量数据展示
      }
    })();
  }, [handleUnauthorized]);

  useEffect(() => {
    void loadUsage(range, modelId);
  }, [loadUsage, range, modelId]);

  const maxTrend = useMemo(
    () => Math.max(...(data?.dailyTrend.map((point) => point.queries) ?? [0]), 1),
    [data],
  );

  const totalQueries = data?.summary.queries ?? 0;
  const successRate =
    totalQueries > 0 ? ((data?.summary.successQueries ?? 0) / totalQueries) * 100 : 0;

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] tracking-[0.2em] text-[#8A8378]">COST &amp; TOKENS</p>
          <h1 className="mt-1 font-serif text-2xl font-bold text-[#2C2A26]">成本与 Token 用量</h1>
          <p className="mt-1.5 text-sm text-[#8A8378]">
            按模型分别统计回答数、Token 消耗与成本，支持本周 / 本月 / 近 90 天查询。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex overflow-hidden rounded-lg border border-[#E8E1D5] bg-white">
            {RANGE_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                onClick={() => setRange(option.value)}
                className={`px-3 py-1.5 text-xs transition-colors ${
                  range === option.value
                    ? "bg-[#33514A] text-white"
                    : "text-[#8A8378] hover:bg-[#F5F0E7]"
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
          <Select value={modelId} onValueChange={setModelId}>
            <SelectTrigger className="h-9 w-44">
              <SelectValue placeholder="全部模型" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">全部模型</SelectItem>
              {models.map((model) => (
                <SelectItem key={model.modelId} value={model.modelId}>
                  {model.displayName}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void loadUsage(range, modelId)}
            disabled={loading}
          >
            <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            刷新
          </Button>
        </div>
      </header>

      {error ? (
        <p className="rounded-lg bg-[#FBEDE8] px-4 py-2 text-sm text-[#C2553F]">{error}</p>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-[#E8E1D5] bg-white p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs tracking-[0.18em] text-[#8A8378]">回答的问题数</span>
            <MessageSquare className="h-4 w-4 text-[#E8833A]" />
          </div>
          <p className="mt-2 font-serif text-3xl font-bold text-[#2C2A26]">
            {formatInt(totalQueries)}
          </p>
          <p className="mt-1 text-xs text-[#8A8378]">
            {data?.rangeLabel ?? ""} · 成功 {formatInt(data?.summary.successQueries ?? 0)} 次
          </p>
        </div>

        <div className="rounded-2xl border border-[#E8E1D5] bg-white p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs tracking-[0.18em] text-[#8A8378]">Token 用量</span>
            <TrendingUp className="h-4 w-4 text-[#33514A]" />
          </div>
          <p className="mt-2 font-serif text-3xl font-bold text-[#2C2A26]">
            {formatTokens(data?.summary.totalTokens ?? 0)}
          </p>
          <p className="mt-1 text-xs text-[#8A8378]">
            入 {formatTokens(data?.summary.promptTokens ?? 0)} · 出{" "}
            {formatTokens(data?.summary.completionTokens ?? 0)}
          </p>
        </div>

        <div className="rounded-2xl border border-[#E8E1D5] bg-white p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs tracking-[0.18em] text-[#8A8378]">成本支出</span>
            <Coins className="h-4 w-4 text-[#E8833A]" />
          </div>
          <p className="mt-2 font-serif text-3xl font-bold text-[#E8833A]">
            {formatCost(data?.summary.costYuan ?? 0)}
          </p>
          <p className="mt-1 text-xs text-[#8A8378]">按后台配置的单价核算</p>
        </div>

        <div className="rounded-2xl border border-[#E8E1D5] bg-white p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs tracking-[0.18em] text-[#8A8378]">成功率 / 平均耗时</span>
            <Timer className="h-4 w-4 text-[#33514A]" />
          </div>
          <p className="mt-2 font-serif text-3xl font-bold text-[#2C2A26]">
            {successRate.toFixed(0)}%
          </p>
          <p className="mt-1 text-xs text-[#8A8378]">
            平均 {formatDuration(data?.summary.avgDurationMs ?? 0)}
          </p>
        </div>
      </div>

      <SectionCard
        title="各模型用量明细"
        subtitle="成本 = 输入 tokens ÷ 100 万 × 输入单价 + 输出 tokens ÷ 100 万 × 输出单价"
        icon={<Coins className="h-4 w-4 text-[#E8833A]" />}
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-sm">
            <thead className="bg-[#FAF6EF] text-left text-xs text-[#8A8378]">
              <tr>
                <th className="px-3 py-2 font-normal">模型</th>
                <th className="px-3 py-2 font-normal">回答数</th>
                <th className="px-3 py-2 font-normal">占比</th>
                <th className="px-3 py-2 font-normal">输入 tokens</th>
                <th className="px-3 py-2 font-normal">输出 tokens</th>
                <th className="px-3 py-2 font-normal">总 tokens</th>
                <th className="px-3 py-2 font-normal">成本</th>
                <th className="px-3 py-2 font-normal">成功率</th>
                <th className="px-3 py-2 font-normal">平均耗时</th>
              </tr>
            </thead>
            <tbody>
              {(data?.models ?? []).length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-3 py-10 text-center text-sm text-[#8A8378]">
                    {loading ? "加载中…" : "该时间范围内暂无用量记录"}
                  </td>
                </tr>
              ) : (
                (data?.models ?? []).map((item) => {
                  const share = totalQueries > 0 ? (item.queries / totalQueries) * 100 : 0;
                  return (
                    <tr key={item.modelId} className="border-t border-[#E8E1D5] text-[#2C2A26]">
                      <td className="px-3 py-2">
                        <div>{item.displayName}</div>
                        <div className="font-mono text-[10px] text-[#8A8378]">{item.modelId}</div>
                      </td>
                      <td className="px-3 py-2 tabular-nums">{formatInt(item.queries)}</td>
                      <td className="px-3 py-2">
                        <div className="flex items-center gap-2">
                          <div className="h-1.5 w-16 overflow-hidden rounded-full bg-[#F1EBDF]">
                            <div
                              className="h-full rounded-full bg-[#E8833A]"
                              style={{ width: `${share}%` }}
                            />
                          </div>
                          <span className="text-xs tabular-nums text-[#8A8378]">
                            {share.toFixed(1)}%
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-2 text-xs tabular-nums">
                        {formatInt(item.promptTokens)}
                      </td>
                      <td className="px-3 py-2 text-xs tabular-nums">
                        {formatInt(item.completionTokens)}
                      </td>
                      <td className="px-3 py-2 text-xs tabular-nums">
                        {formatInt(item.totalTokens)}
                        {item.estimatedCount > 0 ? (
                          <span className="ml-1 text-[10px] text-[#B79A6C]">
                            {item.estimatedCount} 条估算
                          </span>
                        ) : null}
                      </td>
                      <td className="px-3 py-2 text-xs tabular-nums text-[#E8833A]">
                        {formatCost(item.costYuan)}
                      </td>
                      <td className="px-3 py-2 text-xs tabular-nums text-[#33514A]">
                        {item.queries > 0 ? ((item.successQueries / item.queries) * 100).toFixed(0) : 0}%
                      </td>
                      <td className="px-3 py-2 text-xs tabular-nums text-[#8A8378]">
                        {formatDuration(item.avgDurationMs)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </SectionCard>

      <SectionCard
        title="用量趋势"
        subtitle={`${data?.rangeLabel ?? ""}每日回答数与 Token 消耗`}
        icon={<TrendingUp className="h-4 w-4 text-[#33514A]" />}
      >
        {(data?.dailyTrend ?? []).length === 0 ? (
          <p className="py-6 text-center text-sm text-[#8A8378]">暂无数据</p>
        ) : (
          <div className="flex h-40 items-end gap-1.5">
            {(data?.dailyTrend ?? []).map((point) => (
              <div key={point.date} className="group flex flex-1 flex-col items-center gap-1">
                <div className="flex w-full flex-1 items-end">
                  <div
                    className="w-full rounded-t bg-[#33514A] transition-colors group-hover:bg-[#E8833A]"
                    style={{ height: `${Math.max(2, (point.queries / maxTrend) * 100)}%` }}
                    title={`${point.label} · ${point.queries} 次 · ${formatTokens(point.tokens)} tokens · ${formatCost(point.costYuan)}`}
                  />
                </div>
                <span className="text-[10px] text-[#8A8378]">{point.label}</span>
              </div>
            ))}
          </div>
        )}
      </SectionCard>

      <footer className="pb-2 text-center text-[11px] text-[#8A8378]">
        统计口径：仅统计真实用户请求（不含测评集流量） · 成本按后台配置单价核算
      </footer>
    </div>
  );
}
