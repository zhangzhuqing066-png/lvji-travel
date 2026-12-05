"use client";

import { useEffect, useState } from "react";
import { MousePointer2, Music2, NotebookPen } from "lucide-react";
import { SectionCard } from "@/components/admin/section-card";
import type { PlatformConversions } from "@/lib/platform-links";

export function PlatformConversionPanel({ onUnauthorized }: { onUnauthorized: () => void }) {
  const [data, setData] = useState<PlatformConversions>();
  const [error, setError] = useState(false);
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    let timer: number | undefined;

    async function refresh(initial = false) {
      if (initial || document.visibilityState === "visible") {
        try {
          const response = await fetch("/api/admin/platform-conversions", {
            cache: "no-store",
            signal: controller.signal,
          });
          if (response.status === 401) {
            onUnauthorized();
            return;
          }
          if (response.status === 204) {
            setUnavailable(true);
            return;
          }
          if (!response.ok) throw new Error("平台点击数据加载失败");
          setData((await response.json()) as PlatformConversions);
          setError(false);
        } catch {
          if (!controller.signal.aborted) setError(true);
        }
      }
      if (!controller.signal.aborted) timer = window.setTimeout(() => void refresh(), 8_000);
    }

    void refresh(true);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [onUnauthorized]);

  if (unavailable) return null;

  return (
    <SectionCard
      title="抖音与小红书转化"
      icon={<MousePointer2 className="size-4 text-[#E8833A]" />}
      subtitle="转化率为点击过该平台的行程数除以链接曝光行程数。"
      action={data && <span className="shrink-0 text-xs text-[#6B6459]">近 {data.windowDays} 天 · 自动刷新</span>}
    >
      {error ? (
        <p role="status" className="mb-3 text-xs text-[#B94A3B]">暂时无法更新平台点击数据，稍后会重试。</p>
      ) : null}
      {data ? (
        <div className="grid gap-4 sm:grid-cols-2">
          {data.platforms.map((item) => {
            const isDouyin = item.platform === "douyin";
            const Icon = isDouyin ? Music2 : NotebookPen;
            const name = isDouyin ? "抖音" : "小红书";
            const rate = item.exposedPlans
              ? `${((item.clickedPlans / item.exposedPlans) * 100).toFixed(1)}%`
              : "—";
            const counts = [
              { label: "曝光行程", count: item.exposedPlans },
              { label: "点击行程", count: item.clickedPlans },
              { label: "点击次数", count: item.clicks },
            ];
            return (
              <div key={item.platform} className="min-w-0 rounded-xl border border-[#EFE8DC] bg-[#FAF6EF]/60 px-4 py-3.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="flex items-center gap-2 text-sm font-semibold text-[#2C2A26]">
                    <Icon aria-hidden="true" className={`size-4 ${isDouyin ? "text-[#33514A]" : "text-[#B94A3B]"}`} />
                    {name}
                  </h3>
                  <p className="text-sm font-semibold tabular-nums text-[#33514A]" aria-label={`${name}转化率 ${rate}`}>
                    {rate}
                  </p>
                </div>
                <dl className="mt-3 grid grid-cols-3 gap-2 border-t border-[#E8E1D5] pt-2.5">
                  {counts.map(({ label, count }) => (
                    <div key={label}>
                      <dt className="text-xs text-[#6B6459]">{label}</dt>
                      <dd className="mt-0.5 text-lg font-semibold tabular-nums text-[#2C2A26]">
                        {count.toLocaleString("zh-CN")}
                      </dd>
                    </div>
                  ))}
                </dl>
                <p className="mt-2 text-xs text-[#6B6459]">
                  地点卡片 {item.cardClicks.toLocaleString("zh-CN")} 次 · 行程正文 {item.articleClicks.toLocaleString("zh-CN")} 次
                </p>
              </div>
            );
          })}
        </div>
      ) : !error ? (
        <p className="text-xs text-[#6B6459]">正在读取平台点击数据…</p>
      ) : null}
    </SectionCard>
  );
}
