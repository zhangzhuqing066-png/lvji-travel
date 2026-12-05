"use client";

import { useCallback, useRef, useState } from "react";
import type { PlaceLinkInfo, TravelRequest, WeatherInfo } from "@/lib/types";

export type Phase = "idle" | "generating" | "done" | "error";

export function usePlanStream() {
  const [phase, setPhase] = useState<Phase>("idle");
  const [weather, setWeather] = useState<WeatherInfo | null>(null);
  const [content, setContent] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [progress, setProgress] = useState("");
  const [places, setPlaces] = useState<PlaceLinkInfo[]>([]);
  const [platformTrackingToken, setPlatformTrackingToken] = useState<string>();
  const controllerRef = useRef<AbortController | null>(null);

  const generate = useCallback(async (req: TravelRequest) => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;

    setPhase("generating");
    setWeather(null);
    setContent("");
    setError("");
    setNotice("");
    setProgress("正在为你收集目的地信息…");
    setPlaces([]);
    setPlatformTrackingToken(undefined);

    try {
      const response = await fetch("/api/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(req),
        signal: controller.signal,
      });

      if (!response.ok || !response.body) {
        throw new Error("请求失败，请稍后重试");
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const blocks = buffer.split("\n\n");
        buffer = blocks.pop() ?? "";

        for (const block of blocks) {
          const lines = block.split("\n");
          let event = "message";
          let data = "";
          for (const line of lines) {
            if (line.startsWith("event:")) event = line.slice(6).trim();
            else if (line.startsWith("data:")) data += line.slice(5).trim();
          }
          if (!data) continue;
          try {
            const payload = JSON.parse(data) as {
              content?: string;
              message?: string;
              text?: string;
              places?: PlaceLinkInfo[];
              token?: string;
            } & WeatherInfo;
            if (event === "weather") setWeather(payload);
            else if (event === "progress") setProgress(payload.text ?? "");
            else if (event === "places") setPlaces(payload.places ?? []);
            else if (event === "platform-tracking") setPlatformTrackingToken(payload.token);
            else if (event === "delta" && payload.content) {
              setContent((prev) => prev + payload.content);
            } else if (event === "notice") {
              setNotice(payload.message ?? "");
            } else if (event === "reset") {
              setContent("");
            } else if (event === "done") {
              setPhase("done");
              setProgress("");
            } else if (event === "error") {
              setError(payload.message ?? "方案生成失败");
              setPhase("error");
            }
          } catch {
            // 忽略无法解析的分块
          }
        }
      }

      // SSE 流正常结束但未收到 done 事件，视为完成
      setPhase((prev) => (prev === "generating" ? "done" : prev));
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        setError((err as Error).message ?? "请求失败，请稍后重试");
        setPhase("error");
      }
    }
  }, []);

  const reset = useCallback(() => {
    controllerRef.current?.abort();
    setPhase("idle");
    setWeather(null);
    setContent("");
    setError("");
    setNotice("");
    setProgress("");
    setPlaces([]);
    setPlatformTrackingToken(undefined);
  }, []);

  return {
    phase,
    weather,
    content,
    error,
    notice,
    progress,
    places,
    platformTrackingToken,
    generate,
    reset,
  };
}
