"use client";

import { CloudSun, MapPinned, Sparkles } from "lucide-react";
import { TravelForm } from "@/components/travel-form";
import { TripResult } from "@/components/trip-result";
import { usePlanStream } from "@/hooks/use-plan-stream";
import type { TravelRequest } from "@/lib/types";

const FEATURES = [
  {
    icon: Sparkles,
    title: "个性化方案",
    desc: "结合预算、时长、同行人与偏好，生成每日行程与景点推荐",
  },
  {
    icon: CloudSun,
    title: "实时气温提醒",
    desc: "查询目的地近期气温，提醒你带对衣服、备好雨具",
  },
  {
    icon: MapPinned,
    title: "预算分配建议",
    desc: "交通、住宿、餐饮、门票分项规划，花钱心中有数",
  },
];

function EmptyState() {
  return (
    <div className="flex h-full min-h-[420px] flex-col items-center justify-center rounded-xl border border-dashed border-[#E0D8C9] bg-white/50 p-8 text-center">
      <div className="mb-5 flex size-16 items-center justify-center rounded-full border border-[#E8E1D5] bg-white shadow-sm">
        <MapPinned className="size-7 text-[#E8833A]" />
      </div>
      <h2 className="font-serif text-xl font-bold text-[#2C2A26]">
        你的专属行程，即将从这里出发
      </h2>
      <p className="mt-2 max-w-sm text-sm leading-relaxed text-[#8A8378]">
        在左侧填写目的地与偏好，点击「生成我的旅行方案」，即可获得一份包含行程安排、景点推荐与气温提醒的完整计划。
      </p>
      <div className="mt-8 grid w-full max-w-md grid-cols-1 gap-3 sm:grid-cols-3">
        {FEATURES.map((f) => (
          <div
            key={f.title}
            className="rounded-lg border border-[#E8E1D5] bg-white p-3 text-left"
          >
            <f.icon className="mb-2 size-5 text-[#33514A]" />
            <p className="text-sm font-semibold text-[#2C2A26]">{f.title}</p>
            <p className="mt-1 text-xs leading-relaxed text-[#8A8378]">{f.desc}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function Home() {
  const { phase, weather, content, error, notice, progress, places, platformTrackingToken, generate, reset } =
    usePlanStream();
  const isGenerating = phase === "generating";

  const handleSubmit = (req: TravelRequest) => {
    generate(req);
  };

  return (
    <main className="min-h-screen bg-[#FAF6EF]">
      <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(circle_at_15%_8%,rgba(232,131,58,0.07),transparent_38%),radial-gradient(circle_at_85%_92%,rgba(51,81,74,0.06),transparent_42%)]" />

      <div className="relative mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-14">
        <header className="mb-10 text-center sm:mb-14">
          <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-[#E8E1D5] bg-white/80 px-3 py-1 text-xs tracking-widest text-[#8A8378]">
            TRAVEL · PLAN · WEATHER
          </div>
          <h1 className="font-serif text-4xl font-black tracking-wide text-[#2C2A26] sm:text-5xl">
            旅迹
          </h1>
          <p className="mx-auto mt-4 max-w-xl text-base leading-relaxed text-[#6B6459] sm:text-lg">
            告诉我想去哪、怎么玩，为你量身定制一份
            <span className="font-medium text-[#E8833A]">贴合预算与喜好</span>
            的旅行方案，并附上目的地
            <span className="font-medium text-[#33514A]">实时气温出行提醒</span>。
          </p>
        </header>

        <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)] lg:items-start">
          <div className="min-w-0 lg:sticky lg:top-8">
            <TravelForm onSubmit={handleSubmit} disabled={isGenerating} />
          </div>

          <div className="min-w-0">
            {phase === "idle" ? (
              <EmptyState />
            ) : (
              <TripResult
                phase={phase}
                weather={weather}
                content={content}
                error={error}
                notice={notice}
                progress={progress}
                places={places}
                platformTrackingToken={platformTrackingToken}
                onReset={reset}
              />
            )}
          </div>
        </div>

        <footer className="mt-14 text-center text-xs text-[#A29A8D]">
          方案由 AI 生成，出行前请结合实际情况确认景点开放时间与天气变化
        </footer>
      </div>
    </main>
  );
}
