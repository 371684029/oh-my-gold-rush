# 黄金走势预测图 — 来源、方法与评价

> **页面**：Web `server.cjs` → [`/forecast`](http://127.0.0.1:3000/forecast)（导航「走势预测」Tab）  
> **状态**：v2.4 引擎 + v2.9 封板/成绩单/系统可靠性联动（2026-12）  
> **读者**：看折线图想知道「线从哪来、能不能信、和日报啥关系」的投资者与维护者

---

## 1. 这是什么、不是什么

| 是 | 不是 |
|----|------|
| **相对决策日收盘价**的未来路径 **概率扇形**（P50 中位线 + P25–P75 核心带 + P10–P90 外沿） | 单条「必到某价位」的点位预言 |
| **纯本地、可复现**：由历史行情 + 结构化日报/meta 推导，**不由 LLM 直接画线** | ChatGPT 随口生成的走势图 |
| **严格因果（零前视）**：选历史相似日时只用「决策日及以前」的数据 | 把未来已知涨跌偷塞进训练样本 |
| 短（5/20/60 交易日）、长（1/2/5 年）**分视野**不同权重与特征 | 用同一天 LLM 总分同时代表一周和一年 |
| 可切换 **USD / 人民币克价 / 涨跌幅 %** 展示 | 仅美元现货一条线 |

一句话：**在历史里找「和今天状态像」的交易日，看它们之后金价怎么走，经波动率归一化（FHS）与收缩后，画出概率带。**

---

## 2. 图上各元素怎么读

- **纵轴**：以决策日伦敦金收盘价为 **0%**；左侧历史段、右侧未来段同一锚点，避免「60 天前归零、今天再归零」的断崖（v2.0 已修）。
- **横轴**：**有效交易日**序号（5/20/60 对应工作日数；长周期为月）。
- **实线（左侧）**：已发生的伦敦金相对涨跌（来自底表 `gold-daily-5y.jsonl`）。
- **扇形（右侧）**：
  - **P50**：经验中位路径（不是预期收益率点估计的承诺）；
  - **P25–P75**：较窄核心带；
  - **P10–P90**：尾部风险外沿（目标经验覆盖率约 50% / 80%，见成绩单）。
- **徽章**：
  - `AI 日报 + 实时行情`：该日有 `docs/goldrush-analysis-YYYY-MM-DD.md`（及优先 `.meta.json`）；
  - `实时行情融合（无 AI 日报）`：仅有 `market-sync` 底表 + `buildObjectiveMarketPillars` 客观三面分，**不编造 AI 叙事**。
- **折线图下方白话解读**：`plain-forecast-explain` 把 P50、宏观标签、FHS 等翻成非专业表述（与图共用同一套数字）。
- **可选叠影**（v2.9）：「纠偏前原始线」「昨日预测虚影」来自封板账本，用于看「今天相对昨天修正了多少」。

深度规格与 v1→v2 复盘见 [`PROB-PATH-FORECAST-V1.md`](./PROB-PATH-FORECAST-V1.md)、[`ARCHITECTURE-CODE-GUIDE.md`](./ARCHITECTURE-CODE-GUIDE.md) §4.5。

---

## 3. 走势从哪里来 — 数据血缘（三层）

```mermaid
flowchart TB
  subgraph ingest [采集与持久化]
    MS[market-sync.cjs]
    JSONL[(gold-daily-5y.jsonl)]
    MJ[(gold-monthly-25y.jsonl)]
    META[(sync-meta.json)]
    DB[(goldrush.db 可选回写)]
    MS --> JSONL
    MS --> MJ
    MS --> META
    MS --> DB
  end

  subgraph reports [AI 日报层]
    MD[docs/goldrush-analysis-*.md]
    SIDE[*.meta.json]
  end

  subgraph fuse [融合层 forecast-data.cjs]
    LOAD[loadDailyForecastDataset]
    JSONL --> LOAD
    MD --> LOAD
    SIDE --> LOAD
    META --> LOAD
    REC[按日 TradingRecord 序列]
    LOAD --> REC
  end

  subgraph engine [预测层]
    ENG[forecast-engine.cjs 5/20/60D]
    LT[forecast-longterm.cjs 1/2/5Y]
    REC --> ENG
    MJ --> LT
    REC --> LT
  end

  subgraph out [输出]
    PAGE[/forecast SVG + 白话解读]
    API[/api/forecast JSON]
    LEDGER[(forecast-snapshots.jsonl 封板)]
    ENG --> PAGE
    LT --> PAGE
    ENG --> API
    ENG --> LEDGER
  end
```

### 3.1 底表：`docs/market-data/gold-daily-5y.jsonl`

- **主金价序列**：伦敦金 `londonClose`（及高低），来源以 **Yahoo GC=F 日线** 为主，增量同步时叠加 **gold-api / 新浪** 现货锚定；期现偏差过大时有一次性 **基差复权**（`reconcileSpotFuturesBasis`，约 ±4% 内）。
- **宏观列**：FRED / Yahoo 上的 **TIPS、10Y、2Y、DXY、GVZ、VIX** 等（观测日落库，禁止写成「今天」伪造时效）。
- **资金流列**：**CFTC** 净多头/持仓、**GLD** 收盘价与成交量等（周度/日度频率不一，页面上有滞后说明）。
- **写入者**：`web/market-sync.cjs`（默认 **30 分钟**后台增量 + `/api/forecast/refresh` 手动刷新，30s 冷却）。
- **出站白名单**：Yahoo、FRED、gold-api、新浪 hq、CFTC（见 `ALLOWED_HOSTS`）。

没有 AI 日报的历史交易日 **仍然走这条底表**，保证折线连续、不回填假跳空。

### 3.2 长期底座：`docs/market-data/gold-monthly-25y.jsonl`

- 约 **25 年月线**（金、美元、通胀相关序列），供 **1 年 / 2 年 / 5 年** 视野。
- **原则**：长期档与当日 Tavily/情绪 **0% 耦合**（见 `forecast-longterm.cjs` 注释），慢变量 + 真实金价/CPI 购买力锚（F13）。

### 3.3 AI 投资日报：`docs/goldrush-analysis-*.md` + `.meta.json`

当某日存在日报时，`forecast-data.cjs` **在底表行上叠加**（而非替换金价）：

| 字段 | 优先来源 | 回落 |
|------|----------|------|
| LLM/量化综合分 | `.meta.json` `score` / `quantScore` | 正则解析 MD 表格 |
| 中期分 | `meta.midTerm` | MD「中期」行 |
| 门禁 | `meta.gate` | MD 置信度 + 「操作结论已关闭」文案 |
| 事件传导 | MD `## 🛰️ 事件→黄金传导` | 无则空 |
| 三面摘要 | MD 维度表 | 无则仅用客观 `buildObjectiveMarketPillars` |
| 宏观标签 | MD 宏观阶段 + meta 中期因子 | 客观 TIPS/DXY 推断 `macroTag` |

**上海金**：优先底表/新浪；若仅用日报沪金且与折算价偏差 **>15%**，丢弃日报沪金，避免假跳变。

缓存键：`md 列表 mtime` + **jsonl/meta 文件 size/mtime**；新跑 `analysis --md` 或 sync 后自动失效。

### 3.4 回落路径（无 5 年 jsonl 或行数 &lt; 30）

仅解析历史 AI 日报拼序列（旧环境/未 sync）。生产机应保证 **先 `market-sync` 再读预测页**。

---

## 4. 曲线怎么算 — 算法血缘

核心模块：**`web/forecast-engine.cjs`**（日线 5/20/60）+ **`web/forecast-longterm.cjs`**（1/2/5 年），数学共享 **`web/fhs-math.cjs`**。

### 4.1 共性步骤（短中期）

1. **因果特征** `extractCausalFeatures`：在决策索引 `asOfIdx` 处，仅用 `≤ asOfIdx` 的收盘价与宏观/持仓字段（波动率、均线偏离、TIPS 变动、CFTC 分位等）。
2. **相似日检索**：特征向量 **Z-score + 体制核**（`regime-kernel.cjs`），高斯相似度 × Regime 权重；**Bartlett 重叠降权**，得到 **Kish 有效样本数 N_eff**。
3. **FHS 路径**：历史未来 **h 日对数收益** 按各日波动率 **去均值、缩放至今日 σ**，再叠成经验分布（Filtered Historical Simulation）。
4. **分位数**：加权 P10/P25/P50/P75/P90；小样本向 **无条件 FHS** 收缩（`SHRINKAGE_K`）。
5. **八维评分展示**：`eight-dimensions.cjs` 把基本面/消息面/技术面等并列展示；**不同 horizon 三面权重不同**（5 日偏技术，20/60 日偏基本面，见 `HORIZON_PILLAR_WEIGHTS`）。
6. **消息属实审计**：`news-veracity.cjs` 对事件传导做规则/交叉检查（非 LLM 画线）。
7. **自动纠偏**：`auto-calibration.cjs` 按近端校准残差微调路径（页上可对比纠偏前后；封板记录 raw vs calibrated）。
8. **actualReplay**：对已过去决策日，用底表真实现价画「事后对照」，校验零前视。

### 4.2 长期 1/2/5 年

- 输入：**月线记录** + 决策月末状态；特征偏 **TIPS 水平/12m 变化、实际金价分位、DXY 36m 偏离、CPI** 等。
- 输出：情景式累计区间、CAGR、跑赢通胀概率等；**与 CLI `outlook` / 长期 outlook 文档口径应对齐阅读**，但不等于当日短线仓位建议。

### 4.3 与 CLI「概率路径」`goldrush path` 的关系

- **同源思想**（分桶 + 相似日 + 扇形），实现分叉：
  - **日报内 prob-path**：`src/utils/prob-path-*.ts`，随 `analysis --md` 写 SVG/meta；
  - **/forecast 大盘**：`forecast-engine.cjs`，特征池更宽（5 年底表 + 八维 + 长期模块）。
- 门禁红档时日报 path 会降权/提示；forecast 页读取融合后的 `gate` 与 `actionable`。

---

## 5. 运行节拍与封板（v2.9 信任层）

| 动作 | 含义 |
|------|------|
| 后台 `market-sync` | 刷新 jsonl + `sync-meta.json` |
| `daily_close_seal` | 收盘对齐后自动 append 封板 |
| `POST /api/forecast/seal` | 手动封板（同源校验） |
| `intraday_revision` | 盘中刷新且 \|ΔP50\| 等超阈时追加修订快照 |
| `forecast-snapshots.jsonl` | **只追加、不覆盖** 的历史预测承诺 |
| `forecast-scorecard` | 方向命中、区间覆盖、CRPS/CRPSS、纸面回撤等 **四维成绩单** |
| `/reliability` | 把数据源 + 日报质量 + 预测校准合成 **系统可靠性分** |

说明全文：[`PLAN-V2.9-FORECAST-SNAPSHOT-FEEDBACK.md`](./PLAN-V2.9-FORECAST-SNAPSHOT-FEEDBACK.md)。

---

## 6. 评价：做得好的地方

1. **数据与叙事分离**：价格以 jsonl 为准，AI 只加「状态特征」，避免 LLM 幻觉直接变成 K 线。
2. **无日报日诚实降级**：徽章 + 客观三面分 + 文案标明「无 AI 研报」，不搞静默编造。
3. **金融学尺度分层**：5 日看波动/技术，20 日看慢变量，1–5 年与情绪脱钩，和 [`HORIZONS.md`](./HORIZONS.md) 一致。
4. **可审计**：证据链表、actualReplay、封板账本、成绩单四维指标，方向与「永远看涨」基准对照。
5. **工程单一事实源**：核心纯函数 + `sync:web` 镜像；改动在 TS/CJS 源文件，减少 server 分叉。

---

## 7. 局限与使用边界（必知）

1. **不是投资建议**：扇形是 **条件经验分布**，样本依赖历史相似性；结构断点（战争、极端政策）可能不在样本库。
2. **宏观空洞**：FRED/Yahoo 超时会使部分因子缺失，覆盖度下降；与 CLI 量化分「缺 FRED 自动偏空」同类，图上的基本面维会变淡。
3. **AI 日报稀疏日**：融合层退回客观分，**短期扇形宽度主要随波动率走**，不含当日 LLM 事件溢价。
4. **人民币路径**：默认 **USD/CNY 历史联动 + 沪金可用时溢价**；不含上金所极端政策溢价突变（见 `CNY_BASIS_NOTE`）。
5. **样本量**：封板 &lt; 10 时成绩单默认强调 **近 90 日因果回放**，避免小样本吹牛。
6. **与持仓命令的关系**：操作仓位仍以 **`analysis` 短期档 + 门禁 + 双打分** 为准；forecast 是 **路径风险可视化**，不覆盖 `resolveOperationalAdvice`。

---

## 8. 改进建议（维护者优先级）

| 优先级 | 建议 | 理由 |
|--------|------|------|
| P0 | 生产机保证 **jsonl 与日报 meta 同步提交**（见 [`REPO-ARTIFACTS.md`](./REPO-ARTIFACTS.md)） | 缺 jsonl 会退回旧 parse-only 路径，扇形与实线错位 |
| P0 | 封板/jsonl **备份策略写死**（是否入库 `forecast-snapshots.jsonl`） | 多机账本不一致会破坏「昨日虚影」 |
| P1 | 在预测页固定链到 **本文档** + 当日 `dataSource` / `priceSource` 字段 | 用户一眼看到「这天用啥算的」 |
| P1 | 将 `plain-forecast-explain` 中与 **FHS、N_eff** 相关的数字与成绩单共用脚注 | 白话与校准指标不自相矛盾 |
| P2 | 把 **prob-path（日报 SVG）** 与 **/forecast P50** 同窗差 &gt; 阈值时打黄标 | 两入口同源思想但实现分叉，需显式 reconciliation |
| P2 | CLI：`goldrush forecast --audit` 输出与 Web 成绩单同 JSON schema | 运维脚本化对账 |

---

## 9. 代码与文档地图

| 路径 | 职责 |
|------|------|
| `web/market-sync.cjs` | 5y/25y 同步、熔断、jsonl 写入 |
| `web/forecast-data.cjs` | jsonl + 日报/meta 融合为 `records[]` |
| `web/forecast-engine.cjs` | 5/20/60 日扇形、archive、alignment |
| `web/forecast-longterm.cjs` | 1/2/5 年长期 bundle |
| `web/forecast-page.cjs` | `/forecast` HTML/SVG/交互 |
| `web/forecast-scorecard.cjs` | 成绩单与漂移横幅 |
| `web/forecast-ledger.cjs` | 封板 JSONL（TS 源：`src/utils/forecast-ledger.ts`） |
| `src/utils/plain-forecast-explain.ts` | 白话解读（sync 至 web） |
| `server.cjs` | 路由 `/forecast`、`/api/forecast*`、`/reliability` |

**本地刷新数据**：

```bash
# 启动报告站后浏览器点「刷新行情」，或：
curl -X POST http://127.0.0.1:3000/api/forecast/refresh
```

**CLI 旁路**（若有 `forecast` 命令）：封板/审计见 `src/commands/forecast.ts` 与 `docs/PLAN-V2.9-FORECAST-SNAPSHOT-FEEDBACK.md`。

---

## 10. 延伸阅读

| 文档 | 内容 |
|------|------|
| [`PROB-PATH-FORECAST-V1.md`](./PROB-PATH-FORECAST-V1.md) | 扇形图产品规格与 v2 方法论 |
| [`PLAN-V2.7-EXPLAINABILITY-AUTOCAL.md`](./PLAN-V2.7-EXPLAINABILITY-AUTOCAL.md) | 白话解读 + 自动纠偏 |
| [`PLAN-V2.9-FORECAST-SNAPSHOT-FEEDBACK.md`](./PLAN-V2.9-FORECAST-SNAPSHOT-FEEDBACK.md) | 封板与反馈闭环 |
| [`HORIZONS.md`](./HORIZONS.md) | 短/中/长与仓位口径 |
| [`DATA-QUALITY.md`](./DATA-QUALITY.md) | 锚定、门禁与 0 价规则 |

---

*维护：改 forecast 引擎或 sync 逻辑后，请同步更新本节「数据血缘」与「算法步骤」；重大行为变更在 [`PLAN-V2.9-NEXT.md`](./PLAN-V2.9-NEXT.md) 或新开 PLAN 记一笔。*