import { NextRequest } from "next/server";
import { getDatabaseClient } from "@/storage/database/client";
import { isAdminRequest } from "@/lib/admin-auth";
import type { EvalRunInfo, EvalCaseResultInfo } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface RunRow {
  id: number;
  status: string;
  total_cases: number;
  passed_cases: number;
  failed_cases: number;
  duration_ms: number;
  started_at: string;
  finished_at: string | null;
}

interface ResultRow {
  id: number;
  case_id: string;
  case_name: string;
  category: string;
  status: string;
  duration_ms: number;
  detail: string;
}

function toRunInfo(row: RunRow): EvalRunInfo {
  return {
    id: row.id,
    status: row.status,
    totalCases: row.total_cases,
    passedCases: row.passed_cases,
    failedCases: row.failed_cases,
    durationMs: row.duration_ms,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
  };
}

function toResultInfo(row: ResultRow): EvalCaseResultInfo {
  return {
    id: row.id,
    caseId: row.case_id,
    caseName: row.case_name,
    category: row.category,
    status: row.status === "passed" ? "passed" : "failed",
    durationMs: row.duration_ms,
    detail: row.detail,
  };
}

/**
 * 测评集查询：
 * - 不带 runId：返回最近 10 个测评批次
 * - 带 runId：返回该批次详情与该批次全部用例结果
 */
export async function GET(request: NextRequest) {
  if (!isAdminRequest(request)) {
    return Response.json({ error: "未登录或登录已过期" }, { status: 401 });
  }

  try {
    const client = getDatabaseClient();
    const runIdParam = request.nextUrl.searchParams.get("runId");

    const { data: runsData, error: runsError } = await client
      .from("eval_runs")
      .select("id, status, total_cases, passed_cases, failed_cases, duration_ms, started_at, finished_at")
      .order("id", { ascending: false })
      .limit(10);
    if (runsError) throw new Error(`读取测评批次失败: ${runsError.message}`);
    const runs = ((runsData ?? []) as RunRow[]).map(toRunInfo);

    if (!runIdParam) {
      return Response.json({ runs, results: [] });
    }

    const runId = Number(runIdParam);
    if (!Number.isInteger(runId) || runId <= 0) {
      return Response.json({ error: "runId 参数不合法" }, { status: 400 });
    }

    const run = runs.find((item) => item.id === runId);
    if (!run) {
      return Response.json({ error: "测评批次不存在" }, { status: 404 });
    }

    const { data: resultsData, error: resultsError } = await client
      .from("eval_results")
      .select("id, case_id, case_name, category, status, duration_ms, detail")
      .eq("run_id", runId)
      .order("id", { ascending: true });
    if (resultsError) throw new Error(`读取测评结果失败: ${resultsError.message}`);

    return Response.json({
      runs,
      run,
      results: ((resultsData ?? []) as ResultRow[]).map(toResultInfo),
    });
  } catch (error) {
    console.error("[eval] read runs failed:", error);
    return Response.json({ error: "读取测评数据失败，请稍后重试" }, { status: 500 });
  }
}
