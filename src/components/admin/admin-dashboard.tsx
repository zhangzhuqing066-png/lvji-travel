"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Activity, Coins, MapPin, RefreshCw, Timer, TrendingUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SectionCard } from "@/components/admin/section-card";
import { PlatformConversionPanel } from "@/components/admin/platform-conversion-panel";
import type { AdminLogEntry, AdminOverview } from "@/lib/types";

const BUDGET_LABEL: Record<string, string> = {
  economy: "经济型",
  comfort: "舒适型",
  luxury: "豪华型",
};

const BUDGET_COLORS = ["#E8833A", "#33514A", "#B79A6C"];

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

function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleString("zh-CN", {
    timeZone: "Asia/Shanghai",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

interface LogsResponse {
  logs: AdminLogEntry[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export function AdminDashboard() {
  const router = useRouter();
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const [logs, setLogs] = useState<AdminLogEntry[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalLogs, setTotalLogs] = useState(0);
  const [logsLoading, setLogsLoading] = useState(false);


  const handleUnauthorized = useCallback(() => {
    router.replace("/admin/login");
  }, [router]);

  const loadOverview = useCallback(
    async (silent = false) => {
      if (silent) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError("");
      try {
        const response = await fetch("/api/admin/overview", {
          cache: "no-store",
        });
        if (response.status === 401) {
          handleUnauthorized();
          return;
        }
        if (!response.ok) throw new Error("load failed");
        const data = (await response.json()) as AdminOverview;
        setOverview(data);
      } catch {
        setError("数据加载失败，请稍后重试");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [handleUnauthorized],
  );

  const loadLogs = useCallback(
    async (targetPage: number) => {
      setLogsLoading(true);
      try {
        const response = await fetch(
          `/api/admin/logs?page=${targetPage}&pageSize=20`,
          { cache: "no-store" },
        );
        if (response.status === 401) {
          handleUnauthorized();
          return;
        }
        if (!response.ok) throw new Error("load failed");
        const data = (await response.json()) as LogsResponse;
        setLogs(data.logs);
        setPage(data.page);
        setTotalPages(data.totalPages);
        setTotalLogs(data.total);
      } catch {
        setLogs([]);
      } finally {
        setLogsLoading(false);
      }
    },
    [handleUnauthorized],
  );

  useEffect(() => {
    void loadOverview();
    void loadLogs(1);
  }, [loadOverview, loadLogs]);


  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#FAF6EF] text-sm text-[#8A8378]">
        正在加载运营数据…
      </div>
    );
  }

  if (!overview) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-[#FAF6EF]">
        <p className="text-sm text-[#C2553F]">{error || "数据加载失败"}</p>
        <Button
          onClick={() => void loadOverview()}
          className="bg-[#33514A] text-white hover:bg-[#2A423C]"
        >
          重新加载
        </Button>
      </div>
    );
  }

  const { summary, dailyTrend, topDestinations, budgetDistribution } = overview;
  const maxTrend = Math.max(...dailyTrend.map((point) => point.queries), 1);
  const maxDestination = Math.max(...topDestinations.map((item) => item.count), 1);
  const budgetTotal =
    budgetDistribution.reduce((sum, item) => sum + item.count, 0) || 1;
  const preferenceMax = Math.max(
    ...overview.preferenceDistribution.map((item) => item.count),
    1,
  );
  const companionMax = Math.max(
    ...overview.companionDistribution.map((item) => item.count),
    1,
  );

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] tracking-[0.2em] text-[#8A8378]">USER INSIGHTS</p>
          <h1 className="mt-1 font-serif text-2xl font-bold text-[#2C2A26]">用户数据分析</h1>
          <p className="mt-1.5 text-sm text-[#8A8378]">
            目的地热度、预算档位、偏好与同行人分布，以及每一次查询的明细记录。
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => void loadOverview(true)}
          disabled={refreshing}
        >
          <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
          刷新
        </Button>
      </header>
        {error ? (
          <p className="rounded-lg bg-[#FBEDE8] px-4 py-2 text-sm text-[#C2553F]">
            {error}
          </p>
        ) : null}

        {/* KPI 概览 */}
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-2xl border border-[#E8E1D5] bg-white p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs tracking-[0.18em] text-[#8A8378]">
                查询总量
              </span>
              <Activity className="h-4 w-4 text-[#E8833A]" />
            </div>
            <p className="mt-2 font-serif text-3xl font-bold text-[#2C2A26]">
              {formatInt(summary.totalQueries)}
            </p>
            <p className="mt-1 text-xs text-[#8A8378]">
              今日 {formatInt(summary.todayQueries)} 次 · 日均{" "}
              {summary.avgQueriesPerDay} 次
            </p>
          </div>

          <div className="rounded-2xl border border-[#E8E1D5] bg-white p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs tracking-[0.18em] text-[#8A8378]">
                Token 用量
              </span>
              <TrendingUp className="h-4 w-4 text-[#33514A]" />
            </div>
            <p className="mt-2 font-serif text-3xl font-bold text-[#2C2A26]">
              {formatTokens(summary.totalTokens)}
            </p>
            <p className="mt-1 text-xs text-[#8A8378]">
              今日 {formatTokens(summary.todayTokens)} tokens
            </p>
          </div>

          <div className="rounded-2xl border border-[#E8E1D5] bg-white p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs tracking-[0.18em] text-[#8A8378]">
                成本支出
              </span>
              <Coins className="h-4 w-4 text-[#E8833A]" />
            </div>
            <p className="mt-2 font-serif text-3xl font-bold text-[#E8833A]">
              {formatCost(summary.totalCostYuan)}
            </p>
            <p className="mt-1 text-xs text-[#8A8378]">
              今日 {formatCost(summary.todayCostYuan)} · 按后台单价核算
            </p>
          </div>

          <div className="rounded-2xl border border-[#E8E1D5] bg-white p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs tracking-[0.18em] text-[#8A8378]">
                平均耗时 / 成功率
              </span>
              <Timer className="h-4 w-4 text-[#33514A]" />
            </div>
            <p className="mt-2 font-serif text-3xl font-bold text-[#2C2A26]">
              {(summary.avgDurationMs / 1000).toFixed(1)}s
            </p>
            <p className="mt-1 text-xs text-[#8A8378]">
              成功率 {(summary.successRate * 100).toFixed(1)}% · 统计窗口{" "}
              {summary.windowDays} 天
            </p>
          </div>
        </div>

        <PlatformConversionPanel onUnauthorized={handleUnauthorized} />

        {/* 趋势 + 目的地排行 */}
        <div className="grid gap-5 lg:grid-cols-5">
          <div className="lg:col-span-3">
            <SectionCard
              title="近 7 日查询频率"
              subtitle="每日查询量（次数），用于监测使用频率波动"
              icon={<Activity className="h-4 w-4 text-[#E8833A]" />}
            >
              <div className="flex h-40 items-end gap-2">
                {dailyTrend.map((point) => (
                  <div
                    key={point.date}
                    className="flex flex-1 flex-col items-center gap-1.5"
                  >
                    <span className="text-[10px] tabular-nums text-[#8A8378]">
                      {point.queries}
                    </span>
                    <div className="flex h-28 w-full items-end">
                      <div
                        className="w-full rounded-t-md bg-[#E8833A] transition-all"
                        style={{
                          height: `${Math.max((point.queries / maxTrend) * 100, 4)}%`,
                        }}
                        title={`${point.label}：${point.queries} 次 / ${formatTokens(point.tokens)} tokens / ${formatCost(point.costYuan)}`}
                      />
                    </div>
                    <span className="text-[10px] text-[#8A8378]">
                      {point.label}
                    </span>
                  </div>
                ))}
              </div>
            </SectionCard>
          </div>

          <div className="lg:col-span-2">
            <SectionCard
              title="热门目的地 Top 8"
              subtitle="被查询最多的旅行目的地"
              icon={<MapPin className="h-4 w-4 text-[#33514A]" />}
            >
              {topDestinations.length === 0 ? (
                <p className="py-8 text-center text-sm text-[#8A8378]">
                  暂无查询数据
                </p>
              ) : (
                <div className="space-y-3">
                  {topDestinations.map((item) => (
                    <div key={item.name} className="flex items-center gap-3">
                      <span className="w-20 shrink-0 truncate text-sm text-[#2C2A26]">
                        {item.name}
                      </span>
                      <div className="h-2 flex-1 overflow-hidden rounded-full bg-[#F1EBDF]">
                        <div
                          className="h-full rounded-full bg-[#33514A]"
                          style={{
                            width: `${(item.count / maxDestination) * 100}%`,
                          }}
                        />
                      </div>
                      <span className="w-8 shrink-0 text-right text-xs tabular-nums text-[#8A8378]">
                        {item.count}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </SectionCard>
          </div>
        </div>

        {/* 分布 */}
        <div className="grid gap-5 lg:grid-cols-3">
          <SectionCard
            title="预算档位分布"
            subtitle="用户选择的预算类型占比"
          >
            <div className="flex h-3 overflow-hidden rounded-full bg-[#F1EBDF]">
              {budgetDistribution.map((item, index) =>
                item.count > 0 ? (
                  <div
                    key={item.level}
                    style={{
                      width: `${(item.count / budgetTotal) * 100}%`,
                      backgroundColor: BUDGET_COLORS[index % BUDGET_COLORS.length],
                    }}
                    title={`${item.label}：${item.count} 次`}
                  />
                ) : null,
              )}
            </div>
            <div className="mt-4 space-y-2">
              {budgetDistribution.map((item, index) => (
                <div
                  key={item.level}
                  className="flex items-center justify-between text-sm"
                >
                  <span className="flex items-center gap-2 text-[#2C2A26]">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{
                        backgroundColor: BUDGET_COLORS[index % BUDGET_COLORS.length],
                      }}
                    />
                    {item.label}
                  </span>
                  <span className="tabular-nums text-[#8A8378]">
                    {item.count} 次 ·{" "}
                    {((item.count / budgetTotal) * 100).toFixed(0)}%
                  </span>
                </div>
              ))}
            </div>
          </SectionCard>

          <SectionCard
            title="偏好类型分布"
            subtitle="用户勾选的旅行偏好占全部勾选次数的百分比（可多选）"
          >
            {overview.preferenceDistribution.length === 0 ? (
              <p className="py-6 text-center text-sm text-[#8A8378]">
                暂无数据
              </p>
            ) : (
              <div className="space-y-2.5">
                {overview.preferenceDistribution.map((item) => (
                  <div
                    key={item.name}
                    className="flex items-center gap-3 text-sm"
                  >
                    <span className="w-24 shrink-0 truncate text-[#2C2A26]">
                      {item.name}
                    </span>
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-[#F1EBDF]">
                      <div
                        className="h-full rounded-full bg-[#E8833A]"
                        style={{
                          width: `${(item.count / preferenceMax) * 100}%`,
                        }}
                      />
                    </div>
                    <span className="w-14 shrink-0 text-right text-xs font-medium tabular-nums text-[#2C2A26]">
                      {item.percent.toFixed(1)}%
                    </span>
                    <span className="w-12 shrink-0 text-right text-[11px] tabular-nums text-[#8A8378]">
                      {item.count} 次
                    </span>
                  </div>
                ))}
              </div>
            )}
          </SectionCard>

          <SectionCard
            title="同行人分布"
            subtitle="出行组合占全部勾选次数的百分比（可多选）"
          >
            {overview.companionDistribution.length === 0 ? (
              <p className="py-6 text-center text-sm text-[#8A8378]">
                暂无数据
              </p>
            ) : (
              <div className="space-y-2.5">
                {overview.companionDistribution.map((item) => (
                  <div
                    key={item.name}
                    className="flex items-center gap-3 text-sm"
                  >
                    <span className="w-24 shrink-0 truncate text-[#2C2A26]">
                      {item.name}
                    </span>
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-[#F1EBDF]">
                      <div
                        className="h-full rounded-full bg-[#33514A]"
                        style={{
                          width: `${(item.count / companionMax) * 100}%`,
                        }}
                      />
                    </div>
                    <span className="w-14 shrink-0 text-right text-xs font-medium tabular-nums text-[#2C2A26]">
                      {item.percent.toFixed(1)}%
                    </span>
                    <span className="w-12 shrink-0 text-right text-[11px] tabular-nums text-[#8A8378]">
                      {item.count} 次
                    </span>
                  </div>
                ))}
              </div>
            )}
          </SectionCard>
        </div>

        {/* 查询明细 */}
        <SectionCard
          title="查询明细"
          subtitle={`共 ${formatInt(totalLogs)} 条记录，按时间倒序`}
          action={
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => void loadLogs(page - 1)}
                disabled={page <= 1 || logsLoading}
              >
                上一页
              </Button>
              <span className="text-xs tabular-nums text-[#8A8378]">
                {page} / {totalPages}
              </span>
              <Button
                variant="outline"
                size="sm"
                onClick={() => void loadLogs(page + 1)}
                disabled={page >= totalPages || logsLoading}
              >
                下一页
              </Button>
            </div>
          }
        >
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-sm">
              <thead className="bg-[#FAF6EF] text-left text-xs text-[#8A8378]">
                <tr>
                  <th className="px-3 py-2 font-normal">时间</th>
                  <th className="px-3 py-2 font-normal">目的地</th>
                  <th className="px-3 py-2 font-normal">档位 / 天数</th>
                  <th className="px-3 py-2 font-normal">偏好</th>
                  <th className="px-3 py-2 font-normal">Token（入/出）</th>
                  <th className="px-3 py-2 font-normal">成本</th>
                  <th className="px-3 py-2 font-normal">耗时</th>
                  <th className="px-3 py-2 font-normal">状态</th>
                </tr>
              </thead>
              <tbody>
                {logs.length === 0 ? (
                  <tr>
                    <td
                      colSpan={8}
                      className="px-3 py-10 text-center text-sm text-[#8A8378]"
                    >
                      {logsLoading ? "加载中…" : "暂无查询记录"}
                    </td>
                  </tr>
                ) : (
                  logs.map((log) => (
                    <tr
                      key={log.id}
                      className="border-t border-[#E8E1D5] text-[#2C2A26]"
                    >
                      <td className="whitespace-nowrap px-3 py-2 text-xs text-[#8A8378]">
                        {formatDateTime(log.createdAt)}
                      </td>
                      <td className="px-3 py-2">{log.destination}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-xs">
                        {BUDGET_LABEL[log.budgetLevel] ?? log.budgetLevel} ·{" "}
                        {log.days} 天
                      </td>
                      <td className="max-w-[180px] px-3 py-2 text-xs text-[#8A8378]">
                        {log.preferences.length
                          ? log.preferences.join("、")
                          : "—"}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-xs tabular-nums">
                        {formatInt(log.promptTokens)} /{" "}
                        {formatInt(log.completionTokens)}
                        {log.isEstimated ? (
                          <span className="ml-1 text-[10px] text-[#B79A6C]">
                            估算
                          </span>
                        ) : null}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-xs tabular-nums text-[#E8833A]">
                        {formatCost(log.costYuan)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-xs tabular-nums text-[#8A8378]">
                        {(log.durationMs / 1000).toFixed(1)}s
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-xs">
                        {log.success ? (
                          <span className="inline-flex items-center gap-1.5 text-[#33514A]">
                            <span className="h-1.5 w-1.5 rounded-full bg-[#33514A]" />
                            成功
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-[#C2553F]">
                            <span className="h-1.5 w-1.5 rounded-full bg-[#C2553F]" />
                            失败
                          </span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </SectionCard>

        <footer className="pb-4 text-center text-[11px] text-[#8A8378]">
          旅迹运营台 · 仅限内部使用 · 数据统计窗口 {summary.windowDays} 天
        </footer>
    </div>
  );
}
