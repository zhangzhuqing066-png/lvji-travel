import { NextRequest, after } from "next/server";
import { getDatabaseClient } from "@/storage/database/client";
import { isAdminRequest } from "@/lib/admin-auth";
import { executeEvalRun } from "@/lib/eval-runner";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 启动一次后台冒烟测评（异步执行，立即返回批次 ID） */
export async function POST(request: NextRequest) {
  if (!isAdminRequest(request)) {
    return Response.json({ error: "未登录或登录已过期" }, { status: 401 });
  }

  try {
    const client = getDatabaseClient();

    // 同一时间只允许一个测评批次运行，避免互相干扰
    const { data: runningRows, error: runningError } = await client
      .from("eval_runs")
      .select("id")
      .eq("status", "running")
      .order("id", { ascending: false })
      .limit(1);
    if (runningError) throw new Error(`检查运行中批次失败: ${runningError.message}`);
    const running = (runningRows ?? []) as Array<{ id: number }>;
    if (running.length > 0) {
      return Response.json(
        { error: "已有测评正在运行，请等待其完成", runId: running[0].id },
        { status: 409 },
      );
    }

    const { data, error } = await client.from("eval_runs").insert({ status: "running" }).select("id").single();
    if (error?.code === "23505") {
      return Response.json({ error: "已有测评正在运行，请等待其完成" }, { status: 409 });
    }
    if (error || !data) throw new Error(error?.message ?? "创建测评批次失败");
    const runId = (data as { id: number }).id;

    // 响应返回后继续执行测评，前端轮询查看进度
    after(async () => {
      await executeEvalRun(runId);
    });

    return Response.json({ success: true, runId });
  } catch (error) {
    console.error("[eval] start run failed:", error);
    return Response.json({ error: "启动测评失败，请稍后重试" }, { status: 500 });
  }
}
