# 项目上下文

### 版本技术栈

- **Framework**: Next.js 16 (App Router)
- **Core**: React 19
- **Language**: TypeScript 5
- **UI 组件**: shadcn/ui (基于 Radix UI)
- **Styling**: Tailwind CSS 4

## 目录结构

```
├── public/                 # 静态资源
├── scripts/                # 构建与启动脚本
│   ├── build.sh            # 构建脚本
│   ├── dev.sh              # 开发环境启动脚本
│   ├── prepare.sh          # 预处理脚本
│   └── start.sh            # 生产环境启动脚本
├── src/
│   ├── app/                # 页面路由与布局
│   │   ├── api/plan/route.ts      # 旅游规划 SSE 接口（天气查询 + LLM 流式 + 用量上报）
│   │   ├── api/admin/*/route.ts   # 内部后台接口（login/logout/overview/settings/models/logs/usage/eval）
│   │   ├── admin/login/page.tsx   # 内部后台登录页（无侧栏）
│   │   └── admin/(console)/       # 运营台（侧栏布局 + 服务端鉴权）
│   │       ├── layout.tsx         # 校验会话 + AdminShell 侧栏
│   │       ├── page.tsx           # 模型与调用（/admin）
│   │       ├── analytics/page.tsx # 用户数据分析
│   │       ├── usage/page.tsx     # 成本与 Token 用量
│   │       └── eval/page.tsx      # 测评集
│   ├── components/         # 页面组件（travel-form / trip-result / weather-card / admin/model-panel / admin-dashboard / admin/usage-panel / admin/eval-panel / admin/admin-shell）
│   ├── components/ui/      # Shadcn UI 组件库
│   ├── hooks/              # 自定义 Hooks（use-plan-stream SSE 解析）
│   ├── lib/                # 工具库（types.ts、admin-auth.ts 鉴权、plan-telemetry.ts 用量与成本、llm-call.ts 统一模型调用层）
│   ├── storage/database/   # Supabase 数据层（schema.ts 表定义、supabase-client.ts 客户端）
│   └── server.ts           # 自定义服务端入口
├── next.config.ts          # Next.js 配置
├── package.json            # 项目依赖管理
└── tsconfig.json           # TypeScript 配置
```

## 核心功能（旅迹 · 旅游规划助手）

- **信息收集**：首页表单收集目的地、出发日期、游玩天数、预算档位、同行人、旅行偏好、备注。
- **旅游规划**：`POST /api/plan` 四段式编排 —— ①`SearchClient` 检索目的地气温 + 当地美食/住宿参考；②用 `streamPlanChat` 让模型先输出 6-8 个具名地点清单（JSON：`{name,type}`，type 为 attraction/restaurant/hotel）；③`src/lib/place-links.ts` 为每个地点检索抖音 / 小红书链接（域名白名单 + 相关性打分 + 站内搜索页回退）；④把链接表注入上下文后流式生成 Markdown 方案（行程/酒店/餐厅及价格/预算/气温提醒）。
- **地点评星**：方案中每个具体地点（景点 / 餐厅 / 酒店）都带 1-5 星评分，格式 `★★★★☆ 4.3/5`，需与口碑人气对应且拉开差异。
- **平台链接（仅抖音 / 小红书）**：只允许 `douyin.com`/`iesdouyin.com` 与 `xiaohongshu.com`/`xhslink.com`，站内搜索页、作者主页、话题页等路径被过滤；命中具体内容时给内容链接，未命中时回退为该平台站内搜索页并标记 `douyinSearch`/`xiaohongshuSearch`，正文与前端卡片都必须提示「未检索到具体图文/视频，请自行核实」，禁止编造 URL 或其他平台。
- **气温提醒（表格化）**：两路检索（实况+穿衣指数 / 逐日预报）合并后，由 `src/lib/weather-report.ts` 的 `structureWeatherReport()` 交给模型整理成结构化 JSON（只允许使用文本中真实数字），输出 `current`（温度/天气/湿度/风力/AQI/日出日落/穿衣）、`daily`（最多 7 天逐日表格）、`tips`（规则化提醒：低温带厚外套、温差大洋葱式穿搭、降水带伞、雾霾口罩、晴天防晒）；解析失败回退原始文本。通过 SSE `weather` 事件推送，前端 `WeatherCard` 渲染为「当前天气大字 + 指标格 + 每日预报表格 + 穿衣提醒」。
- **流式协议**：SSE `text/event-stream`，事件类型 `weather` / `progress` / `places` / `notice` / `reset` / `delta` / `done` / `error`；前端用 `use-plan-stream` 的 fetch Reader 解析（`progress` 显示阶段文案、`places` 渲染平台链接核对卡），`react-markdown` 打字机渲染并对搜索页链接追加标注。

## 内部管理后台（/admin，用户端无任何入口）

- **鉴权**：单口令登录（`ADMIN_PASSWORD` 环境变量，未配置时使用内置初始口令），登录后签发 HMAC 签名 session（`HttpOnly; SameSite=Lax`，12h 有效），`src/lib/admin-auth.ts` 统一校验；未登录访问 `/admin` 重定向 `/admin/login`，后台接口返回 401。
- **导航结构**：左侧固定侧栏（`admin/admin-shell.tsx`）四分区——模型与调用（`/admin`）、用户数据分析（`/admin/analytics`）、成本与用量（`/admin/usage`）、测评集（`/admin/eval`）；`admin/(console)/layout.tsx` 统一做服务端会话校验。
- **模型调整**：`GET/PUT /api/admin/settings` 维护 `ai_models`（模型清单、每百万 token 单价、启用状态、流量占比）与 `admin_settings`（当前主模型、temperature）；`/api/plan` 每次生成前读取生效配置，读取失败自动回退默认模型，不影响主业务。
- **A/B 流量分流**：`ai_models.traffic_percent`（0~100）为某模型显式分配的流量占比；`src/lib/model-traffic.ts` 的 `resolveTrafficWeights()` 解析权重（主模型承接剩余比例，其他模型合计 ≥100% 时按比例归一化），`pickModelByTraffic()` 加权随机选模型；`loadActivePlanModel()` 每次请求按权重选一个模型，日志的 `model_id` 即实际使用模型，可直接在用量页对比 A/B 表现。前端模型表可编辑流量占比，并展示「当前生效权重」与「按输入预览」。
- **自定义模型（直连接入）**：管理员只填「接口地址 Base URL + API Key + 接口模型名（model）+ 显示名称 + 单价」，即可使用任意 **OpenAI 兼容协议**（`POST {baseUrl}/chat/completions`，`stream=true`）的模型，无需平台开通。
  - 接口：`POST /api/admin/models` 接入（`provider='custom'`，`modelId` 自动生成为 `custom:<接口模型名>`）、`PUT /api/admin/models` 更新接入信息（`apiKey` 留空表示保持原值）、`DELETE /api/admin/models?modelId=` 删除（内置模型仅可停用不可删除；生效中的模型禁止删除）；`POST /api/admin/models/test` 用真实最小生成探测连通性（`invoke()` 在当前 SDK 有异常，勿用），返回真实平台/接口错误信息。
  - 字段：`ai_models.provider`(`platform`/`custom`)、`base_url`、`api_key`（仅服务端读取，接口只回 `hasApiKey` 布尔）、`api_model`。
  - 调用层：`src/lib/llm-call.ts` 的 `streamPlanChat()` 按 provider 分发——`platform` 走 SDK `LLMClient.stream()`，`custom` 走 `fetch` + SSE 解析（`data:` 帧、`choices[0].delta.content`、`stream_options.include_usage` 取真实 usage）；两者统一返回 `{ outputText, promptTokens, completionTokens, usageFromProvider }`。
  - 自定义接口未返回 usage 时按字符估算（`isEstimated=true`），成本仍按后台配置的单价计算。
- **模型目录初始化**：`src/lib/model-catalog.ts` 内置 10 个模型种子与 `ensureModelCatalog()`，生产库首次进入后台自动播种（幂等），避免依赖手工 SQL。
- **不可用自动回退**：`/api/plan` 若当前模型调用失败且未输出内容，自动下发 `notice` + `reset` 事件并改用默认模型重试一次；日志记录实际使用的模型与对应单价，前端 Hook 需处理 `reset`（清空已渲染内容）/`notice`（黄条提示）。
- **数据监测**：
  - `plan_query_logs` 记录每次查询（目的地/天数/预算/同行人/偏好/模型/真实 token 用量/成本/耗时/成功状态）。
  - `GET /api/admin/overview` 聚合：总查询数、总 token、总成本、今日指标、近 14 天趋势、热门目的地、预算档位分布、偏好分布、同行人分布（偏好 / 同行人为多选项，接口同时返回 `count` 与该类全部勾选次数的构成比 `percent`，前端以百分比 + 进度条展示）。
  - `GET /api/admin/logs` 明细分页查询。
  - `GET /api/admin/usage?range=week|month|quarter|all&modelId=all|<modelId>` 成本与用量统计：按模型分别返回回答数（查询数）、输入/输出/总 tokens、成本、成功率、平均耗时，附区间合计与每日趋势；仅统计 `source='user'`，测评流量不计入。
- **成本口径**：`cost = promptTokens/1e6 * inputPrice + completionTokens/1e6 * outputPrice`；token 优先取 `AIMessageChunk.usage_metadata` 真实值，缺失时按字符估算并标记 `isEstimated`。
- 后台页面仅通过直接访问 `/admin` 进入，首页及结果页不提供任何链接。

## 冒烟测评集（/admin/eval）

- **入口**：运营台侧栏「测评集」→ `/admin/eval`（同样受管理员会话保护，未登录跳转 `/admin/login`）。
- **用例定义**：`src/lib/eval-runner.ts` 的 `EVAL_CASES`（14 条，分三类：核心功能 6 条 / 内部后台 6 条 / 数据监测 2 条），全部**真实请求产品 HTTP 接口**，不使用 mock；生成类用例只真实生成 1 次（1 天 1 城，约 30s），其余用例复用其响应断言，整轮约 35s。
- **执行方式**：`POST /api/admin/eval/run` 创建批次后通过 `after()` 异步执行，立即返回 `runId`；前端每 2s 轮询 `GET /api/admin/eval/runs?runId=` 实时呈现进度。同一时间仅允许一个批次运行（并发返回 409）。
- **数据表**：`eval_runs`（批次汇总）、`eval_results`（用例明细，逐条写入，支持运行中查看进度）。
- **统计隔离**：测评请求带 `x-eval-source: 1`，`/api/plan` 写入日志时记为 `source='eval'`；`/api/admin/overview` 与 `/api/admin/logs` 均按 `source='user'` 过滤，测评流量不污染运营指标。
- **注意**：新增表/列如遇 PostgREST 报 `Could not find the table ... in the schema cache`，需执行 `NOTIFY pgrst, 'reload schema';` 刷新缓存。

## 排版与布局（防止横向滚动 / 重叠，改动前端必读）

用户明确要求「内容与界面要融洽、不能重叠、不能横向拉取才看得全」，以下为硬约束：

- **两列布局**：`src/app/page.tsx` 用 `lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)]`，两侧容器都必须带 `min-w-0`。Grid 的 `1fr` 默认 `min-width:auto`，遇到长 URL 会被撑破导致两列重叠。
- **Markdown 容器**：`.markdown-body` 必须保持 `max-width:100%`、`overflow-wrap:anywhere`、`word-break:break-word`，`.markdown-body * { max-width: 100% }`；卡片外层加 `min-w-0 overflow-hidden`。
- **正文链接格式**：`/api/plan` 的 system prompt 强制链接写成 `平台链接：[抖音](URL) ｜ [小红书](URL)`，**禁止裸 URL**（长编码地址会把版面撑爆）。前端 `trip-result.tsx` 的 `a` 渲染器按域名把抖音 / 小红书链接渲染成小标签（chip），其余链接保持正文样式。
- **搜索页标记必须透传**：`searchPlaceLinks()` 返回值必须保留 `douyinSearch` / `xiaohongshuSearch` 布尔字段（前端据此标注「搜索页·请自行核实」，`PlaceLinksCard` 据此统计真实命中数）。改动该函数时不允许再裁剪这些字段。
- **表格**：天气逐日预报表用 `table-fixed` + `<colgroup>` 百分比列宽 + 12px 字号，**不允许** `min-w-[420px]` / `overflow-x-auto`（窄屏会出现横向滚动条）。Markdown 内允许的表格最多 4 列。
- **文案层次**：正文标题与时段不使用 emoji，时段写成 `**上午**` 加粗小标题，日标题用 `### Day 1 · 主题`。
- **验证方式**：改动布局后在临时页面（跑完即删）用 headless chromium 测量 `documentElement.scrollWidth - clientWidth`、`markdown.scrollWidth - clientWidth`、`table.scrollWidth - 父容器 clientWidth` 必须全为 0，1440 / 768 / 500 三个宽度都要测。

## 移动端平台链接（抖音 / 小红书）

- **为什么要单独处理**：手机浏览器直接打开 `https://www.xiaohongshu.com/search_result?...` 常常返回「页面不见了」的 404（移动端 web 路由不接受搜索参数），抖音同理体验割裂。
- **跳转策略**：`src/lib/app-links.ts` 的 `resolveMobileTarget(url, ua)` 为纯函数（可单测），`openInPlatformApp(url)` 负责执行：
  - 桌面端返回 `null` / `false`，保持普通网页跳转（不接管）。
  - Android：`intent://...#Intent;scheme=<scheme>;package=<包名>;S.browser_fallback_url=<网页>;end`，未装 App 自动落到网页。
  - iOS：先 `location.href = scheme`，1.2s 内 `visibilityState` 仍为 visible 才回落网页（唤起成功时页面会切到后台，不会误跳）。
  - scheme：抖音 `snssdk1128://`（搜索 `search?keyword=`、视频 `aweme/detail/{id}`），小红书 `xhsdiscover://`（搜索 `search/result?keyword=`、笔记 `discovery/item/{id}`）；包名 `com.ss.android.ugc.aweme` / `com.xingin.xhs`。
- **接入点**：`trip-result.tsx` 的 markdown `a` 渲染器（抖音 / 小红书 chip）与 `place-links-card.tsx` 的按钮，`onClick` 中 `if (openInPlatformApp(href)) event.preventDefault()`。
- **站内搜索页 URL 不要加多余参数**：`buildPlatformSearchUrl()` 只保留 `keyword`（小红书曾带 `source=web_search_result_notes`，移动端会 404）。
- **UA 检测只能在客户端做**：不要把它用于 SSR 渲染分支，否则触发 hydration 不一致；统一放在点击回调里判断。



- 项目文件（如 app 目录、pages 目录、components 等）默认初始化到 `src/` 目录下。

## 包管理规范

**仅允许使用 pnpm** 作为包管理器，**严禁使用 npm 或 yarn**。
**常用命令**：
- 安装依赖：`pnpm add <package>`
- 安装开发依赖：`pnpm add -D <package>`
- 安装所有依赖：`pnpm install`
- 移除依赖：`pnpm remove <package>`

## 开发规范

### 编码规范

- 默认按 TypeScript `strict` 心智写代码；优先复用当前作用域已声明的变量、函数、类型和导入，禁止引用未声明标识符或拼错变量名。
- 禁止隐式 `any` 和 `as any`；函数参数、返回值、解构项、事件对象、`catch` 错误在使用前应有明确类型或先完成类型收窄，并清理未使用的变量和导入。

### next.config 配置规范

- 配置的路径不要写死绝对路径，必须使用 path.resolve(__dirname, ...)、import.meta.dirname 或 process.cwd() 动态拼接。

### Hydration 问题防范

1. 严禁在 JSX 渲染逻辑中直接使用 typeof window、Date.now()、Math.random() 等动态数据。**必须使用 'use client' 并配合 useEffect + useState 确保动态内容仅在客户端挂载后渲染**；同时严禁非法 HTML 嵌套（如 <p> 嵌套 <div>）。
2. **禁止使用 head 标签**，优先使用 metadata，详见文档：https://nextjs.org/docs/app/api-reference/functions/generate-metadata
   1. 三方 CSS、字体等资源可在 `globals.css` 中顶部通过 `@import` 引入或使用 next/font
   2. preload, preconnect, dns-prefetch 通过 ReactDOM 的 preload、preconnect、dns-prefetch 方法引入
   3. json-ld 可阅读 https://nextjs.org/docs/app/guides/json-ld

## UI 设计与组件规范 (UI & Styling Standards)

- 模板默认预装核心组件库 `shadcn/ui`，位于`src/components/ui/`目录下
- Next.js 项目**必须默认**采用 shadcn/ui 组件、风格和规范，**除非用户指定用其他的组件和规范。**
