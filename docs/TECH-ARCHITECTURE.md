# 🛠️ GoldRush 技术架构与工程手册（技术篇）

> **适用版本**：`v3.1.0`（2026-12）  
> **文档定位**：面向开发者与运维者，清晰讲透 GoldRush 的整体架构、模块职责、数据存储、单源同步机制、CLI 命令、Web 路由与日常运维。  
> **延伸导航**：[📖 总索引](./INDEX.md) · [🗺️ 图解手册](./DIAGRAMS.md) · [🧭 使用指南](./USER-GUIDE.md) · [🧠 原理篇](./PRINCIPLES.md) · [📜 版本篇](./VERSIONS.md)

---

## 一、系统长什么样？（一张图看懂全貌）

GoldRush 是一套**双形态本地系统**：一边是用 TypeScript 写的 **CLI 研判与回测引擎**，一边是零打包依赖的 **Node.js Web 报告与走势预测站**，两者共享同一份本地数据库（SQLite）和 Git 文本产物（`docs/`）。

```text
┌────────────────────────────────────────────────────────────────────────────┐
│                           外部数据源与推理引擎                              │
│  [零 AI 直连锚定] gold-api · 新浪 hq(伦敦/沪金/518880) · Yahoo · LBMA      │
│                   FRED(TIPS/10Y/2Y/CPI/汇率) · CFTC COT · 东财新闻(GLD/PBOC)│
│  [联网搜索(可选)] Tavily API（带 SQLite 5 分钟缓存，未配时优雅降级）         │
│  [LLM 推理(可选)] opencode CLI（单并发串行 + 超时重试；离线时零 AI 量化保底）│
└──────────────────────────────┬─────────────────────────────┬───────────────┘
                               │                             │
                               ▼                             ▼
┌─────────────────────────────────────────┐ ┌────────────────────────────────┐
│       CLI 引擎（src/ · TS ESM）         │ │   Web 报告站（server.cjs）    │
│  入口：src/index.ts（16 个子命令）       │ │   默认端口 :3000（零前端打包）  │
│  · agents/     采集/验证/四维/反驳/编排  │ │  web/routes/ 三大路由域：       │
│  · data/       多源瀑布抓取与锚定探针    │ │   ├─ docs-routes.cjs (/, *.md) │
│  · indicators/ 11 因子量化 + 五专指标    │ │   ├─ forecast-routes.cjs       │
│  · utils/      门禁/双分/仓位/FHS/校准   │ │   └─ reliability-routes.cjs    │
│                                         │ │  web/*.cjs（含 23 份自动镜像）  │
└──────────────────────┬──────────────────┘ └───────────────┬────────────────┘
                       │         scripts/sync-web-cjs.mjs    │
                       │       (自动单源编译 + 断链静态审计)  │
                       ▼                                     ▼
┌────────────────────────────────────────────────────────────────────────────┐
│                           双写持久化与文件契约层                            │
│  1. SQLite（./data/goldrush.db，WAL 模式，6 张表，自动幂等迁移）             │
│  2. docs/ 可读与机器契约产物：                                               │
│     · goldrush-analysis-YYYY-MM-DD.md + .meta.json（日报 + Sidecar 契约）   │
│     · goldrush-stats-latest.json（近 90 天短/中期命中率与分桶）              │
│     · market-data/gold-daily-5y.jsonl + gold-monthly-25y.jsonl（行情底座）  │
│     · market-data/forecast-snapshots.jsonl（只追加不篡改封板账本）           │
│     · market-data/feedback-ledger.jsonl（自学习参数调整与药效台账）          │
└────────────────────────────────────────────────────────────────────────────┘
```

```mermaid
flowchart TB
    classDef ext fill:#eef2ff,stroke:#4f46e5,color:#1e1b4b
    classDef cli fill:#ecfdf5,stroke:#059669,color:#064e3b
    classDef web fill:#fffbeb,stroke:#d97706,color:#78350f
    classDef sync fill:#f3e8ff,stroke:#7c3aed,color:#3b0764
    classDef store fill:#f1f5f9,stroke:#475569,color:#0f172a

    EXT["外部数据源与引擎<br/>直连锚定(gold-api/新浪/Yahoo/LBMA/FRED/CFTC/东财) · Tavily · opencode CLI"]:::ext
    CLI["CLI 引擎（src/ · 159 TS ESM）<br/>src/index.ts(16命令) · agents · data · indicators · utils"]:::cli
    SYNC["单源同步桥 scripts/sync-web-cjs.mjs<br/>23 份 TS→CJS 自动镜像 + require() 断链审计"]:::sync
    WEB["Web 报告与预测站（server.cjs :3000 · 45 CJS）<br/>routes(docs/forecast/reliability) · forecast-engine · market-sync"]:::web
    STORE[("双写持久化层<br/>SQLite(6表 WAL) + docs/(.md/.meta.json/stats/5Y日线/26年月线/封板账本)")]:::store

    EXT --> CLI & WEB
    CLI -. "npm run sync:web" .-> SYNC -. "镜像同步" .-> WEB
    CLI --> STORE
    WEB <--> STORE
```

> 完整 9 张全景矢量图（含四层职责图、全仓模块依赖图、核心主链路导读图与金融原理图）见 **[🗺️ 全景图解手册（DIAGRAMS.md）](./DIAGRAMS.md)**。

### 为什么坚持「四层架构」？

全仓所有业务模块严格按 **`Signals → Gates → Portfolio → Explain`** 归位，职责绝不串线：

| 层级 | 通俗职责 | 核心代码目录 / 模块 |
|------|---------|-------------------|
| **Signals（信号层）** | 只负责采集客观数据与计算信号（价格、宏观、主力、11 因子量化、八维评分、FHS 概率路径） | `src/data/*`, `src/indicators/*`, `src/utils/eight-dimensions.ts`, `web/forecast-engine.cjs` |
| **Gates（门禁层）** | 只负责“拦住烂数据与伪信号”（红/黄/绿数据质量门禁、双分冲突判定、消息防钓鱼、SNR 弃权、低波跳过） | `src/utils/data-quality-gate.ts`, `src/utils/dual-score.ts`, `src/utils/news-veracity.ts`, `src/utils/prob-calibration.ts` |
| **Portfolio（仓位层）** | 只负责把信号翻译成可执行动作（相对计划仓 0–100%、波动缩放、回撤刹车、单日 ±10% 平滑、统一文案） | `src/utils/position-recommend.ts`, `src/utils/plain-advice.ts`, `src/utils/paper-equity.ts` |
| **Explain（解释与审计层）** | 只负责讲人话与自我验真（强制反驳、30 秒决策卡、通胀双刃剑拆解、系统可靠性体检、封板对账与周度反思） | `src/agents/rebuttal.ts`, `src/utils/report-md.ts`, `src/utils/plain-forecast-explain.ts`, `src/utils/system-reliability.ts` |

---

## 二、目录结构与规模一览（v3.1.0）

```text
goldrush/
├── src/                        # CLI 与核心计算引擎（159 个 TypeScript ESM 文件）
│   ├── index.ts                # Commander CLI 总入口（16 个命令 + 无参仪表盘）
│   ├── commands/               # 子命令编排（含 analysis 拆分模块与 probe/forecast/sync-market）
│   ├── agents/                 # 8 个模块（BaseAgent、LLM 后端、采集、验证、四维、反驳、编排）
│   ├── data/                   # 11 个外部数据源直连瀑布、PriceProvider 与搜索路由
│   ├── db/                     # 8 个 SQLite 初始化与 Repository
│   ├── indicators/             # 12 个纯本地技术指标、主力资金与五专/量化引擎
│   ├── schemas/                # Zod 校验与零值防线（禁止把 0 当有效金价）
│   ├── types/                  # 全局 TypeScript 类型定义
│   └── utils/                  # 纯函数算法、门禁、仓位、FHS、自动纠偏、可靠性与报告生成
├── server.cjs                  # Web HTTP 服务主入口（:3000），委托三大路由模块
├── web/                        # 45 个 CommonJS 模块（零前端构建，直接 node 启动）
│   ├── routes/                 # 3 个拆分的路由域（docs / forecast / reliability）
│   ├── forecast-*.cjs          # 走势预测引擎（5/20/60D + 1/2/5Y）、成绩单与页面渲染
│   ├── market-sync.cjs         # 5 年日线 + 26 年月线多源增量同步（含 30min 后台调度）
│   └── *.cjs                   # 其中 23 个由 scripts/sync-web-cjs.mjs 自动镜像生成
├── scripts/                    # 运维与工程自动化脚本
│   ├── sync-web-cjs.mjs        # TS → CJS 单源同步 + 本地 require() 断链静态检查
│   ├── daily-analysis.sh       # 每日定时综合分析 + 主力日报 + AI 封板 + 周日反思
│   ├── daily-seal.sh           # 每日独立零 LLM 收盘封板守护脚本（2–5 秒跑完）
│   └── backfill-meta.mjs       # 历史日报 .meta.json sidecar 回填脚本
├── docs/                       # 项目文档 + 135 份历史日报(.md/.meta.json) + market-data/
├── test/                       # 85 个 Vitest 自动化测试文件（612 条用例，含 4 套 LLM 回归 Fixture）
├── goldrush.config.json        # 单一运行时配置（model / search / database / calibration / alerts）
├── tsconfig.json               # 生产构建配置（仅编译 src/ → dist/）
└── tsconfig.test.json          # 测试类型校验配置（同时校验 src/ + test/，防 fixture 漂移）
```

### 核心主链路代码导读图（从入口一路跟到落盘）

```mermaid
flowchart LR
    classDef cli fill:#ecfdf5,stroke:#059669,color:#064e3b
    classDef web fill:#fffbeb,stroke:#d97706,color:#78350f
    classDef gate fill:#fef2f2,stroke:#dc2626,color:#7f1d1d
    classDef out fill:#eef2ff,stroke:#4f46e5,color:#1e1b4b

    subgraph A["CLI 日报主线（goldrush analysis --md）"]
        A1["commands/analysis.ts"]:::cli --> A2["data/price-provider<br/>+ live-anchors"]:::cli
        A2 --> A3["agents/data-collector<br/>→ validator"]:::cli
        A3 --> A4["indicators/quant-score<br/>+ agents(4维+反驳)"]:::cli
        A4 --> A5["commands/analysis-overlays<br/>(门禁·双分·仓位·可信度)"]:::gate
        A5 --> A6["analysis-md-export<br/>+ ReportsRepo.updateFinal"]:::out
    end

    subgraph B["Web 预测主线（GET /forecast）"]
        B1["routes/forecast-routes.cjs"]:::web --> B2["market-sync.cjs<br/>→ forecast-data.cjs"]:::web
        B2 --> B3["forecast-engine(5/20/60D)<br/>+ forecast-longterm(1/2/5Y)"]:::web
        B3 --> B4["fhs-math + auto-calibration<br/>+ prob-calibration（镜像）"]:::gate
        B4 --> B5["forecast-scorecard<br/>+ plain-forecast-explain<br/>→ forecast-page.cjs"]:::out
    end
```

> 更多按目标切入的「5 条源码速读路线」与全仓模块依赖图，请见 [🗺️ 图解手册 §二（代码导读图）](./DIAGRAMS.md#二代码导读图)。

---

## 三、关键工程设计（避坑必读）

### 1. 为什么 `src/`（ESM）与 `web/`（CJS）并存？怎么防两边漂移？

- `src/` 是标准 TypeScript ESM，服务 CLI 研判与离线回测；
- `server.cjs` + `web/` 是零构建依赖的纯 Node CommonJS，部署在服务器上无需前端打包即可直接 `node server.cjs` 启动。
- **防漂移机制**：23 个核心纯函数模块（`decision-thresholds`、`fhs-math`、`auto-calibration`、`prob-calibration`、`system-reliability`、`plain-forecast-explain`、`stale-thresholds`、`stale-fields` 等）**只在 `src/utils/*.ts` 修改**，运行 `npm run sync:web` 用 TypeScript Compiler API 自动生成 `web/*.cjs`。
- **防启动崩坏（v3.1 E1）**：`npm run sync:web:check` 不仅检查 23 份镜像是否与 TS 一致，还会静态扫描 `web/` 与 `web/routes/` 下所有相对路径 `require('./*.cjs')`，确保零缺失模块；同时通过 `stale-thresholds.ts` 彻底解除了 `stale-fields` 与 `data-quality-gate` 的循环依赖。

### 2. 数据采集的“先锚定、后搜索”与零值防线

- **先锚定**：`DataCollectorAgent` 与 `PriceProvider` 先零 LLM 直连 `gold-api`、新浪 `hf_GC` / `gds_AU9999` / `sh518880`、Yahoo、LBMA、FRED 建立价格骨架。
- **再补全与对账**：再用 Tavily + LLM 补齐新闻与缺失字段；若 LLM 抽出的价格与直连锚定偏差 `> 3%`，**强制以锚定价为准**，原值写入 `altPrices` 留痕审计。
- **零值防线**：入库过滤（`saveSnapshot` / `GoldPricesRepo.upsert`）、读库净化（`mapRow` 将历史 `0` 映射为 `null`）、前向填充跳过 `≤ 0`（`price-series.ts`），彻底杜绝“金价变 0 导致偏离 MA20 -100%”的假信号。
- **宏观观测日如实落库**：FRED 抓到的 TIPS/10Y 必须保留其真实观测日，禁止写成 `new Date()` 伪造新鲜度。

### 3. LLM 单并发串行 + 零 AI 量化保底（v3.1）

- **刻意单并发（`concurrency = 1`）**：`BaseAgent` 通过 `opencode run` + `stdin` 传 Prompt，自带超时退避重试（120s）与 4 级 JSON 自愈解析，避免生产机高并发拖垮上游网关。
- **零 LLM 不断更（`--quant-fallback`）**：在 `analysis` 调用 LLM 之前，系统已先算好纯本地 11 因子量化分与中期慢变量；若 `opencode` 不可达或 AI 维度超时 ≥ 2 个，自动切换 `quant_fallback` 模式产出完整日报、`.meta.json` 并落库，绝不出现“LLM 挂了日报断更 26 天 + 丢量化分”的事故。
- **落库回写时序**：`orchestrator` 在 LLM 合成后先 `insert` 拿到 `reportRowId`，后续装配的长期/中期展望、仓位推荐、门禁覆盖在流程末尾通过 `ReportsRepo.updateFinal()` 回写完整 JSON。

### 4. 单一事实来源（SSOT）铁律

修改阈值、口径或公式时，只能改动唯一权威文件，严禁在多处硬编码：

| 规则主题 | 唯一权威文件 |
|---------|-------------|
| 方向阈值（≥58 偏多 / ≤42 偏空）、持平死区（±0.1%）、Wilson 95% CI | `src/utils/decision-thresholds.ts` |
| 前瞻收益窗口（命中率与因子 IC 统一口径） | `src/utils/forward-return.ts` |
| 数据新鲜度阈值（伦敦金 48h/96h、可选字段 7d） | `src/utils/stale-thresholds.ts` |
| 红/黄/绿数据质量门禁 | `src/utils/data-quality-gate.ts` |
| 仓位映射、风控刹车与单日 ±10% 平滑 | `src/utils/position-recommend.ts` |
| 统一操作建议文案（CLI / MD / Web 同口径） | `src/utils/plain-advice.ts` |
| 八维正交权重与指标独占表 | `src/utils/eight-dimensions.ts` |
| 对数 FHS、体制收缩漂移与几何峰谷回撤 | `src/utils/fhs-math.ts` |
| 系统可靠性五维评分阈值 | `src/utils/system-reliability-thresholds.ts` |

---

## 四、CLI 命令与 Web 接口速查

### 1. CLI 全部 16 个子命令（`src/index.ts`）

| 分类 | 命令 | 是否需 LLM | 作用说明 |
|------|------|-----------|---------|
| **日常速览** | `goldrush`（无参） | 否 | 终端仪表盘：最新金价、研判、主力、仓位与命中率 |
| **核心分析** | `goldrush analysis [--md] [--smart] [--detail]` | 可选（默认保底） | 完整综合研判流水线，产出 MD + `.meta.json` + 统计刷新 |
| | `goldrush price [--detail]` | 优先直连 | 实时金价速查并写入 SQLite |
| | `goldrush fund` | 是 | 支付宝/场内黄金基金费率、溢价与定投对比 |
| **纯本地分析** | `goldrush flow [--init] [--md]` | 否 | CFTC 持仓 + GLD 吨数 + PBOC 储备主力评分与背离检测 |
| | `goldrush outlook [--md]` | 否 | 按最新报告重算 1/3/5 年长期配置档位 |
| | `goldrush path [--date YYYY-MM-DD]` | 否 | 本地概率路径扇形 SVG |
| | `goldrush diff <dateA> <dateB>` | 否 | 对比两日报告评分、维度与情景变化 |
| | `goldrush digest [--days 7] [--md]` | 否 | 周期摘要（含实盘涨跌 vs 期初立场复盘） |
| **校准与验真** | `goldrush calibrate [--tearsheet] [--ic] [--walk-forward] [--brier] [--crps] [--news-audit]` | 否 | 全套回测校准（纸面权益、因子 IC、样本外偏移、Brier、CRPS、防钓鱼审计） |
| | `goldrush reflect [--days 14] [--md] [--refresh-stats]` | 否 | 周末预测错因反思，输出下周避坑提示并注入下次 Prompt |
| | `goldrush forecast [--seal --type ai\|close\|manual] [--audit]` | 否 | 走势预测不可篡改封板与双轨四维审计 |
| **数据与运维** | `goldrush sync-market [--full] [--check]` | 否 | 同步 5 年日线 + 26 年月线并刷新本地统计（`--check` 仅对账不拉网） |
| | `goldrush probe [--anchors]` | 否 | 零 LLM 直连锚定源连通性探针 |
| | `goldrush snapshot` / `init-history` / `history` | 否 / 外网 | 手动存快照、历史金价回填与本地 SQLite 查询 |
| | `goldrush notify [--test] [--daily]` | 否 | Webhook 通知（含日报状态、封板进度与可靠性摘要） |

### 2. Web 页面与 HTTP API（`server.cjs` + `web/routes/`）

| 路由 | 所属模块 | 说明 |
|------|---------|------|
| `GET /` | `docs-routes.cjs` | 首页：最新研判、三尺度横条、实盘主参考提示、统计卡与报告检索 |
| `GET /*.md` | `docs-routes.cjs` | 报告阅读器：30 秒决策卡、双打分条、概率扇形、智能折叠与安全消毒 |
| `GET /forecast` | `forecast-routes.cjs` | 多周期黄金走势预测台（5/20/60 日 + 1/2/5 年交互扇形、通胀拆解、成绩单） |
| `GET /api/forecast` · `/api/forecast/status` | `forecast-routes.cjs` | 预测 JSON 数据与行情同步状态 |
| `POST /api/forecast/refresh` · `/api/forecast/seal` | `forecast-routes.cjs` | 触发增量行情同步（30s 冷却）与手动封板（带同源校验） |
| `GET /reliability` · `GET /api/system-reliability` | `reliability-routes.cjs` | 系统可靠性五维体检页与实时监测 JSON |

---

## 五、数据持久化与自动化运维

### 1. SQLite 6 张核心表（`data/goldrush.db`，WAL 模式）

| 表名 | 主键 | 关键约束 |
|------|------|---------|
| `gold_prices` | `date` | 伦敦/上海金、ETF、DXY、10Y、TIPS；严禁写入 `0` 覆盖有效价格 |
| `fund_nav` | `(date, code)` | 追踪黄金基金净值、涨跌幅与场内溢价 |
| `analysis_reports` | `id` | 存 `overall_score`、`quant_score`、`mid_term_score` 与完整 `report_json` |
| `scenario_features` | `id` | 决策日宏观/主力特征向量 + 事后回填 5D/20D 真实收益 |
| `institutional_flows` | `date` | CFTC / GLD / PBOC；`upsert` 一律 `COALESCE`，防单源刷新清空其它列 |
| `search_cache` | `query_hash` | Tavily 搜索结果缓存（带过期时间戳） |

### 2. 生产机双脚本定时调度建议

- **每日综合研判（`scripts/daily-analysis.sh`）**：建议每日 `11:30` 运行 — 自动编译、`analysis --md --quant-fallback`、`flow --md`、`forecast --seal --type ai`、`notify --daily`，周日加跑 `digest --md` 与 `reflect --md`。
- **每日独立收盘封板（`scripts/daily-seal.sh`）**：建议每个交易日收盘后独立运行 — **纯本地零 LLM（2–5 秒）**，依次执行 `sync-market` → `forecast --seal --type close` → `forecast --audit` → `reflect --refresh-stats`，保证实盘封板与统计永不断档。

### 3. 开发与验证常用命令

```bash
npm run dev                  # 启动 Web 报告站（http://localhost:3000）
npm run cli -- history       # 开发模式直接跑 CLI（无需先 build）
npm run build                # 同步 23 份 Web 镜像 + 编译 TypeScript 到 dist/
npm run sync:web:check       # 校验 23 份镜像一致性 + 静态扫描 web/ 本地 require()
npm run lint                 # 严格类型检查（src/ + test/ 双配置）
npm test                     # 运行全部 85 个测试文件（612 条用例）
```

> 历史深度代码导读（v2.4 时期逐模块详解）仍保留在 [ARCHITECTURE-CODE-GUIDE.md](./ARCHITECTURE-CODE-GUIDE.md)，涉及最新数字与目录请以本文档为准。
