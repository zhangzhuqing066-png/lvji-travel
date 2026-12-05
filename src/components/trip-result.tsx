"use client";

import { useEffect, useMemo, useRef } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Loader2, Music2, NotebookPen, RefreshCcw, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { WeatherCard } from "@/components/weather-card";
import { PlaceLinksCard } from "@/components/place-links-card";
import { createPlatformLinkTracker, TrackedPlatformLink } from "@/components/tracked-platform-link";
import { getLinkPlatform } from "@/lib/platform-links";
import type { PlaceLinkInfo, WeatherInfo } from "@/lib/types";
import type { Phase } from "@/hooks/use-plan-stream";

interface TripResultProps {
  phase: Phase;
  weather: WeatherInfo | null;
  content: string;
  error: string;
  notice?: string;
  progress?: string;
  places?: PlaceLinkInfo[];
  platformTrackingToken?: string;
  onReset: () => void;
}

export function TripResult({
  phase,
  weather,
  content,
  error,
  notice,
  progress,
  places,
  platformTrackingToken,
  onReset,
}: TripResultProps) {
  const bottomRef = useRef<HTMLDivElement>(null);
  const tracker = useMemo(
    () => platformTrackingToken ? createPlatformLinkTracker(platformTrackingToken) : undefined,
    [platformTrackingToken],
  );

  // 站内搜索页链接（未命中具体内容）需要额外标注，提醒用户自行核实
  const searchUrls = useMemo(() => {
    const set = new Set<string>();
    (places ?? []).forEach((place) => {
      if (place.douyinSearch && place.douyin) set.add(place.douyin);
      if (place.xiaohongshuSearch && place.xiaohongshu) set.add(place.xiaohongshu);
    });
    return set;
  }, [places]);

  // 流式输出时自动滚动到底部
  useEffect(() => {
    if (phase === "generating") {
      bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [content, phase]);

  return (
    <div className="min-w-0 space-y-6">
      {/* 生成中状态条 */}
      {phase === "generating" ? (
        <div className="flex items-center justify-between rounded-xl border border-[#E8E1D5] bg-white/80 px-4 py-3">
          <div className="flex items-center gap-2.5 text-sm text-[#4A443B]">
            <Loader2 className="size-4 animate-spin text-[#E8833A]" />
            {progress || "「旅迹」正在为你设计行程，请稍候…"}
          </div>
          <div className="flex gap-0.5">
            {[0, 1, 2].map((i) => (
              <span
                key={i}
                className="size-1.5 animate-pulse rounded-full bg-[#E8833A]"
                style={{ animationDelay: `${i * 150}ms` }}
              />
            ))}
          </div>
        </div>
      ) : null}

      {/* 天气提醒卡片 */}
      {weather ? <WeatherCard weather={weather} /> : null}

      {/* 系统提示（如模型自动回退） */}
      {notice ? (
        <div className="rounded-xl border border-[#E8CFA8] bg-[#FDF6E8] px-4 py-2.5 text-xs text-[#8A6A2F]">
          {notice}
        </div>
      ) : null}

      {/* 地点平台链接核对（抖音 / 小红书） */}
      {places && places.length > 0 ? <PlaceLinksCard places={places} tracker={tracker} /> : null}

      {/* Markdown 方案 */}
      {content ? (
        <div className="min-w-0 overflow-hidden rounded-xl border border-[#E8E1D5] bg-white/90 p-5 shadow-[0_8px_40px_rgba(44,42,38,0.05)] sm:p-7">
          <div className="markdown-body">
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              components={{
                a: ({ href, children }) => {
                  const link = href ?? "";
                  const isSearchPage = href
                    ? searchUrls.has(href) || searchUrls.has(href.replace(/\/+$/, ""))
                    : false;
                  const platform = getLinkPlatform(link);
                  const isDouyin = platform === "douyin";

                  // 抖音 / 小红书入口渲染成小标签，避免正文里出现又长又抢眼的下划线链接
                  if (platform) {
                    return (
                      <TrackedPlatformLink
                        href={link}
                        surface="article"
                        tracker={tracker}
                        className={[
                          "mx-0.5 inline-flex max-w-full items-center gap-1 rounded-md border px-1.5 py-0.5 align-baseline text-[12px] leading-5 whitespace-nowrap no-underline transition-colors",
                          isDouyin
                            ? "border-[#2C2A26]/20 bg-[#2C2A26]/5 text-[#2C2A26] hover:border-[#2C2A26]/40 hover:bg-[#2C2A26]/10"
                            : "border-[#C2553F]/25 bg-[#C2553F]/5 text-[#C2553F] hover:border-[#C2553F]/45 hover:bg-[#C2553F]/10",
                        ].join(" ")}
                      >
                        {isDouyin ? <Music2 className="size-3" /> : <NotebookPen className="size-3" />}
                        <span className="truncate">{children}</span>
                        {isSearchPage ? (
                          <span className="rounded bg-[#F1EBDF] px-1 text-[10px] font-normal leading-4 text-[#8A8378]">
                            搜索页·请自行核实
                          </span>
                        ) : null}
                      </TrackedPlatformLink>
                    );
                  }

                  return (
                    <a
                      href={href}
                      target="_blank"
                      rel="noopener noreferrer nofollow"
                      className="break-words text-[#C2553F] underline decoration-[#C2553F]/40 underline-offset-2 hover:decoration-[#C2553F]"
                    >
                      {children}
                    </a>
                  );
                },
              }}
            >
              {content}
            </ReactMarkdown>
          </div>
        </div>
      ) : null}

      {/* 尾部锚点（自动滚动用） */}
      <div ref={bottomRef} />

      {/* 错误状态 */}
      {phase === "error" ? (
        <div className="rounded-xl border border-[#E2B9B0] bg-[#FBF0ED] p-5 text-center">
          <p className="text-sm font-medium text-[#B94A3B]">{error}</p>
          <Button
            onClick={onReset}
            variant="outline"
            className="mt-3 border-[#B94A3B]/30 text-[#B94A3B] hover:bg-[#B94A3B]/5"
          >
            返回重新填写
          </Button>
        </div>
      ) : null}

      {/* 完成后操作 */}
      {phase === "done" ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-[#33514A]/20 bg-[#33514A]/5 px-4 py-5 text-center">
          <p className="flex items-center gap-1.5 text-sm font-medium text-[#33514A]">
            <Sparkles className="size-4" />
            方案已生成，祝你旅途愉快！
          </p>
          <Button
            onClick={onReset}
            variant="outline"
            className="border-[#33514A]/30 text-[#33514A] hover:bg-[#33514A]/5"
          >
            <RefreshCcw className="size-4" />
            重新规划一次
          </Button>
        </div>
      ) : null}
    </div>
  );
}
