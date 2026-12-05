export type BudgetLevel = "economy" | "comfort" | "luxury";

export interface TravelRequest {
  destination: string;
  days: number;
  travelDate?: string;
  budget: BudgetLevel;
  companions: string[];
  preferences: string[];
  note?: string;
}

/** 单日天气预报（用于表格展示） */
export interface WeatherDay {
  date: string;
  weekday?: string;
  condition?: string;
  tempLow?: string;
  tempHigh?: string;
}

export interface WeatherInfo {
  city: string;
  summary: string;
  available: boolean;
  source?: "open-meteo";
  /** 当前天气（温度、湿度、风力、空气质量、日出日落等） */
  current?: {
    date?: string;
    weekday?: string;
    condition?: string;
    temp?: string;
    tempLow?: string;
    tempHigh?: string;
    humidity?: string;
    wind?: string;
    aqi?: string;
    sunrise?: string;
    sunset?: string;
    clothing?: string;
  };
  /** 每日预报 */
  daily?: WeatherDay[];
  /** 出行与穿衣提醒 */
  tips?: string[];
}

/** 推荐地点的平台链接检索结果（仅抖音 / 小红书） */
export interface PlaceLinkInfo {
  name: string;
  type: "attraction" | "restaurant" | "hotel";
  douyin?: string;
  xiaohongshu?: string;
  /** true 表示未检索到具体内容，链接为该平台站内搜索页 */
  douyinSearch?: boolean;
  xiaohongshuSearch?: boolean;
}

export type PlanEvent =
  | { type: "weather"; weather: WeatherInfo }
  | { type: "delta"; content: string }
  | { type: "done" }
  | { type: "error"; message: string };

/* ------------------------------ 内部运营台 ------------------------------ */

export interface AdminModelInfo {
  modelId: string;
  displayName: string;
  inputPricePerMillion: number;
  outputPricePerMillion: number;
  isEnabled: boolean;
  isCustom: boolean;
  /** platform：平台托管模型；custom：管理员接入的 OpenAI 兼容接口 */
  provider: "platform" | "custom";
  /** 自定义模型的接口地址（平台模型为空） */
  baseUrl: string;
  /** 自定义模型的接口模型名（平台模型为空） */
  apiModel: string;
  /** 是否已配置 API Key（不返回密钥本身） */
  hasApiKey: boolean;
  /** A/B 测试：该模型显式配置的流量占比（0~100） */
  trafficPercent: number;
  sortOrder: number;
}

export interface AdminSettingsPayload {
  activeModelId: string;
  temperature: number;
  models: AdminModelInfo[];
  /** A/B 测试解析后的实际流量权重（合计 100，仅含启用模型） */
  trafficPlan: { modelId: string; percent: number }[];
}

export interface AdminLogEntry {
  id: number;
  destination: string;
  days: number;
  budgetLevel: string;
  companions: string[];
  preferences: string[];
  modelId: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  isEstimated: boolean;
  costYuan: number;
  durationMs: number;
  success: boolean;
  errorMessage: string | null;
  createdAt: string;
}

export interface AdminTrendPoint {
  date: string;
  label: string;
  queries: number;
  tokens: number;
  costYuan: number;
}

export interface AdminOverview {
  summary: {
    windowDays: number;
    totalQueries: number;
    totalTokens: number;
    totalCostYuan: number;
    avgDurationMs: number;
    successRate: number;
    todayQueries: number;
    todayTokens: number;
    todayCostYuan: number;
    avgQueriesPerDay: number;
  };
  dailyTrend: AdminTrendPoint[];
  topDestinations: { name: string; count: number }[];
  budgetDistribution: { level: string; label: string; count: number }[];
  preferenceDistribution: { name: string; count: number; percent: number }[];
  companionDistribution: { name: string; count: number; percent: number }[];
  recentLogs: AdminLogEntry[];
  activeModelId: string;
  temperature: number;
  models: AdminModelInfo[];
}

/** 单个模型的用量与成本统计（后台「成本与 Token 用量」页） */
export interface AdminUsageModelStat {
  modelId: string;
  displayName: string;
  queries: number;
  successQueries: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  costYuan: number;
  avgDurationMs: number;
  /** 该模型中有多少条记录的 token 为估算值 */
  estimatedCount: number;
}

export interface AdminUsagePayload {
  range: "week" | "month" | "quarter" | "all";
  rangeLabel: string;
  sinceIso: string;
  /** all 表示全部模型 */
  modelId: string;
  summary: {
    queries: number;
    successQueries: number;
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    costYuan: number;
    avgDurationMs: number;
  };
  models: AdminUsageModelStat[];
  dailyTrend: {
    date: string;
    label: string;
    queries: number;
    tokens: number;
    costYuan: number;
  }[];
}

export interface EvalRunInfo {
  id: number;
  status: string;
  totalCases: number;
  passedCases: number;
  failedCases: number;
  durationMs: number;
  startedAt: string;
  finishedAt: string | null;
}

export interface EvalCaseResultInfo {
  id: number;
  caseId: string;
  caseName: string;
  category: string;
  status: "passed" | "failed";
  durationMs: number;
  detail: string;
}

export interface EvalRunsResponse {
  runs: EvalRunInfo[];
  run?: EvalRunInfo;
  results: EvalCaseResultInfo[];
}
