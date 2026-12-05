import { createClient } from "@supabase/supabase-js";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { LOCAL_SCHEMA } from "./local-schema";

type SqlValue = string | number | null;
type SqlRow = Record<string, SqlValue>;
type SQLiteDatabase = {
  exec(sql: string): void;
  prepare(sql: string): {
    all(...params: SqlValue[]): SqlRow[];
    get(...params: SqlValue[]): SqlRow | undefined;
    run(...params: SqlValue[]): unknown;
  };
};

const TABLES = ["ai_models", "admin_settings", "plan_query_logs", "eval_runs", "eval_results"];
const BOOLEAN_COLUMNS = new Set(["is_enabled", "is_custom", "is_estimated", "success"]);
const JSON_COLUMNS = new Set(["companions", "preferences"]);
const QUERY_OPTIONS = new Set(["select", "order", "limit", "offset", "on_conflict", "columns"]);
const LOCAL_ORIGIN = "http://127.0.0.1";
let database: SQLiteDatabase | undefined;
const tableColumns = new Map<string, Set<string>>();

export function openLocalDatabase(): SQLiteDatabase {
  if (database) return database;
  const sqlite = process.getBuiltinModule("node:sqlite") as
    | { DatabaseSync: new (path: string) => SQLiteDatabase }
    | undefined;
  if (!sqlite) throw new Error("本地数据库需要 Node.js 24");

  const directory = resolve(process.env.LVJI_DATA_DIR || "data");
  mkdirSync(directory, { recursive: true });
  const connection = new sqlite.DatabaseSync(resolve(directory, "lvji.sqlite"));
  connection.exec("PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
  connection.exec(LOCAL_SCHEMA);
  for (const table of TABLES) {
    const columns = connection.prepare(`PRAGMA table_info(${table})`).all();
    tableColumns.set(table, new Set(columns.map((column) => String(column.name))));
  }
  database = connection;
  return connection;
}

function encodeValue(column: string, value: unknown): SqlValue {
  if (value === null) return null;
  if (BOOLEAN_COLUMNS.has(column)) {
    if (value === true || value === "true") return 1;
    if (value === false || value === "false") return 0;
  }
  if (JSON_COLUMNS.has(column) && Array.isArray(value)) return JSON.stringify(value);
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") return value;
  throw new Error(`不支持的数据值：${column}`);
}

function serializeRow(row: SqlRow): Record<string, unknown> {
  return Object.fromEntries(Object.entries(row).map(([column, value]) => {
    if (BOOLEAN_COLUMNS.has(column) && value !== null) return [column, Boolean(value)];
    if (JSON_COLUMNS.has(column) && typeof value === "string") return [column, JSON.parse(value)];
    return [column, value];
  }));
}

function dbResponse(rows: SqlRow[], headers: Headers): Response {
  const serialized = rows.map(serializeRow);
  if (!headers.get("accept")?.includes("application/vnd.pgrst.object+json")) {
    return Response.json(serialized);
  }
  if (serialized.length === 1) return Response.json(serialized[0]);
  return Response.json({
    code: "PGRST116",
    message: "查询必须返回一条记录",
    details: `Results contain ${rows.length} rows`,
  }, { status: 406 });
}

function writeRows(
  db: SQLiteDatabase,
  table: string,
  rows: Record<string, unknown>[],
  column: (name: string) => string,
  selection: string,
  headers: Headers,
  conflictName: string | null,
): Response {
  const prefer = headers.get("prefer") ?? "";
  const returning = prefer.includes("return=representation");
  const conflict = conflictName ? column(conflictName) : null;
  const output: SqlRow[] = [];
  db.exec("BEGIN IMMEDIATE");
  try {
    for (const row of rows) {
      const keys = Object.keys(row);
      const fields = keys.map(column);
      const values = keys.map((key) => encodeValue(key, row[key]));
      let query = `INSERT INTO ${table} (${fields.join(",")}) VALUES (${fields.map(() => "?").join(",")})`;
      if (conflict) {
        const assignments = fields.filter((field) => field !== conflict);
        query += prefer.includes("resolution=ignore-duplicates") || assignments.length === 0
          ? ` ON CONFLICT (${conflict}) DO NOTHING`
          : ` ON CONFLICT (${conflict}) DO UPDATE SET ${assignments.map((field) => `${field}=excluded.${field}`).join(",")}`;
      }
      if (returning) output.push(...db.prepare(`${query} RETURNING ${selection}`).all(...values));
      else db.prepare(query).run(...values);
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  return returning ? dbResponse(output, headers) : new Response(null, { status: 201 });
}

// Transport for the PostgREST query shapes used by the app. It runs in-process with no listening port.
async function localFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const request = new Request(input, init);
  const { origin, pathname, searchParams } = new URL(request.url);
  const table = pathname.slice("/rest/v1/".length);
  if (origin !== LOCAL_ORIGIN || !pathname.startsWith("/rest/v1/") || !TABLES.includes(table)) {
    return Response.json({ message: "本地数据库路由不存在" }, { status: 404 });
  }

  try {
    const db = openLocalDatabase();
    const column = (name: string): string => {
      if (!tableColumns.get(table)?.has(name)) throw new Error(`未知数据列：${name}`);
      return `"${name}"`;
    };
    const select = searchParams.get("select") ?? "*";
    const selection = select === "*" ? select : select.split(",").map(column).join(",");
    const clauses: string[] = [];
    const filters: SqlValue[] = [];
    for (const [key, value] of searchParams) {
      if (QUERY_OPTIONS.has(key)) continue;
      const match = /^(eq|gte)\.([\s\S]*)$/.exec(value);
      if (!match) throw new Error("不支持的数据库筛选条件");
      clauses.push(`${column(key)} ${match[1] === "eq" ? "=" : ">="} ?`);
      filters.push(encodeValue(key, match[2]));
    }
    const where = clauses.length ? ` WHERE ${clauses.join(" AND ")}` : "";
    const prefer = request.headers.get("prefer") ?? "";

    if (request.method === "HEAD" || request.method === "GET") {
      const count = prefer.includes("count=exact")
        ? db.prepare(`SELECT count(*) AS count FROM ${table}${where}`).get(...filters)?.count
        : undefined;
      const headers = count === undefined ? undefined : { "content-range": `*/${count}` };
      if (request.method === "HEAD") return new Response(null, { headers });

      const order = searchParams.get("order")?.split(",").map((part) => {
        const [name, direction] = part.split(".");
        return `${column(name)} ${direction === "desc" ? "DESC" : "ASC"}`;
      });
      const orderBy = order?.length ? ` ORDER BY ${order.join(", ")}` : "";
      const limit = Number(searchParams.get("limit") ?? -1);
      const offset = Number(searchParams.get("offset") ?? 0);
      if (!Number.isSafeInteger(limit) || !Number.isSafeInteger(offset) || limit < -1 || offset < 0) {
        throw new Error("无效的数据库分页");
      }
      const rows = db.prepare(
        `SELECT ${selection} FROM ${table}${where}${orderBy} LIMIT ? OFFSET ?`,
      ).all(...filters, limit, offset);
      const response = dbResponse(rows, request.headers);
      if (headers) response.headers.set("content-range", headers["content-range"]);
      return response;
    }

    if (request.method === "POST") {
      const body = await request.json() as Record<string, unknown> | Record<string, unknown>[];
      return writeRows(
        db, table, Array.isArray(body) ? body : [body], column, selection, request.headers,
        searchParams.get("on_conflict"),
      );
    }

    if (!where) throw new Error("更新或删除必须指定条件");
    if (request.method === "PATCH") {
      const body = await request.json() as Record<string, unknown>;
      const entries = Object.entries(body);
      const assignments = entries.map(([key]) => `${column(key)} = ?`).join(", ");
      const values = entries.map(([key, value]) => encodeValue(key, value));
      db.prepare(`UPDATE ${table} SET ${assignments}${where}`).run(...values, ...filters);
      return new Response(null, { status: 204 });
    }
    if (request.method === "DELETE") {
      db.prepare(`DELETE FROM ${table}${where}`).run(...filters);
      return new Response(null, { status: 204 });
    }
    return Response.json({ message: "不支持的数据库操作" }, { status: 405 });
  } catch (error) {
    const sqliteCode = (error as { errcode?: number }).errcode;
    const duplicate = sqliteCode === 1555 || sqliteCode === 2067;
    return Response.json({
      code: duplicate ? "23505" : "LOCAL_DB",
      message: error instanceof Error ? error.message : "本地数据库操作失败",
    }, { status: duplicate ? 409 : 500 });
  }
}

export function getLocalClient() {
  return createClient(LOCAL_ORIGIN, "lvji-local", {
    global: { fetch: localFetch },
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
}
