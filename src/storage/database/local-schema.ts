export const LOCAL_SCHEMA = `
  CREATE TABLE IF NOT EXISTS ai_models (
    id INTEGER PRIMARY KEY,
    model_id TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    input_price_per_million REAL NOT NULL DEFAULT 0.8,
    output_price_per_million REAL NOT NULL DEFAULT 8,
    is_enabled INTEGER NOT NULL DEFAULT 1,
    is_custom INTEGER NOT NULL DEFAULT 0,
    provider TEXT NOT NULL DEFAULT 'platform',
    base_url TEXT,
    api_key TEXT,
    api_model TEXT,
    traffic_percent REAL NOT NULL DEFAULT 0,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT
  );
  CREATE TABLE IF NOT EXISTS admin_settings (
    id INTEGER PRIMARY KEY,
    active_model_id TEXT NOT NULL,
    temperature REAL NOT NULL DEFAULT 0.9,
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
  CREATE TABLE IF NOT EXISTS plan_query_logs (
    id INTEGER PRIMARY KEY,
    destination TEXT NOT NULL,
    days INTEGER NOT NULL DEFAULT 1,
    budget_level TEXT NOT NULL DEFAULT 'comfort',
    companions TEXT DEFAULT '[]',
    preferences TEXT DEFAULT '[]',
    model_id TEXT NOT NULL DEFAULT '',
    prompt_tokens INTEGER NOT NULL DEFAULT 0,
    completion_tokens INTEGER NOT NULL DEFAULT 0,
    total_tokens INTEGER NOT NULL DEFAULT 0,
    is_estimated INTEGER NOT NULL DEFAULT 0,
    cost_yuan REAL NOT NULL DEFAULT 0,
    duration_ms INTEGER NOT NULL DEFAULT 0,
    success INTEGER NOT NULL DEFAULT 1,
    error_message TEXT,
    source TEXT NOT NULL DEFAULT 'user',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
  CREATE INDEX IF NOT EXISTS plan_logs_source_time
    ON plan_query_logs (source, created_at DESC, id DESC);
  CREATE TABLE IF NOT EXISTS eval_runs (
    id INTEGER PRIMARY KEY,
    status TEXT NOT NULL DEFAULT 'running',
    total_cases INTEGER NOT NULL DEFAULT 0,
    passed_cases INTEGER NOT NULL DEFAULT 0,
    failed_cases INTEGER NOT NULL DEFAULT 0,
    duration_ms INTEGER NOT NULL DEFAULT 0,
    started_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    finished_at TEXT
  );
  CREATE UNIQUE INDEX IF NOT EXISTS eval_one_running
    ON eval_runs (status) WHERE status = 'running';
  CREATE TABLE IF NOT EXISTS eval_results (
    id INTEGER PRIMARY KEY,
    run_id INTEGER NOT NULL REFERENCES eval_runs(id),
    case_id TEXT NOT NULL,
    case_name TEXT NOT NULL,
    category TEXT NOT NULL,
    status TEXT NOT NULL,
    duration_ms INTEGER NOT NULL DEFAULT 0,
    detail TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
  CREATE INDEX IF NOT EXISTS eval_results_run_id ON eval_results(run_id, id);
  CREATE TABLE IF NOT EXISTS platform_link_exposures (
    plan_id TEXT NOT NULL,
    platform TEXT NOT NULL CHECK (platform IN ('douyin', 'xiaohongshu')),
    exposed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    PRIMARY KEY (plan_id, platform)
  );
  CREATE INDEX IF NOT EXISTS platform_link_exposures_at ON platform_link_exposures(exposed_at);
  CREATE TABLE IF NOT EXISTS platform_link_clicks (
    event_id TEXT PRIMARY KEY,
    plan_id TEXT NOT NULL,
    platform TEXT NOT NULL,
    surface TEXT NOT NULL CHECK (surface IN ('card', 'article')),
    clicked_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    FOREIGN KEY (plan_id, platform) REFERENCES platform_link_exposures(plan_id, platform)
  );
  CREATE INDEX IF NOT EXISTS platform_link_clicks_plan ON platform_link_clicks(plan_id, platform);
`;
