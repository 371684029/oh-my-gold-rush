# 🗺️ GoldRush 全景图解手册（架构图 · 代码导读图 · 金融原理图）

> **适用版本**：`v3.1.0`（2026-12）  
> **阅读说明**：本文在 [🛠️ 技术篇](./TECH-ARCHITECTURE.md)、[🧠 原理篇](./PRINCIPLES.md) 与 [历史代码导读](./ARCHITECTURE-CODE-GUIDE.md) 基础上，将全项目浓缩为 **3 大类共 9 张 Mermaid 架构/导读/原理图**（GitHub、VS Code、Cursor、Obsidian 均原生渲染矢量图）。  
> **延伸导航**：[📖 总索引](./INDEX.md) · [🧭 使用指南](./USER-GUIDE.md) · [🧠 原理篇](./PRINCIPLES.md) · [🛠️ 技术篇](./TECH-ARCHITECTURE.md) · [📜 版本篇](./VERSIONS.md)

---

## 目录

- **一、项目架构图**
  - [图 1-1：系统全局技术架构图（双形态引擎 + 单源同步 + 持久化）](#图-1-1系统全局技术架构图)
  - [图 1-2：四层业务职责架构图（Signals → Gates → Portfolio → Explain）](#图-1-2四层业务职责架构图)
- **二、代码导读图**
  - [图 2-1：全仓目录与模块依赖地图（v3.1.0）](#图-2-1全仓目录与模块依赖地图)
  - [图 2-2：核心主链路调用导读图（`analysis --md` 研判线 + `/forecast` 预测线）](#图-2-2核心主链路调用导读图)
  - [图 2-3：按需求直达 —— 5 条源码快速阅读路线](#图-2-3按需求直达--5-条源码快速阅读路线)
- **三、金融原理图**
  - [图 3-1：通胀「双刃剑」与实际利率（TIPS）金价传导图](#图-3-1通胀双刃剑与实际利率tips金价传导图)
  - [图 3-2：双打分 + 八维正交 + 三时间尺度决策原理图](#图-3-2双打分--八维正交--三时间尺度决策原理图)
  - [图 3-3：消息面四道防线与跨市场「防钓鱼证伪」原理图](#图-3-3消息面四道防线与跨市场防钓鱼证伪原理图)
  - [图 3-4：零前视对数 FHS 概率预测与在线自愈纠偏原理图](#图-3-4零前视对数-fhs-概率预测与在线自愈纠偏原理图)
  - [图 3-5：四重仓位风控护栏与系统自证闭环图](#图-3-5四重仓位风控护栏与系统自证闭环图)

---

## 一、项目架构图

### 图 1-1：系统全局技术架构图

GoldRush 是**「CLI 研判回测引擎（TypeScript ESM）」+「零构建 Web 报告与预测站（Node CommonJS）」**双形态本地系统，中间由 `sync-web-cjs.mjs` 单源同步桥锁定 23 份纯函数镜像，底层共享 SQLite 与 `docs/` 文件契约。

```mermaid
flowchart TB
    classDef ext fill:#eef2ff,stroke:#4f46e5,color:#1e1b4b
    classDef cli fill:#ecfdf5,stroke:#059669,color:#064e3b
    classDef web fill:#fffbeb,stroke:#d97706,color:#78350f
    classDef sync fill:#f3e8ff,stroke:#7c3aed,color:#3b0764
    classDef store fill:#f1f5f9,stroke:#475569,color:#0f172a
    classDef ops fill:#fef2f2,stroke:#dc2626,color:#7f1d1d

    subgraph EXT["1. 外部数据源与推理引擎（先直连锚定 · 后搜索推理）"]
        E1["零 AI 直连锚定源<br/>gold-api · 新浪 hq(伦敦/沪金/518880)<br/>Yahoo · LBMA · FRED · CFTC · 东财新闻"]:::ext
        E2["联网金融搜索（可选）<br/>Tavily API + 5 分钟缓存<br/>未配置时优雅降级"]:::ext
        E3["LLM 推理引擎（可选）<br/>opencode CLI 单并发串行<br/>超时退避 + 离线零 AI 保底"]:::ext
    end

    subgraph CLI["2A. CLI 研判与回测引擎（src/ · 159 TS ESM）"]
        C1["src/index.ts<br/>Commander 总入口（16 子命令 + 仪表盘）"]:::cli
        C2["agents/ 多 Agent 流水线<br/>采集 → 验证 → 四维 → 反驳 → 编排"]:::cli
        C3["data/ + indicators/<br/>多源瀑布 · 11 因子量化 · 五专指标"]:::cli
        C4["utils/ 决策与风控核心<br/>门禁 · 双打分 · 仓位 · FHS · 回测校准"]:::cli
        C1 --> C2 & C3
        C2 --> C4
        C3 --> C4
    end

    SYNC["单源同步桥 scripts/sync-web-cjs.mjs<br/>TS → 23 份 web/*.cjs 自动镜像<br/>+ 相对 require() 断链静态审计"]:::sync

    subgraph WEB["2B. Web 报告与走势预测站（server.cjs :3000 · 45 CJS）"]
        W1["web/routes/docs-routes.cjs<br/>GET / · GET /*.md（30 秒卡 + 折叠阅读）"]:::web
        W2["web/routes/forecast-routes.cjs<br/>GET /forecast · /api/forecast*（多周期预测）"]:::web
        W3["web/routes/reliability-routes.cjs<br/>GET /reliability · /api/system-reliability"]:::web
        W4["Web 本地计算与同步引擎<br/>market-sync · forecast-engine · forecast-longterm"]:::web
        W2 --> W4
    end

    subgraph STORE["3. 双写持久化与 Git 文件契约层"]
        S1[("SQLite ./data/goldrush.db（WAL · 6 表）<br/>gold_prices · fund_nav · analysis_reports<br/>scenario_features · institutional_flows · search_cache")]:::store
        S2["docs/ 日报与统计契约（入库 Git）<br/>goldrush-analysis-YYYY-MM-DD.md + .meta.json<br/>goldrush-stats-latest.json · reflect-latest.md"]:::store
        S3["docs/market-data/ 行情与审计账本（入库 Git）<br/>gold-daily-5y.jsonl · gold-monthly-25y.jsonl<br/>forecast-snapshots.jsonl · feedback-ledger.jsonl"]:::store
    end

    subgraph OPS["4. 自动化双脚本运维守护（Cron）"]
        O1["scripts/daily-analysis.sh（每日 11:30）<br/>build → analysis(--quant-fallback) → flow → ai封板 → notify"]:::ops
        O2["scripts/daily-seal.sh（每交易日收盘 · 2-5 秒零 AI）<br/>sync-market → close封板 → forecast --audit → 刷新统计"]:::ops
    end

    E1 --> C3 & W4
    E2 --> C2
    E3 --> C2
    C4 -. "npm run sync:web" .-> SYNC -. "生成并校验" .-> W4 & W1 & W3
    C4 --> S1 & S2 & S3
    W4 --> S3
    S2 --> W1 & W3
    S3 --> W2 & W3
    O1 --> C1
    O2 --> C1
```

---

### 图 1-2：四层业务职责架构图

全仓所有业务模块严格按 **`Signals → Gates → Portfolio → Explain`** 归位，任何新功能必须先明确落在哪一层，严禁跨层串线。

```mermaid
flowchart LR
    classDef sig fill:#dbeafe,stroke:#2563eb,color:#1e3a8a
    classDef gate fill:#fef3c7,stroke:#d97706,color:#78350f
    classDef port fill:#dcfce7,stroke:#16a34a,color:#14532d
    classDef exp fill:#f3e8ff,stroke:#9333ea,color:#3b0764

    subgraph L1["Layer 1 · Signals 信号层（只采集客观事实与算信号）"]
        S1["价格与宏观锚定<br/>live-anchors · price-provider"]:::sig
        S2["11 因子量化 & 主力<br/>quant-score · flow-signal"]:::sig
        S3["八维正交 & 三尺度<br/>eight-dimensions · mid/long-term"]:::sig
        S4["FHS 概率路径引擎<br/>fhs-math · forecast-engine"]:::sig
    end

    subgraph L2["Layer 2 · Gates 门禁层（只负责拦住烂数据与伪信号）"]
        G1["红/黄/绿数据质量门禁<br/>data-quality-gate · stale-fields"]:::gate
        G2["双打分冲突裁决<br/>dual-score（|Δ|>15 或反向）"]:::gate
        G3["消息真伪四道防线<br/>news-veracity（剔除 bait_trap）"]:::gate
        G4["SNR 中性弃权 & 药效熔断<br/>prob-calibration · auto-calibration"]:::gate
    end

    subgraph L3["Layer 3 · Portfolio 仓位层（把信号翻译成风控后动作）"]
        P1["相对计划黄金仓 0–100%<br/>position-recommend（底仓+波段）"]:::port
        P2["波动缩放 + 回撤刹车 + ±10% 平滑<br/>+ 红档≤35% / 冲突≤50% 封顶"]:::port
        P3["全端统一操作建议文案<br/>plain-advice（CLI/MD/Web 一致）"]:::port
    end

    subgraph L4["Layer 4 · Explain 解释与审计层（讲人话 + 自我验真）"]
        X1["强制反驳 & 30 秒决策卡<br/>rebuttal · report-plain-digest"]:::exp
        X2["通胀双刃剑 & 白话预测解读<br/>plain-forecast-explain"]:::exp
        X3["纸面权益 / IC / Walk-Forward<br/>paper-equity · factor-ic · walk-forward"]:::exp
        X4["封板账本 & 100 分可靠性体检<br/>forecast-ledger · system-reliability"]:::exp
    end

    L1 --> L2 --> L3 --> L4
    X4 -. "周日反思 + 在线自校准 + 熔断回滚" .-> L2
    X3 -. "校准偏移上下文（样本外验真）" .-> L1
```

---

## 二、代码导读图

### 图 2-1：全仓目录与模块依赖地图

这张图帮你快速定位 `v3.1.0` 全仓 **159 个 `src/` TS 模块 + 45 个 `web/` CJS 模块 + 85 个 `test/` 测试文件**之间的调用方向与单源边界。

```mermaid
flowchart TB
    classDef entry fill:#1e293b,stroke:#0f172a,color:#f8fafc
    classDef mod fill:#f8fafc,stroke:#64748b,color:#0f172a
    classDef core fill:#ecfdf5,stroke:#059669,color:#064e3b
    classDef webmod fill:#fffbeb,stroke:#d97706,color:#78350f
    classDef ssot fill:#ede9fe,stroke:#7c3aed,color:#3b0764

    CLI_ENTRY["src/index.ts<br/>Commander CLI 入口（16 命令 + 无参仪表盘）"]:::entry
    WEB_ENTRY["server.cjs<br/>HTTP 服务入口（端口 :3000 · 零打包）"]:::entry

    subgraph SRC_CMD["src/commands/（21 文件 · 子命令编排层）"]
        CMD_A["核心研判：analysis.ts + 4 个拆分模块<br/>(overlays / smart / console / md-export)"]:::mod
        CMD_B["行情与主力：price · flow · fund · probe · sync-market"]:::mod
        CMD_C["校准与预测：calibrate · reflect · forecast · outlook · path"]:::mod
        CMD_D["查询与通知：dashboard · history · diff · digest · notify"]:::mod
    end

    subgraph SRC_CORE["src/ 核心领域层"]
        AG["src/agents/（8 文件）<br/>base · llm-backend · data-collector · validator<br/>analysis-agents · rebuttal · orchestrator"]:::core
        DT["src/data/（11 文件）<br/>price-provider · live-anchors · yahoo-live/history<br/>cftc · etf · pboc · eastmoney · tavily · search-router"]:::core
        IND["src/indicators/（12 文件）<br/>ma · rsi · macd · bollinger · percentile<br/>flow-signal · quant-score · 五专指标(4)"]:::core
        DB["src/db/（8 文件）+ src/schemas/（2）<br/>SQLite 6 表 Repo · Zod 校验 · 零值防线"]:::core
        UT["src/utils/（SSOT 纯函数算法库）<br/>decision-thresholds · stale-thresholds · data-quality-gate<br/>dual-score · position-recommend · fhs-math · auto-calibration<br/>eight-dimensions · news-veracity · system-reliability 等"]:::ssot
    end

    subgraph WEB_DIR["web/（45 文件 · Node CommonJS）"]
        WR["web/routes/（3 路由域）<br/>docs-routes · forecast-routes · reliability-routes"]:::webmod
        WE["web/ 预测与同步引擎<br/>market-sync · forecast-data · forecast-engine<br/>forecast-longterm · forecast-scorecard · forecast-page"]:::webmod
        WM["23 份自动生成镜像（只改 src/utils/*.ts）<br/>fhs-math · auto-calibration · prob-calibration<br/>system-reliability · plain-forecast-explain · stale-* 等"]:::ssot
    end

    CLI_ENTRY --> CMD_A & CMD_B & CMD_C & CMD_D
    CMD_A --> AG & IND & UT & DB
    CMD_B --> DT & IND & DB
    CMD_C --> UT & DB
    AG --> DT & UT
    IND --> UT
    UT -. "scripts/sync-web-cjs.mjs<br/>自动编译 + 断链审计" .-> WM

    WEB_ENTRY --> WR
    WR --> WE & WM
    WE --> WM
```

---

### 图 2-2：核心主链路调用导读图

读代码最有效的方式是顺着**两条核心业务主线**从入口跟到落盘：左线是每日 `goldrush analysis --md` 研判链路，右线是 Web 端 `/forecast` 多周期概率预测链路。

```mermaid
flowchart TB
    classDef stepA fill:#ecfdf5,stroke:#059669,color:#064e3b
    classDef stepB fill:#fffbeb,stroke:#d97706,color:#78350f
    classDef gate fill:#fef2f2,stroke:#dc2626,color:#7f1d1d
    classDef out fill:#eef2ff,stroke:#4f46e5,color:#1e1b4b

    subgraph LINE1["主线 A：每日综合研判（goldrush analysis --md）"]
        A0["1. 入口编排<br/>src/commands/analysis.ts"]:::stepA
        A1["2. 补齐历史 & 主力 & 直连锚定<br/>yahoo-gold-history · ensure-flows<br/>price-provider · live-anchors"]:::stepA
        A2["3. 采集与多源验证<br/>data-collector.ts → validator.ts<br/>（偏差>3% 强制锚定优先 + snippet 对账）"]:::stepA
        A3["4. 预先纯本地算分（零 AI 保底基线）<br/>quant-score.ts(11因子) · mid-term-outlook.ts<br/>eight-dimensions.ts · news-veracity.ts"]:::stepA
        A4{"5. 模式判定<br/>--smart 低波跳过?<br/>或 LLM 离线降级?"}:::gate
        A5["6A. 全量 AI 链路<br/>analysis-agents(4维) → rebuttal(强制反驳)<br/>→ orchestrator(注入校准与反思合成)"]:::stepA
        A6["6B. 零 AI 保底 / Smart 复用<br/>quant_fallback 或 analysis-smart.ts<br/>（保证日报与量化分永不断更）"]:::stepA
        A7["7. 门禁 · 仓位 · 可信度叠加<br/>analysis-overlays.ts：<br/>data-quality-gate → dual-score →<br/>position-recommend → reliability-card"]:::gate
        A8["8. 单一写出 & 落库回写<br/>analysis-md-export.ts 写 .md + .meta.json<br/>ReportsRepo.updateFinal() + 刷新 stats JSON"]:::out

        A0 --> A1 --> A2 --> A3 --> A4
        A4 -- "正常全量" --> A5 --> A7
        A4 -- "低波 / 离线" --> A6 --> A7
        A7 --> A8
    end

    subgraph LINE2["主线 B：Web 多周期走势预测（GET /forecast）"]
        B0["1. 路由入口<br/>server.cjs → web/routes/forecast-routes.cjs"]:::stepB
        B1["2. 行情底座增量同步（30m 后台 / 手动刷新）<br/>web/market-sync.cjs → 写 5Y日线 + 26年月线"]:::stepB
        B2["3. 数据融合与特征构建<br/>web/forecast-data.cjs<br/>（融合日线/月线 + 最新 .meta.json + 宏观特征）"]:::stepB
        B3["4. 双引擎路径推演（零前视）<br/>短中 5/20/60D：web/forecast-engine.cjs<br/>长期 1/2/5Y：web/forecast-longterm.cjs"]:::stepB
        B4["5. 数学核与自愈纠偏（TS 单源镜像）<br/>fhs-math.cjs · regime-kernel.cjs<br/>auto-calibration.cjs · prob-calibration.cjs"]:::stepB
        B5["6. 成绩单对账与白话解释<br/>forecast-scorecard.cjs · forecast-ledger.cjs<br/>plain-forecast-explain.cjs（含通胀双刃剑）"]:::stepB
        B6["7. 页面渲染 / API 返回<br/>web/forecast-page.cjs（交互扇形 SVG）<br/>+ system-reliability.cjs 同步体检分"]:::out

        B0 --> B1 --> B2 --> B3 --> B4 --> B5 --> B6
    end
```

---

### 图 2-3：按需求直达 —— 5 条源码快速阅读路线

如果你只需要修改或排查某一类问题，不必通读 159 个文件，按下面路线精准切入即可：

| 你想搞懂 / 修改什么 | 推荐阅读顺序（按先后读 3–5 个文件即可上手） |
|-------------------|------------------------------------------|
| **1. 行情源、抓价异常与零值防线** | `src/data/live-anchors.ts` → `src/data/price-provider.ts` → `src/schemas/market.ts` → `src/utils/stale-thresholds.ts` → `src/utils/data-quality-gate.ts` |
| **2. 打分体系（量化 / 八维 / 双打分）** | `src/utils/decision-thresholds.ts` → `src/indicators/quant-score.ts` → `src/utils/eight-dimensions.ts` → `src/utils/dual-score.ts` → `src/utils/mid-term-outlook.ts` |
| **3. 仓位风控与统一操作文案** | `src/utils/position-recommend.ts` → `src/utils/plain-advice.ts` → `src/utils/reliability-card.ts` → `src/commands/analysis-overlays.ts` |
| **4. 走势预测图（FHS / 去漂移 / 纠偏）** | `src/utils/fhs-math.ts` → `src/utils/auto-calibration.ts` → `src/utils/prob-calibration.ts` → `web/forecast-engine.cjs` → `src/utils/plain-forecast-explain.ts` |
| **5. 回测验真与系统可靠性体检** | `src/utils/forward-return.ts` → `src/utils/prediction-track.ts` → `src/utils/paper-equity.ts` → `src/utils/system-reliability-thresholds.ts` → `src/utils/system-reliability.ts` |

> **改完 `src/utils/*.ts` 后必做两步**：执行 `npm run sync:web` 同步 23 份 Web CJS 镜像，再执行 `npm run sync:web:check && npm run lint && npm test` 验收。

---

## 三、金融原理图

### 图 3-1：通胀「双刃剑」与实际利率（TIPS）金价传导图

这是普通黄金投资者最常踩坑的宏观机制：**为什么美国物价（CPI）高时，短期金价反而经常跌，而拉长到 1–5 年黄金又能抗通胀？** 核心钥匙就在 **真实利率 = 名义利率 − 通胀预期**。

```mermaid
flowchart TB
    classDef trigger fill:#fef3c7,stroke:#d97706,color:#78350f
    classDef short fill:#fef2f2,stroke:#dc2626,color:#7f1d1d
    classDef long fill:#ecfdf5,stroke:#059669,color:#064e3b
    classDef key fill:#eef2ff,stroke:#4f46e5,color:#1e1b4b

    CPI["宏观触发：美国物价通胀偏高且有黏性<br/>（例如 CPI 约 3.7%）"]:::trigger

    KEY["核心定价公式<br/>美债真实利率（TIPS） = 名义利率 − 通胀预期<br/>（黄金本身不生息，TIPS 就是持有黄金的最大机会成本）"]:::key

    subgraph SHORT["短期传导（3–6 个月）：美元抽水 · 压制金价"]
        S1["美联储被迫推迟降息<br/>甚至维持高利率 / 释放鹰派加息预期"]:::short
        S2["名义利率维持高位 →<br/>真实利率 TIPS 上行 + 美元指数（DXY）走强"]:::short
        S3["资金被高息美债与强势美元吸走<br/>（美元抽水 · 持有无息黄金变贵）"]:::short
        S4["短线结果：对金价形成天花板与回调压力<br/>（`/forecast` 右侧风险栏提示）"]:::short
        S1 --> S2 --> S3 --> S4
    end

    subgraph LONG["长期传导（1–5 年）：货币缩水 · 购买力托底"]
        L1["持续高物价不断侵蚀纸币实际购买力<br/>（1971–2026 历史实证：黄金年均跑赢 CPI 约 2%）"]:::long
        L2["高利率推升财政付息与经济衰退压力<br/>终将迫使美联储进入降息周期"]:::long
        L3["真实利率见顶回落 + 全球央行去美元化增持黄金"]:::long
        L4["长线结果：黄金长期抗通胀中枢温和上移<br/>（`/forecast` 左侧支撑栏提示）"]:::long
        L1 --> L2 --> L3 --> L4
    end

    CPI --> KEY
    KEY --> S1
    KEY --> L1
```

---

### 图 3-2：双打分 + 八维正交 + 三时间尺度决策原理图

GoldRush 拒绝把所有信息揉进一个黑箱总分，而是通过 **八维零重复拆分 × 双轨并行打分 × 短中长三尺度分离**，解决「伪共振」「AI 盲目乐观」与「短线情绪污染长线」三大顽疾。

```mermaid
flowchart LR
    classDef dim fill:#f8fafc,stroke:#475569,color:#0f172a
    classDef ai fill:#ede9fe,stroke:#7c3aed,color:#3b0764
    classDef quant fill:#dbeafe,stroke:#2563eb,color:#1e3a8a
    classDef hor fill:#ecfdf5,stroke:#059669,color:#064e3b
    classDef rule fill:#fef3c7,stroke:#d97706,color:#78350f

    subgraph EIGHT["1.「三基 + 五专」八维正交输入（每项指标仅归属 1 维）"]
        B["三基（基础三面）<br/>B1 基本面：TIPS / CPI / DXY<br/>B2 消息面：真伪核验后事件传导<br/>B3 技术面：MA / MACD / 布林位"]:::dim
        S["五专（专业五维）<br/>S1 资金面：GLD / CFTC 增量 / 溢价<br/>S2 政策面：联储周期 / TIPS 斜率 / 央行<br/>S3 情绪面：恐慌反转 / 钓鱼警示<br/>S4 筹码面：CFTC 3年拥挤反向 / AISC 成本底<br/>S5 量化面：对数 FHS / ATR / N_eff"]:::dim
    end

    subgraph DUAL["2. 短期双打分并行（绝不暗箱合分）"]
        AI["AI 叙事轨（LLM Score）<br/>四维分析 → 独立强制反驳扣分<br/>→ 历史分桶偏差校准"]:::ai
        QT["纯数学量化轨（Quant 11 因子）<br/>主力15% · 趋势14% · TIPS13% · 美元12%<br/>RSI10% · MACD10% · 估值8% · 10Y8%<br/>布林5% · 体制5%（缺数>10天自动重归一）"]:::quant
        RULE["双轨冲突裁决<br/>|LLM − 量化| > 15 或方向相反<br/>→ 不抬某侧权重 · 仓位上限 ≤ 50% 维持定投"]:::rule
        AI & QT --> RULE
    end

    subgraph HOR["3. 三个时间尺度各司其职（不一致是常态）"]
        H1["短期（5 个交易日）<br/>吃全量短中信号 + 双打分<br/>→ 决定今日仓位 % · 5D 收益验真"]:::hor
        H2["中期（1–3 个月）<br/>只吃慢变量（MA50/200 · TIPS 60D · 估值 · 拥挤 · 央行）<br/>刻意不吃 RSI/MACD · 20D 收益验真"]:::hor
        H3["长期（1 / 3 / 5 年）<br/>完全脱钩今日短线 · B2/S3 权重锁死 0%<br/>26 年月线 + 55 年黄金/CPI 锚 → 配置档位"]:::hor
    end

    EIGHT --> DUAL
    RULE --> H1
    EIGHT --> H2
    EIGHT --> H3
```

---

### 图 3-3：消息面四道防线与跨市场「防钓鱼证伪」原理图

黄金市场极易出现「媒体猛吹利多，实盘却借势砸盘」的钓鱼陷阱。系统不轻信任何标题党，而是用**信源分级 × 时间衰减 × 跨市场真金白银投票**四道客观过滤拆穿假利多与假恐慌。

```mermaid
flowchart TB
    classDef in fill:#f1f5f9,stroke:#475569,color:#0f172a
    classDef chk fill:#fffbeb,stroke:#d97706,color:#78350f
    classDef vote fill:#dbeafe,stroke:#2563eb,color:#1e3a8a
    classDef good fill:#ecfdf5,stroke:#059669,color:#064e3b
    classDef trap fill:#fef2f2,stroke:#dc2626,color:#7f1d1d

    NEWS["原始新闻 / 突发事件输入"]:::in

    L1["第 1 道：信源严格分级<br/>A 级（美联储 / BLS / PBOC / LBMA / WGC）> B 级（主流电讯）> C 级（自媒体/未知一律按 C）"]:::chk
    L2["第 2 道：时效半衰期衰减<br/>超过 72 小时旧闻直接清零 · 有效消息按 36 小时半衰期自然衰减"]:::chk
    L3["第 3 道：跨市场「真金白银投票」核验<br/>10Y TIPS 利率变动(35%) + 金价实际反应(30%) + 美元变动(25%) + GLD 5日资金流(10%)"]:::vote

    DEC{"新闻方向 vs 跨市场实盘方向<br/>是否一致？"}:::chk

    REAL["真催化（共振确认）<br/>按信源与时效保留权重<br/>→ 正常计入 B2 消息事实面"]:::good
    BAIT["疑似高位利多钓鱼（bait_trap）<br/>或低位恐慌诱空<br/>（例如新闻大吹利多，但 TIPS 涨 + 美元强 + 金价跌）"]:::trap
    SPLIT["第 4 道：正交分流隔离<br/>1. B2 事实面权重直接归 0（绝不跟风追高）<br/>2. 转为反向警示信号送入 S3 情绪面<br/>3. 短期预测加大向历史常态收缩力度"]:::trap

    NEWS --> L1 --> L2 --> L3 --> DEC
    DEC -- "方向一致" --> REAL
    DEC -- "显著背离" --> BAIT --> SPLIT
```

---

### 图 3-4：零前视对数 FHS 概率预测与在线自愈纠偏原理图

`/forecast` 走势图不是 AI 凭空画线，而是**零前视泄漏（Zero Look-Ahead）的金融工程概率推演引擎**：每一步都可数学复现，并具备**去牛市漂移 + 在线纠偏 + 药效熔断回滚 + SNR 诚实弃权**四层防护。

```mermaid
flowchart TB
    classDef data fill:#f1f5f9,stroke:#475569,color:#0f172a
    classDef math fill:#dbeafe,stroke:#2563eb,color:#1e3a8a
    classDef v31 fill:#ede9fe,stroke:#7c3aed,color:#3b0764
    classDef guard fill:#fef3c7,stroke:#d97706,color:#78350f
    classDef audit fill:#ecfdf5,stroke:#059669,color:#064e3b

    D1["历史行情底座（严格 ≤ 决策日，零前视）<br/>5 年日线（5/20/60D）· 26 年月线（1/2/5Y）"]:::data

    P1["1. 宏观体制相似核检索<br/>匹配最像今天的宏观/趋势/波动/估值/持仓日<br/>相邻重叠降权 → 计算有效样本数 N_eff"]:::math

    P2["2. 去均值单步对数 FHS 波动缩放<br/>r_scaled = μ + (r − μ) × (今日波动率 / 历史当日波动率)<br/>复利还原价格（永不为负 · 不扭曲长期斜率）"]:::math

    P3["3. 体制收缩去牛市漂移（v3.1 B1）<br/>5D 强收缩长期正漂移（均线下方直接归零）<br/>20D 结合 MA60 与 TIPS 变动动态收紧，消灭单边看涨惯性"]:::v31

    P4["4. 样本权重层经验贝叶斯混合<br/>条件相似样本 ⊕ 全历史常态分布（红档/低 N_eff/钓鱼日加大收缩）<br/>同一套权重产出 P10/P25/P50/P75/P90 + 收涨概率 + 联合 USD/CNY 人民币路径"]:::math

    P5["5. 在线共形纠偏 + 自动熔断回滚（v2.8 → v3.1）<br/>· 非对称分宏观体制纠偏（20%–55% 渐进混合 + 下跌左尾棘轮 ≥ ×1.05）<br/>· 中心追偏需近窗 ≥ 72% 同向偏差才允许微调<br/>· 若样本外回检发现药效反噬 → 自动切入 safe_fallback 熔断止血"]:::v31

    P6["6. 波动自适应 SNR 方向弃权带（v3.1）<br/>当 |P50 预期涨幅| < max(0.20%, 0.035 × 80%带宽) 时<br/>诚实输出「震荡中性」不硬猜方向，公开有效出方向占比"]:::guard

    P7["7. 不可篡改封板与验真闭环<br/>forecast-snapshots.jsonl（Strict Append-Only 事前锁定）<br/>到期用真实收盘价核对 80% 覆盖 / 方向命中 / CRPS → 回灌 feedback-ledger.jsonl"]:::audit

    D1 --> P1 --> P2 --> P3 --> P4 --> P5 --> P6 --> P7
    P7 -. "仅使用已到期实盘误差" .-> P5
```

---

### 图 3-5：四重仓位风控护栏与系统自证闭环图

哪怕预测模型短期出现波动，投资结果最终取决于**仓位风控**与**诚实自证**。所有仓位均相对于你自己的「计划黄金总仓位（0%–100%，无杠杆）」。

```mermaid
flowchart LR
    classDef base fill:#dbeafe,stroke:#2563eb,color:#1e3a8a
    classDef cap fill:#fef2f2,stroke:#dc2626,color:#7f1d1d
    classDef dyn fill:#fef3c7,stroke:#d97706,color:#78350f
    classDef out fill:#ecfdf5,stroke:#059669,color:#064e3b
    classDef verify fill:#f3e8ff,stroke:#7c3aed,color:#3b0764

    IN["综合评分<br/>（基准仓位 = 底仓定投层 + 波段机动层）"]:::base

    subgraph GUARD1["硬顶风控护栏（取最严上限）"]
        C1["数据门禁红档<br/>无金价 / 偏差>3% / 伦敦金>96h<br/>→ 仓位锁死 ≤ 35%"]:::cap
        C2["AI 超时 ≥ 2 维<br/>信息残缺降权<br/>→ 可信度 ≤ 45 · 仓位 ≤ 40% 且不高于昨日"]:::cap
        C3["双打分冲突<br/>|LLM − 量化| > 15 或方向相反<br/>→ 仓位 ≤ 50% · 维持定投"]:::cap
    end

    subgraph GUARD2["动态平滑护栏"]
        D1["20 日波动率缩放<br/>高波自动降仓 · 防剧烈回撤"]:::dyn
        D2["60 日回撤分档刹车<br/>深回撤自动控险 · 不盲目梭哈"]:::dyn
        D3["单日 ±10% 调仓平滑<br/>防频繁来回折腾产生摩擦成本"]:::dyn
    end

    OUT["最终可执行仓位（0–100%）<br/>+ 全端统一操作建议文案<br/>（CLI / MD / Web 绝不打架）"]:::out

    subgraph PROOF["诚实自证与体检闭环（不作弊 · 不改历史）"]
        V1["纸面权益回放（--tearsheet）<br/>日频不重叠 · 无前视<br/>对比：策略控仓 vs 满仓 vs 半仓（看 MaxDD）"]:::verify
        V2["统计硬门槛<br/>Wilson 95% CI · 样本<10 标无意义<br/>必须同台对比「永远看涨」笨办法基准"]:::verify
        V3["/reliability 100 分实时体检<br/>数据源 · 日报 · 预测 · 实战 · 留底 5 维打分<br/>严禁放宽阈值美化分数"]:::verify
    end

    IN --> GUARD1 --> GUARD2 --> OUT --> PROOF
```

---

> 如需阅读每张图背后的文字详述、参数阈值与使用步骤，请配合查看：  
> [🧭 使用指南（USER-GUIDE.md）](./USER-GUIDE.md) · [🧠 原理篇（PRINCIPLES.md）](./PRINCIPLES.md) · [🛠️ 技术篇（TECH-ARCHITECTURE.md）](./TECH-ARCHITECTURE.md) · [📜 版本篇（VERSIONS.md）](./VERSIONS.md)
