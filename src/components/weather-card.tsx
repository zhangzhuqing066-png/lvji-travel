"use client";

import { CloudSun, Droplets, Sunrise, Sunset, ThermometerSun, Wind } from "lucide-react";
import type { WeatherInfo } from "@/lib/types";

interface WeatherCardProps {
  weather: WeatherInfo;
}

/** 拼接「最低~最高」展示，缺一个时降级为单值 */
function formatRange(low?: string, high?: string): string {
  if (low && high) return `${low}~${high}℃`;
  if (high) return `最高 ${high}℃`;
  if (low) return `最低 ${low}℃`;
  return "—";
}

/** 日期压缩成 月/日，避免表格被年份撑宽 */
function shortDate(raw?: string): string {
  if (!raw) return "—";
  const text = raw.trim();
  const iso = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(text);
  if (iso) return `${Number(iso[2])}/${Number(iso[3])}`;
  const cn = /^(\d{1,2})月(\d{1,2})日$/.exec(text);
  if (cn) return `${Number(cn[1])}/${Number(cn[2])}`;
  return text.replace(/^\d{4}[年/-]/, "");
}

/** 星期统一成「周三」这种两字写法 */
function shortWeekday(raw?: string): string {
  if (!raw) return "—";
  return raw.trim().replace(/^(星期|礼拜)/, "周");
}

export function WeatherCard({ weather }: WeatherCardProps) {
  const current = weather.current;
  const daily = weather.daily ?? [];
  const tips = weather.tips ?? [];
  const hasStructured = Boolean(current) || daily.length > 0;

  return (
    <section className="overflow-hidden rounded-xl border border-[#E8E1D5] bg-white">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E8E1D5] bg-[#33514A]/5 px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="flex size-8 items-center justify-center rounded-full bg-[#33514A] text-white">
            <CloudSun className="size-4" />
          </span>
          <div>
            <p className="font-serif text-sm font-bold text-[#2C2A26]">
              {weather.city} 气温与出行提醒
            </p>
            <p className="text-[11px] text-[#8A8378]">
              {weather.source === "open-meteo" ? (
                <>
                  气象数据 <a href="https://open-meteo.com/" target="_blank" rel="noreferrer" className="underline">Open-Meteo</a>
                  {current?.aqi ? " · 空气质量 CAMS ENSEMBLE" : ""}
                </>
              ) : weather.available ? "数据来自实时网络检索，出行前请再确认一次" : "暂未获取到实时数据"}
            </p>
          </div>
        </div>
        <span className="flex rotate-[6deg] items-center gap-1 rounded-full border border-[#33514A]/40 px-2 py-0.5 text-[10px] tracking-widest text-[#33514A]/70 uppercase">
          <ThermometerSun className="size-3" />
          出行提醒
        </span>
      </header>

      {!hasStructured ? (
        <div className="px-4 py-4">
          {weather.summary ? (
            <p className="text-sm leading-relaxed whitespace-pre-line text-[#4A443B]">
              {weather.summary}
            </p>
          ) : (
            <p className="text-sm leading-relaxed text-[#8A8378]">
              无法获取实时气温，方案中将基于目的地季节给出通用穿搭建议。
            </p>
          )}
        </div>
      ) : (
        <div className="space-y-4 px-4 py-4">
          {/* 当前天气：温度大字 + 指标格子 */}
          {current ? (
            <div className="flex flex-wrap items-center gap-4">
              <div className="flex items-baseline gap-2">
                <span className="font-serif text-4xl leading-none font-bold text-[#E8833A]">
                  {current.temp ?? "—"}
                </span>
                <span className="text-lg text-[#E8833A]">℃</span>
                <span className="ml-1 text-sm font-medium text-[#2C2A26]">
                  {current.condition ?? ""}
                </span>
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-[12px] text-[#4A443B]">
                {current.tempLow && current.tempHigh ? (
                  <span className="inline-flex items-center gap-1">
                    <ThermometerSun className="size-3.5 text-[#8A8378]" />
                    {formatRange(current.tempLow, current.tempHigh)}
                  </span>
                ) : null}
                {current.humidity ? (
                  <span className="inline-flex items-center gap-1">
                    <Droplets className="size-3.5 text-[#8A8378]" />
                    湿度 {current.humidity}
                  </span>
                ) : null}
                {current.wind ? (
                  <span className="inline-flex items-center gap-1">
                    <Wind className="size-3.5 text-[#8A8378]" />
                    {current.wind}
                  </span>
                ) : null}
                {current.sunrise ? (
                  <span className="inline-flex items-center gap-1">
                    <Sunrise className="size-3.5 text-[#8A8378]" />
                    {current.sunrise}
                  </span>
                ) : null}
                {current.sunset ? (
                  <span className="inline-flex items-center gap-1">
                    <Sunset className="size-3.5 text-[#8A8378]" />
                    {current.sunset}
                  </span>
                ) : null}
                {current.aqi ? (
                  <span className="inline-flex items-center gap-1 text-[#33514A]">
                    空气质量 {current.aqi}
                  </span>
                ) : null}
              </div>
            </div>
          ) : null}

          {/* 每日预报表格 */}
          {daily.length > 0 ? (
            <div className="w-full">
              <table className="w-full table-fixed border-collapse text-[12px]">
                <colgroup>
                  <col className="w-[34%]" />
                  <col className="w-[16%]" />
                  <col className="w-[22%]" />
                  <col className="w-[28%]" />
                </colgroup>
                <thead>
                  <tr className="border-b border-[#E8E1D5] text-[11px] tracking-wider text-[#8A8378]">
                    <th className="px-1.5 py-2 text-left font-medium">日期</th>
                    <th className="px-1.5 py-2 text-left font-medium">星期</th>
                    <th className="px-1.5 py-2 text-left font-medium">天气</th>
                    <th className="px-1.5 py-2 text-left font-medium">气温</th>
                  </tr>
                </thead>
                <tbody>
                  {daily.map((day, index) => (
                    <tr
                      key={`${day.date}-${index}`}
                      className="border-b border-[#F1EBDF] last:border-0"
                    >
                      <td className="truncate px-1.5 py-2 tabular-nums text-[#2C2A26]">
                        {shortDate(day.date)}
                      </td>
                      <td className="truncate px-1.5 py-2 text-[#8A8378]">
                        {shortWeekday(day.weekday)}
                      </td>
                      <td className="truncate px-1.5 py-2 text-[#2C2A26]">
                        {day.condition ?? "—"}
                      </td>
                      <td className="truncate px-1.5 py-2 tabular-nums font-medium text-[#E8833A]">
                        {formatRange(day.tempLow, day.tempHigh)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}

          {/* 穿衣与出行提醒 */}
          {tips.length > 0 || current?.clothing ? (
            <div className="rounded-lg bg-[#F1EBDF] px-3 py-2.5">
              <p className="text-[11px] tracking-wider text-[#8A8378]">穿衣与出行建议</p>
              <ul className="mt-1 space-y-1 text-[12.5px] leading-relaxed text-[#4A443B]">
                {current?.clothing ? <li>· {current.clothing}</li> : null}
                {tips.map((tip) => (
                  <li key={tip}>· {tip}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
}
