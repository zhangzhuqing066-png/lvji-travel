"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, FlaskConical, Loader2, LogOut, RefreshCw, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { EvalCaseResultInfo, EvalRunInfo, EvalRunsResponse } from "@/lib/types";

const CATEGORY_ORDER = ["核心功能", "内部后台", "数据监测"];

function formatTime(iso: string | null): string {
  if (!iso) return "进行中";
  const date = new Date(iso);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getMonth() + 1}月${date.getDate()}日 ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function formatDuration(ms: number): string {
  if (ms <= 0) return "-";
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

export function EvalPanel() {
  const [runs, setRuns] = useState<EvalRunInfo[]>([]);
  const [activeRun, setActiveRun] = useState<EvalRunInfo | null>(null);
  const [results, setResults] = useState<EvalCaseResultInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState("");
  const pollTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadRun = useCallback(async (runId?: number): Promise<EvalRunsResponse | null> => {
    try {
      const url = runId ? `/api/admin/eval/runs?runId=${runId}` : "/api/admin/eval/runs";
      const res = await fetch(url, { cache: "no-store" });
      if (res.status === 401) {
        window.location.href = "/admin/login";
        return null;
      }
      const data = (await res.json()) as EvalRunsResponse;
      setRuns(data.runs ?? []);
      if (data.run) {
        setActiveRun(data.run);
        setResults(data.results ?? []);
      }
      return data;
    } catch {
      setError("读取测评数据失败，请稍后刷新");
      return null;
    }
  }, []);

  useEffect(() => {
    void (async () => {
      const data = await loadRun();
      setLoading(false);
      const latest = data?.runs?.[0];
      if (latest) {
        await loadRun(latest.id);
      }
    })();
  }, [loadRun]);

  // 运行中的批次每 2 秒轮询一次，实时呈现进度
  useEffect(() => {
    if (!activeRun || activeRun.status !== "running") {
      if (pollTimer.current) {
        clearTimeout(pollTimer.current);
        pollTimer.current = null;
      }
      return;
    }
    pollTimer.current = setTimeout(() => {
      void loadRun(activeRun.id);
    }, 2000);
    return () => {
      if (pollTimer.current) {
        clearTimeout(pollTimer.current);
        pollTimer.current = null;
      }
    };
  }, [activeRun, loadRun]);

  const handleStart = async () => {
    setStarting(true);
    setError("");
    try {
      const res = await fetch("/api/admin/eval/run", { method: "POST" });
      const data = (await res.json()) as { runId?: number; error?: string };
      if (!res.ok) {
        setError(data.error ?? "启动测评失败");
        if (data.runId) await loadRun(data.runId);
        return;
      }
      setResults([]);
      setActiveRun(null);
      if (data.runId) await loadRun(data.runId);
    } catch {
      setError("启动测评失败，请稍后重试");
    } finally {
      setStarting(false);
    }
  };

  const handleLogout = async () => {
    await fetch("/api/admin/logout", { method: "POST" });
    window.location.href = "/admin/login";
  };

  const isRunning = activeRun?.status === "running";
  const passed = results.filter((item) => item.status === "passed").length;
  const failed = results.length - passed;
  const passRate = results.length > 0 ? Math.round((passed / results.length) * 100) : 0;

  const grouped = CATEGORY_ORDER.map((category) => ({
    category,
    items: results.filter((item) => item.category === category),
  })).filter((group) => group.items.length > 0);

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] tracking-[0.2em] text-[#8A8378]">SMOKE EVAL</p>
          <h1 className="mt-1 font-serif text-2xl font-bold text-[#2C2A26]">冒烟测评集</h1>
          <p className="mt-1.5 text-sm text-[#8A8378]">
            覆盖核心功能、内部后台与数据监测的真实接口用例，一键运行并查看逐条结果。
          </p>
        </div>
      </header>
        {error ? (
          <p className="rounded-lg bg-[#FBEDE8] px-4 py-2 text-sm text-[#C2553F]">{error}</p>
        ) : null}

        {/* 运行控制区 */}
        <section className="rounded-2xl border border-[#E8E1D5] bg-white p-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="max-w-2xl">
              <h2 className="font-serif text-xl font-bold text-[#2C2A26]">冒烟测评用例集</h2>
              <p className="mt-1.5 text-sm leading-relaxed text-[#8A8378]">
                覆盖三大核心需求（信息收集、个性化规划、气温提醒）与后台能力（鉴权、模型配置、数据监测）。
                每条用例真实请求线上产品接口，不使用模拟数据；测评产生的流量与真实用户数据隔离，不污染运营统计。
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => activeRun && void loadRun(activeRun.id)}
                disabled={loading || !activeRun}
              >
                <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                刷新
              </Button>
              <Button
                size="sm"
                onClick={() => void handleStart()}
                disabled={starting || isRunning}
                className="bg-[#E8833A] text-white hover:bg-[#D2762F]"
              >
                {starting || isRunning ? (
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                ) : (
                  <FlaskConical className="mr-1.5 h-3.5 w-3.5" />
                )}
                {isRunning ? "测评运行中…" : "运行冒烟测评"}
              </Button>
            </div>
          </div>

          {isRunning ? (
            <p className="mt-3 flex items-center gap-2 rounded-lg bg-[#FBF3E8] px-3 py-2 text-xs text-[#B2671F]">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              正在执行测评（已完成 {results.length} 条用例），生成类用例约需 30 秒，页面会自动刷新进度。
            </p>
          ) : null}
        </section>

        {/* 汇总指标 */}
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-2xl border border-[#E8E1D5] bg-white p-5">
            <span className="text-xs tracking-[0.18em] text-[#8A8378]">通过用例</span>
            <p className="mt-2 font-serif text-3xl font-bold text-[#33514A]">{passed}</p>
            <p className="mt-1 text-xs text-[#8A8378]">共 {results.length} 条用例</p>
          </div>
          <div className="rounded-2xl border border-[#E8E1D5] bg-white p-5">
            <span className="text-xs tracking-[0.18em] text-[#8A8378]">失败用例</span>
            <p className="mt-2 font-serif text-3xl font-bold text-[#C2553F]">{failed}</p>
            <p className="mt-1 text-xs text-[#8A8378]">需重点关注</p>
          </div>
          <div className="rounded-2xl border border-[#E8E1D5] bg-white p-5">
            <span className="text-xs tracking-[0.18em] text-[#8A8378]">通过率</span>
            <p className="mt-2 font-serif text-3xl font-bold text-[#E8833A]">{passRate}%</p>
            <p className="mt-1 text-xs text-[#8A8378]">
              {results.length > 0 ? (failed === 0 ? "全部通过" : `${failed} 条未通过`) : "暂无数据"}
            </p>
          </div>
          <div className="rounded-2xl border border-[#E8E1D5] bg-white p-5">
            <span className="text-xs tracking-[0.18em] text-[#8A8378]">执行耗时</span>
            <p className="mt-2 font-serif text-3xl font-bold text-[#2C2A26]">
              {formatDuration(activeRun?.durationMs ?? 0)}
            </p>
            <p className="mt-1 text-xs text-[#8A8378]">
              {activeRun ? formatTime(activeRun.finishedAt ?? activeRun.startedAt) : "未运行"}
            </p>
          </div>
        </div>

        {/* 历史批次 */}
        <section className="rounded-2xl border border-[#E8E1D5] bg-white p-5">
          <h3 className="text-xs tracking-[0.18em] text-[#8A8378]">历史测评批次</h3>
          <div className="mt-3 flex flex-wrap gap-2">
            {runs.length === 0 ? (
              <p className="text-sm text-[#8A8378]">暂无测评记录，点击「运行冒烟测评」开始第一次测评。</p>
            ) : (
              runs.map((run) => {
                const active = activeRun?.id === run.id;
                return (
                  <button
                    key={run.id}
                    type="button"
                    onClick={() => void loadRun(run.id)}
                    className={`rounded-lg border px-3 py-2 text-left text-xs transition ${
                      active
                        ? "border-[#E8833A] bg-[#FBF3E8] text-[#B2671F]"
                        : "border-[#E8E1D5] bg-white text-[#8A8378] hover:border-[#E8833A]/50"
                    }`}
                  >
                    <span className="block font-medium">
                      #{run.id} · {formatTime(run.startedAt)}
                    </span>
                    <span className="mt-0.5 block">
                      {run.status === "running"
                        ? "运行中…"
                        : run.status === "failed"
                          ? "执行异常"
                          : `${run.passedCases}/${run.totalCases} 通过`}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* 用例结果 */}
        {loading ? (
          <p className="flex items-center gap-2 rounded-2xl border border-[#E8E1D5] bg-white p-5 text-sm text-[#8A8378]">
            <Loader2 className="h-4 w-4 animate-spin" /> 正在加载测评结果…
          </p>
        ) : grouped.length === 0 ? (
          <p className="rounded-2xl border border-[#E8E1D5] bg-white p-5 text-sm text-[#8A8378]">
            暂无用例结果，运行一次测评后即可查看。
          </p>
        ) : (
          grouped.map((group) => (
            <section key={group.category} className="rounded-2xl border border-[#E8E1D5] bg-white">
              <div className="flex items-center justify-between border-b border-[#EFE9DE] px-5 py-3">
                <h3 className="font-serif text-base font-bold text-[#2C2A26]">{group.category}</h3>
                <span className="text-xs text-[#8A8378]">
                  {group.items.filter((item) => item.status === "passed").length}/{group.items.length} 通过
                </span>
              </div>
              <ul className="divide-y divide-[#F2EDE4]">
                {group.items.map((item) => {
                  const ok = item.status === "passed";
                  return (
                    <li key={item.id} className="px-5 py-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          {ok ? (
                            <CheckCircle2 className="h-4 w-4 text-[#33514A]" />
                          ) : (
                            <XCircle className="h-4 w-4 text-[#C2553F]" />
                          )}
                          <span className="text-sm font-medium text-[#2C2A26]">{item.caseName}</span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] ${
                              ok ? "bg-[#E8F0EC] text-[#33514A]" : "bg-[#FBEDE8] text-[#C2553F]"
                            }`}
                          >
                            {ok ? "通过" : "失败"}
                          </span>
                        </div>
                        <span className="text-xs text-[#8A8378]">{formatDuration(item.durationMs)}</span>
                      </div>
                      <p className="mt-1.5 pl-6 text-xs leading-relaxed text-[#8A8378]">{item.detail}</p>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))
        )}
    </div>
  );
}
