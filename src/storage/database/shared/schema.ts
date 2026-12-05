import { pgTable, serial, timestamp, varchar, integer, boolean, numeric, jsonb, index, text } from "drizzle-orm/pg-core"
import { sql } from "drizzle-orm"

export const healthCheck = pgTable("health_check", {
	id: serial().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow(),
});

/**
 * AI 模型注册表：内部后台可维护模型清单与计费单价（元 / 百万 tokens）
 */
export const aiModels = pgTable(
	"ai_models",
	{
		id: serial().primaryKey(),
		model_id: varchar("model_id", { length: 128 }).notNull().unique(),
		display_name: varchar("display_name", { length: 128 }).notNull(),
		input_price_per_million: numeric("input_price_per_million", { precision: 10, scale: 4 }).notNull().default("0.8"),
		output_price_per_million: numeric("output_price_per_million", { precision: 10, scale: 4 }).notNull().default("8"),
		is_enabled: boolean("is_enabled").notNull().default(true),
		is_custom: boolean("is_custom").notNull().default(false),
		// 自定义模型接入信息：provider = platform（平台托管）| custom（OpenAI 兼容接口直连）
		provider: varchar("provider", { length: 16 }).notNull().default("platform"),
		base_url: text("base_url"),
		api_key: text("api_key"),
		api_model: varchar("api_model", { length: 128 }),
		// A/B 测试：该模型承接的用户流量占比（0~100，主模型承接剩余比例）
		traffic_percent: numeric("traffic_percent", { precision: 5, scale: 2 }).notNull().default("0"),
		sort_order: integer("sort_order").notNull().default(0),
		created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
		updated_at: timestamp("updated_at", { withTimezone: true }),
	}
);

/**
 * 全局运行配置（单行，id 固定为 1）
 */
export const adminSettings = pgTable("admin_settings", {
	id: serial().primaryKey(),
	active_model_id: varchar("active_model_id", { length: 128 }).notNull().default("doubao-seed-2-0-pro-260215"),
	temperature: numeric("temperature", { precision: 3, scale: 2 }).notNull().default("0.90"),
	updated_at: timestamp("updated_at", { withTimezone: true }).defaultNow(),
});

/**
 * 旅游规划查询日志：用于 token 成本统计与查询频率分析
 */
export const planQueryLogs = pgTable(
	"plan_query_logs",
	{
		id: serial().primaryKey(),
		destination: varchar("destination", { length: 128 }).notNull(),
		days: integer("days").notNull().default(1),
		budget_level: varchar("budget_level", { length: 32 }).notNull().default("comfort"),
		companions: jsonb("companions").$type<string[]>().default(sql`'[]'::jsonb`),
		preferences: jsonb("preferences").$type<string[]>().default(sql`'[]'::jsonb`),
		model_id: varchar("model_id", { length: 128 }).notNull().default(""),
		prompt_tokens: integer("prompt_tokens").notNull().default(0),
		completion_tokens: integer("completion_tokens").notNull().default(0),
		total_tokens: integer("total_tokens").notNull().default(0),
		is_estimated: boolean("is_estimated").notNull().default(false),
		cost_yuan: numeric("cost_yuan", { precision: 12, scale: 6 }).notNull().default("0"),
		duration_ms: integer("duration_ms").notNull().default(0),
		success: boolean("success").notNull().default(true),
		error_message: varchar("error_message", { length: 512 }),
		source: varchar("source", { length: 16 }).notNull().default("user"),
		created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
	},
	(table) => [
		index("plan_logs_created_at_idx").on(table.created_at),
		index("plan_logs_destination_idx").on(table.destination),
		index("plan_logs_budget_idx").on(table.budget_level),
		index("plan_logs_source_idx").on(table.source),
	]
);

/**
 * 测评批次：每次运行冒烟测评生成一条记录
 */
export const evalRuns = pgTable(
	"eval_runs",
	{
		id: serial().primaryKey(),
		status: varchar("status", { length: 16 }).notNull().default("running"),
		total_cases: integer("total_cases").notNull().default(0),
		passed_cases: integer("passed_cases").notNull().default(0),
		failed_cases: integer("failed_cases").notNull().default(0),
		duration_ms: integer("duration_ms").notNull().default(0),
		started_at: timestamp("started_at", { withTimezone: true }).defaultNow().notNull(),
		finished_at: timestamp("finished_at", { withTimezone: true }),
	},
	(table) => [index("eval_runs_started_at_idx").on(table.started_at)]
);

/**
 * 测评用例结果：一条测评批次下的单条用例执行明细
 */
export const evalResults = pgTable(
	"eval_results",
	{
		id: serial().primaryKey(),
		run_id: integer("run_id").notNull(),
		case_id: varchar("case_id", { length: 64 }).notNull(),
		case_name: varchar("case_name", { length: 128 }).notNull(),
		category: varchar("category", { length: 32 }).notNull(),
		status: varchar("status", { length: 16 }).notNull(),
		duration_ms: integer("duration_ms").notNull().default(0),
		detail: text("detail").notNull().default(""),
		created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
	},
	(table) => [index("eval_results_run_id_idx").on(table.run_id)]
);
