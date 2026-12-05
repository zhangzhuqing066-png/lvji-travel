"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BarChart3,
  Coins,
  FlaskConical,
  LogOut,
  SlidersHorizontal,
  Stamp,
} from "lucide-react";

interface NavItem {
  href: string;
  label: string;
  desc: string;
  icon: typeof SlidersHorizontal;
}

const NAV_ITEMS: NavItem[] = [
  { href: "/admin", label: "模型与调用", desc: "API 配置 · A/B 分流", icon: SlidersHorizontal },
  { href: "/admin/analytics", label: "用户数据分析", desc: "目的地 · 预算 · 偏好", icon: BarChart3 },
  { href: "/admin/usage", label: "成本与用量", desc: "Token · 成本 · 分模型", icon: Coins },
  { href: "/admin/eval", label: "测评集", desc: "冒烟用例与结果", icon: FlaskConical },
];

export function AdminShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [loggingOut, setLoggingOut] = useState(false);

  const isActive = (href: string): boolean =>
    href === "/admin" ? pathname === "/admin" : pathname.startsWith(href);

  const handleLogout = async (): Promise<void> => {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await fetch("/api/admin/logout", { method: "POST" });
    } finally {
      router.replace("/admin/login");
    }
  };

  return (
    <div className="min-h-screen bg-[#FAF6EF] md:flex">
      <aside className="border-b border-[#2A443E] bg-[#33514A] md:sticky md:top-0 md:flex md:h-screen md:w-60 md:shrink-0 md:flex-col md:border-b-0 md:border-r">
        <div className="flex items-center gap-3 px-4 py-4">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#E8833A] text-white">
            <Stamp className="h-4.5 w-4.5" />
          </span>
          <div className="min-w-0">
            <p className="font-serif text-base font-bold tracking-wide text-white">旅迹 · 运营台</p>
            <p className="text-[10px] tracking-[0.18em] text-[#A8BFB8]">TRAVEL OPS · 内部使用</p>
          </div>
        </div>

        <nav className="flex gap-1 overflow-x-auto px-2 pb-3 md:flex-1 md:flex-col md:overflow-visible md:pb-0">
          {NAV_ITEMS.map((item) => {
            const active = isActive(item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`group flex shrink-0 items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm transition-colors md:shrink ${
                  active
                    ? "bg-white/10 text-white"
                    : "text-[#C6D6D1] hover:bg-white/5 hover:text-white"
                }`}
              >
                <span
                  className={`flex h-7 w-7 items-center justify-center rounded-md ${
                    active ? "bg-[#E8833A] text-white" : "bg-white/5 text-[#A8BFB8] group-hover:text-white"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                </span>
                <span className="flex flex-col leading-tight">
                  <span className="whitespace-nowrap font-medium">{item.label}</span>
                  <span className="hidden text-[10px] tracking-wide text-[#9DB4AE] md:block">
                    {item.desc}
                  </span>
                </span>
              </Link>
            );
          })}
        </nav>

        <div className="hidden border-t border-white/10 px-3 py-3 md:block">
          <button
            type="button"
            onClick={() => void handleLogout()}
            disabled={loggingOut}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-[#C6D6D1] transition-colors hover:bg-white/5 hover:text-white disabled:opacity-60"
          >
            <LogOut className="h-3.5 w-3.5" />
            {loggingOut ? "正在退出…" : "退出登录"}
          </button>
        </div>
      </aside>

      <main className="min-w-0 flex-1 px-4 py-6 md:px-8 md:py-7">
        <div className="mx-auto max-w-6xl">{children}</div>
        <div className="mx-auto mt-6 flex max-w-6xl justify-end md:hidden">
          <button
            type="button"
            onClick={() => void handleLogout()}
            disabled={loggingOut}
            className="flex items-center gap-1.5 rounded-lg border border-[#E8E1D5] bg-white px-3 py-2 text-xs text-[#8A8378]"
          >
            <LogOut className="h-3.5 w-3.5" />
            {loggingOut ? "正在退出…" : "退出登录"}
          </button>
        </div>
      </main>
    </div>
  );
}
