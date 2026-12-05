"use client";

import { CircleAlert, Link2, Music2, NotebookPen } from "lucide-react";
import { TrackedPlatformLink, type PlatformLinkTracker } from "@/components/tracked-platform-link";
import type { PlaceLinkInfo } from "@/lib/types";

const TYPE_LABEL: Record<PlaceLinkInfo["type"], string> = {
  attraction: "景点",
  restaurant: "餐厅",
  hotel: "酒店",
};

interface PlaceLinksCardProps {
  places: PlaceLinkInfo[];
  tracker?: PlatformLinkTracker;
}

export function PlaceLinksCard({ places, tracker }: PlaceLinksCardProps) {
  if (places.length === 0) return null;

  const exactCount = places.reduce(
    (total, place) =>
      total +
      (place.douyin && !place.douyinSearch ? 1 : 0) +
      (place.xiaohongshu && !place.xiaohongshuSearch ? 1 : 0),
    0,
  );

  return (
    <section className="rounded-xl border border-[#E8E1D5] bg-white/90 p-4 shadow-[0_8px_40px_rgba(44,42,38,0.04)] sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 font-serif text-base font-bold text-[#2C2A26]">
          <Link2 className="size-4 text-[#E8833A]" />
          推荐地点 · 抖音 / 小红书链接
        </h3>
        <span className="text-[11px] text-[#8A8378]">
          {places.length} 个地点 · 命中具体内容 {exactCount} 条
        </span>
      </div>

      <ul className="mt-3 divide-y divide-[#EFE8DC]">
        {places.map((place) => (
          <li
            key={`${place.type}-${place.name}`}
            className="flex flex-col gap-1.5 py-2.5 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="flex min-w-0 items-center gap-2">
              <span className="shrink-0 rounded-md border border-[#E8E1D5] bg-[#FAF6EF] px-1.5 py-0.5 text-[10px] text-[#8A8378]">
                {TYPE_LABEL[place.type]}
              </span>
              <span className="truncate text-sm text-[#2C2A26]">{place.name}</span>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2">
              {place.douyin ? (
                <TrackedPlatformLink
                  href={place.douyin}
                  surface="card"
                  tracker={tracker}
                  title={
                    place.douyinSearch
                      ? "未检索到具体视频，将在抖音 App 内打开搜索结果"
                      : "打开抖音内容"
                  }
                  className="inline-flex items-center gap-1 rounded-md border border-[#2C2A26]/15 bg-[#2C2A26]/5 px-2 py-1 text-[11px] text-[#2C2A26] transition-colors hover:border-[#2C2A26]/30 hover:bg-[#2C2A26]/10"
                >
                  <Music2 className="size-3" />
                  {place.douyinSearch ? "抖音搜索" : "抖音"}
                </TrackedPlatformLink>
              ) : (
                <span className="text-[11px] text-[#B4AC9F]">抖音未检索到</span>
              )}

              {place.xiaohongshu ? (
                <TrackedPlatformLink
                  href={place.xiaohongshu}
                  surface="card"
                  tracker={tracker}
                  title={
                    place.xiaohongshuSearch
                      ? "未检索到具体图文，将在小红书 App 内打开搜索结果"
                      : "打开小红书笔记"
                  }
                  className="inline-flex items-center gap-1 rounded-md border border-[#C2553F]/25 bg-[#C2553F]/5 px-2 py-1 text-[11px] text-[#C2553F] transition-colors hover:border-[#C2553F]/40 hover:bg-[#C2553F]/10"
                >
                  <NotebookPen className="size-3" />
                  {place.xiaohongshuSearch ? "小红书搜索" : "小红书"}
                </TrackedPlatformLink>
              ) : (
                <span className="text-[11px] text-[#B4AC9F]">小红书未检索到</span>
              )}
            </div>
          </li>
        ))}
      </ul>

      <p className="mt-3 flex items-start gap-1.5 rounded-lg bg-[#FAF6EF] px-2.5 py-2 text-[11px] leading-relaxed text-[#8A8378]">
        <CircleAlert className="mt-0.5 size-3.5 shrink-0 text-[#E8833A]" />
        标注「抖音 / 小红书」的为检索到的具体内容，可能随时间变化；标注「抖音搜索 / 小红书搜索」的表示未检索到该地点的具体图文或视频，已提供平台站内搜索入口，请自行核实内容是否匹配。手机端点击会自动唤起对应 App 并在其中搜索，未安装 App 时回落到网页版。
      </p>
    </section>
  );
}
