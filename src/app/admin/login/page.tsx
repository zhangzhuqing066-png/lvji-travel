"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { KeyRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export default function AdminLoginPage() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading) return;
    setLoading(true);
    setError("");

    try {
      const response = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const data = (await response.json()) as { error?: string };

      if (!response.ok) {
        setError(data.error ?? "登录失败");
        setLoading(false);
        return;
      }

      router.replace("/admin");
      router.refresh();
    } catch {
      setError("网络异常，请稍后重试");
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#FAF6EF] px-4">
      <div className="w-full max-w-md">
        <div className="mb-8 text-center">
          <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-[#E8E1D5] bg-white px-4 py-1.5 text-xs tracking-[0.2em] text-[#8A8378]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#33514A]" />
            INTERNAL · 内部系统
          </div>
          <h1 className="font-serif text-3xl font-bold tracking-wide text-[#2C2A26]">
            旅迹运营台
          </h1>
          <p className="mt-2 text-sm text-[#8A8378]">
            模型配置 · Token 成本监测 · 查询频率分析
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          className="rounded-2xl border border-[#E8E1D5] bg-white p-8 shadow-[0_18px_40px_-24px_rgba(44,42,38,0.35)]"
        >
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="admin-password" className="text-[#2C2A26]">
                访问口令
              </Label>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8A8378]" />
                <Input
                  id="admin-password"
                  type="password"
                  autoComplete="current-password"
                  placeholder="请输入内部访问口令"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  className="pl-9"
                  required
                />
              </div>
            </div>

            {error ? (
              <p className="rounded-lg bg-[#FBEDE8] px-3 py-2 text-sm text-[#C2553F]">
                {error}
              </p>
            ) : null}

            <Button
              type="submit"
              disabled={loading}
              className="w-full bg-[#33514A] text-white hover:bg-[#2A423C]"
            >
              {loading ? "验证中…" : "进入运营台"}
            </Button>
          </div>

          <div className="mt-6 flex items-center justify-between text-xs text-[#8A8378]">
            <span>仅限内部运营人员访问</span>
            <Link href="/" className="underline-offset-4 hover:underline">
              返回用户端
            </Link>
          </div>
        </form>
      </div>
    </div>
  );
}
