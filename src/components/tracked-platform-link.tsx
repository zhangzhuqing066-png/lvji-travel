"use client";

import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { openInPlatformApp } from "@/lib/app-links";
import { getLinkPlatform, type LinkPlatform, type LinkSurface } from "@/lib/platform-links";

type PlatformEvent =
  | { kind: "exposure"; platform: LinkPlatform }
  | { kind: "click"; platform: LinkPlatform; surface: LinkSurface; eventId: string };

export function createPlatformLinkTracker(token: string) {
  const exposed = new Set<LinkPlatform>();
  function report(event: PlatformEvent) {
    const endpoint = "/api/plan/platform-events";
    const body = JSON.stringify({ token, ...event });
    if (navigator.sendBeacon?.(endpoint, new Blob([body], { type: "application/json" }))) return;
    void fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      keepalive: true,
    }).catch(() => {});
  }

  return {
    expose(platform: LinkPlatform) {
      if (exposed.has(platform)) return;
      exposed.add(platform);
      report({ kind: "exposure", platform });
    },
    click(platform: LinkPlatform, surface: LinkSurface) {
      const eventId = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
        byte.toString(16).padStart(2, "0"),
      ).join("");
      report({ kind: "click", platform, surface, eventId });
    },
  };
}

export type PlatformLinkTracker = ReturnType<typeof createPlatformLinkTracker>;

interface TrackedPlatformLinkProps {
  href: string;
  surface: LinkSurface;
  tracker?: PlatformLinkTracker;
  className: string;
  title?: string;
  children: ReactNode;
}

export function TrackedPlatformLink({ href, surface, tracker, className, title, children }: TrackedPlatformLinkProps) {
  const ref = useRef<HTMLAnchorElement>(null);
  const platform = getLinkPlatform(href);

  useEffect(() => {
    const link = ref.current;
    if (!link || !platform || !tracker || typeof IntersectionObserver === "undefined") return;

    const observer = new IntersectionObserver(([entry]) => {
      if (entry.intersectionRatio < 0.5 || document.visibilityState !== "visible") return;
      tracker.expose(platform);
      stopObserving();
    }, { threshold: 0.5 });
    const observe = () => {
      observer.unobserve(link);
      observer.observe(link);
    };
    const stopObserving = () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", observe);
    };
    observer.observe(link);
    document.addEventListener("visibilitychange", observe);
    return stopObserving;
  }, [platform, tracker]);

  return (
    <a
      ref={ref}
      href={href}
      target="_blank"
      rel="noopener noreferrer nofollow"
      title={title}
      className={className}
      onClick={(event) => {
        if (!platform) return;
        tracker?.click(platform, surface);
        if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && openInPlatformApp(href)) {
          event.preventDefault();
        }
      }}
      onAuxClick={(event) => {
        if (platform && event.button === 1) tracker?.click(platform, surface);
      }}
    >
      {children}
    </a>
  );
}
