# GoldRush v3.0 演进规划：数据可信、预测对齐与可靠性闭环

> **规划日期**：2026-12-01  
> **当前发布号**：**2.9.0**（见 `package.json`；v2.9 落地见 [`PLAN-V2.9-NEXT.md`](./PLAN-V2.9-NEXT.md)）  
> **目标版本**：**v3.0**（建议首批 P0 合入后 bump `3.0.0`）  
> **用户目标轴不变**：支付宝黄金 **定投** 助手 — **数据能核对、路径能追溯、系统能自证** > 单次涨跌点对  
> **v3.0 主线**：在 v2.9「跑得稳、改得动」之上，把 **准确性（Signals）** 与 **可靠性（Gates + 审计）** 做成可度量、可回归的闭环，并 **统一走势预测双入口**。

**必读**（改代码前先读）：

| 文档 | 用途 |
|------|------|
| [`FORECAST-CHART-GUIDE.md`](./FORECAST-CHART-GUIDE.md) | `/forecast` 数据血缘与局限（v3.0 预测包对照） |
| [`DATA-QUALITY.md`](./DATA-QUALITY.md) | 锚定、门禁、零价 |
| [`DECISION-QUALITY.md`](./DECISION-QUALITY.md) | 口径总清单 |
| [`PLAN-V2.9-FORECAST-SNAPSHOT-FEEDBACK.md`](./PLAN-V2.9-FORECAST-SNAPSHOT-FEEDBACK.md) | 封板/反馈（v3.0 接续 V29-05～06） |
| [`REPO-ARTIFACTS.md`](./REPO-ARTIFACTS.md) | 日报 vs jsonl 账本入库策略 |

---

## 0. 一页结论（v3.0 要干什么）

v2.9 已具备：CI、可注入 LLM、`snippet-price-audit`（仅 warn）、`price-provider` 骨架、情景气候收缩、系统可靠性页、forecast 封板与成绩单。  
**仍削弱「准确性 / 可靠性」的缺口**（审计结论）：

| 缺口 | 影响 |
|------|------|
| Snippet 对账 **未进门禁** | LLM 价与搜索摘要脱节时仍可能黄/绿档出报告 |
| **`/forecast` 与日报 prob-path 双实现** | 同决策日 P50/带宽可能不一致，用户困惑 |
| **market-sync 与 DB 双写漂移** | jsonl 与 `gold_prices` 偶发不同步，MA/RSI 与预测底表分叉 |
| **封板/反馈 jsonl 入库策略未定** | 多机「昨日虚影」与成绩单样本不一致 |
| **FRED/Yahoo 超时无统一 SLA 告警** | 量化覆盖度掉、预测相似日池变薄， silently |
| **analysis-md-export 未收口** | MD/meta 写出重复，易漏字段 |
| **server 路由仍巨石** | forecast/reliability 难测、难加 API 契约 |

v3.0 **不做**新因子堆砌或深度学习择时；聚焦：

1. **数据准确**：锚定瀑布可观测、Snippet→门禁、DB↔jsonl 对账、宏观新鲜度统一上报 meta。  
2. **预测可靠**：prob-path 与 forecast-engine **共享核心分位模块**（或单日 diff 超阈黄标）；封板账本策略 + CLI 审计与 Web 同源。  
3. **系统可靠**：`/reliability` 阈值外置、冷启动诚实降分；与单日 `reliability-card` 文案分层。  
4. **工程还债**：E3 路由拆分、`analysis-md-export`、LLM fixture 扩面。

---

## 1. 原则与 KPI（v3.0）

| 原则 | 说明 |
|------|------|
| 四层架构 | 新项标明 **Signals → Gates → Portfolio → Explain**；Explain 不重算仓 |
| 单一来源 | 阈值 / 前瞻收益 / 预测分位 / meta 字段 — 禁止第三套魔法数 |
| 可核对 | 每个入库金价必须可追溯：**锚定源 + 观测日 + snippet 对账结果（若有）** |
| KPI（v3.0 新增/强化） | **锚定偏差>3% 拦截率**、**snippet 未匹配黄档率**、**jsonl↔DB 金价一致率**、**forecast vs path P50 同窗差 \|Δ\|<0.3% 占比**、**封板样本 N 与成绩单置信标注**、既有 **P10–P90 覆盖 / CRPSS / 纸面 MaxDD** |
| 反模式 | 为刷覆盖率拉宽区间；冲突时抬 LLM 权重；无锚定仅靠 Tavily snippet 写库 |

---

## 2. 实施包总览

| 包 | 名称 | 层 | 优先级 | 侵入 |
|----|------|-----|--------|------|
| **D3** | Snippet 对账进门禁 + meta 持久化 | Signals / Gates | **P0** | 小 |
| **D4** | DB ↔ jsonl 金价对账与自愈 | Signals | **P0** | 中 |
| **D5** | 宏观/锚定 SLA 统一上报 | Signals / Gates | **P1** | 中 |
| **D6** | PriceProvider 生产瀑布补全 + 探针 CLI | Signals | **P1** | 中 |
| **F1** | 预测双入口对齐（path ↔ forecast） | Signals / Explain | **P0** | 大 |
| **F2** | 封板/反馈 jsonl 治理 + `forecast --audit` | Gates / Infra | **P1** | 小 |
| **F3** | forecast 页展示 `dataSource` / `priceSource` | Explain | **P1** | 小 |
| **R1** | 系统可靠性阈值外置 + 冷启动 cap | Explain | **P1** | 小 |
| **R2** | snippet/门禁写入 reliability 维 1 | Explain | **P2** | 小 |
| **E3b** | `server.cjs` → `web/routes/*` | Infra | **P1** | 中 |
| **E3c** | `analysis-md-export` 单一写出 | Infra | **P1** | 小 |
| **E4b** | 产物契约：`REPO-ARTIFACTS` 封板/jsonl 定稿 | Infra | **P0** | 小（文档+gitignore 微调） |
| **E5** | LLM fixture 录制 + analysis 冒烟分层 | Infra | **P2** | 中 |
| **G3** | walk-forward 偏移生产开关与披露 | Gates | **P2** | 小 |
| **X3** | 日报 meta `snippetAudit` / `priceProvenance` 字段 | Explain | **P1** | 小 |

---

## 3. 数据准确性（Signals）

### D3 — Snippet 对账进门禁 【P0】

**现状**：`auditMarketSnippetPrices` 仅 `console.warn`（v2.9 D1 半完成）。

**产出**：

- `MarketData.snippetAuditWarnings?: string[]`（collector 写入）
- `analysis` 合并进 `priceWarnings` → `evaluateDataQualityGate`（黄档软提示；伦敦未匹配 + 单源可升黄）
- `buildReportMeta` / `report-meta` 增 `snippetAudit?: { matched: boolean; warnings: string[] }`
- MD 顶栏一行（与 DATA-QUALITY 一致）

**验收**：`test/v29-plan.test.ts` + 新 fixture「snippet 无数字 → 黄档 banners 含 Snippet」

---

### D4 — DB ↔ jsonl 对账 【P0】

**问题**：`market-sync` 写 jsonl；CLI `price`/`analysis` 写 SQLite；historical 回测读 DB，forecast 读 jsonl。

**产出**：

- `src/utils/market-reconcile.ts`：`reconcileGoldPrices(db, docsDir)` → 差异报告（日期、london_close、来源）
- `market-sync` 末尾可选 `--reconcile` 或自动：以 **锚定优先、较新观测日优先** 规则单向 heal（禁止 0 覆盖有效值）
- CLI：`goldrush sync-market --check`（或扩展现有脚本）退出码 1 当 \|Δ\|>0.5% 且非 `basisAdjusted`
- 周报 digest 可选附录「底表一致率」

**验收**：单测 + 对 `docs/market-data/gold-daily-5y.jsonl` 与内存 DB fixture 断言

---

### D5 — 宏观/锚定 SLA 统一 【P1】

**产出**：

- `sync-meta.json` 扩展：`obsDates` 必填校验；FRED/Yahoo 失败写入 `sources.*=degraded` 与 `lastError`
- analysis meta `staleFields` 与 forecast `buildObjectiveMarketPillars` **同源函数**（抽 `pickStaleFields(marketData)`）
- `notify --daily`：宏观滞后 >10d 或锚定偏差 >1.5% 时摘要一行（非 P0 告警 spam）

---

### D6 — PriceProvider 生产化 【P1】

**现状**：`price-provider.ts` 注册表 + 单测，collector 未完全切瀑布。

**产出**：

- `collectMarketData` 伦敦/沪/518880 经 `PriceProvider.resolve(field)`，失败 fail-fast 顺序与 `live-anchors` 文档一致
- CLI：`goldrush probe --anchors`（纯本地 HTTP，打印各源延迟/值/观测日）
- AGENTS.md 出站表与 `getSourceHealth()` 字段对齐

---

## 4. 走势预测与可靠性（Forecast + Gates）

### F1 — 预测双入口对齐 【P0】

**问题**：`prob-path-*.ts`（日报 SVG）与 `forecast-engine.cjs`（/forecast）特征池与收缩参数分叉。

**产出（分阶段）**：

| 阶段 | 内容 |
|------|------|
| F1a | 抽取 **`shared/forecast-quantiles.ts`**（或 CJS `forecast-quantiles.cjs`）：FHS + 加权分位 + shrinkage 单测 |
| F1b | `attachProbPath` 与 `buildSingleHorizonForecast` **同一函数**算 5D/20D 终点分位 |
| F1c | \|P50_5d(path) − P50_5d(forecast)\| > 0.3% 时：meta `pathForecastMismatch: true`；Web 黄标 + 链到 `FORECAST-CHART-GUIDE` |

**验收**：`test/forecast-path-alignment.test.ts`；历史 30 日回放 mismatch 率可观测（不必为 0，但需披露）

---

### F2 — 封板/反馈账本治理 【P1】

**产出**：

- `REPO-ARTIFACTS.md` **定稿**：`forecast-snapshots.jsonl`、`feedback-ledger.jsonl` **推荐入库**（与日报同级）；生产机 cron 提交
- 完成 V29-06：`goldrush forecast --seal` / `--audit` 输出与 `/api/system-reliability` 维 3 同 schema
- `daily-analysis.sh`：AI 日报落盘后 `daily_ai_seal`（若未做）

---

### F3 — 预测页可核对字段 【P1】

**产出**：`/forecast` 工具栏常驻：`priceSource`、`dataSource`、`macroObsDate`、`hasAiReport`、`N_eff`（5D）；链本文档。

---

## 5. 系统可靠性（Explain）

### R1 — 可靠性评分诚实化 【P1】

**产出**：

- `SYSTEM_RELIABILITY_THRESHOLDS` 常量文件 + 文档表
- 输入缺失（无 jsonl、无 recentReports）：`tier=alert`，**score cap ≤ 40**（改 `system-reliability.test.ts`）
- 页首一句区分 **「本篇日报可信度」** vs **「全站健康分」**

### R2 — 日报质量回流维 1 【P2】

近 7 日 meta 中 snippet 未匹配 / 红档占比 → 数据管道维扣分（与 D3 联动）。

---

## 6. 工程（Infra）

### E3b — `web/routes/*` 【P1】

迁出：`forecast-routes.cjs`、`reliability-routes.cjs`、`docs-routes.cjs`；`server.cjs` 仅挂载。

### E3c — `analysis-md-export.ts` 【P1】

`analysis.ts` / `analysis-smart.ts` 共用 `saveAnalysisMarkdownBundle`。

### E4b — 产物契约 【P0】

- 日报 MD + meta：**必须 git**
- `gold-daily-5y.jsonl` / `sync-meta.json`：**必须 git**（forecast 依赖）
- `search-raw/`：**忽略**
- 封板 jsonl：按 F2 定稿

### E5 — LLM 回归分层 【P2】

`RECORD_LLM_FIXTURES` + 2～3 个 Agent 录制；CI 无 opencode 跑 Mock 全链路子集。

---

## 7. 建议实施顺序

```mermaid
flowchart LR
  E4b[E4b 产物契约]
  D3[D3 Snippet门禁]
  D4[D4 DB对账]
  F1[F1 预测对齐]
  D5[D5 SLA]
  F2[F2 封板审计]
  E3b[E3b 路由拆分]
  F3[F3 预测可核对]
  R1[R1 可靠性cap]
```

| 波次 | 包 | 发布建议 |
|------|-----|----------|
| **Wave 1** | E4b, D3, D4, F3 | **3.0.0-alpha**（数据可信） |
| **Wave 2** | F1a–F1b, D5, F2, E3c, X3 | **3.0.0-beta**（预测对齐） |
| **Wave 3** | F1c, D6, E3b, R1, R2, E5, G3 | **3.0.0** RC |

---

## 8. 验收总清单（v3.0 RC）

```bash
npm run lint && npm test && npm run sync:web:check
npm test -- market-reconcile forecast-path-alignment system-reliability
goldrush probe --anchors          # 出站允许时
goldrush sync-market --check      # 或等价脚本
goldrush forecast --audit         # F2 完成后
```

| 检查点 | 期望 |
|--------|------|
| Snippet 未匹配 | 黄档可操作或 banners 明示；meta 有 `snippetAudit` |
| DB vs jsonl | `--check` 在 CI fixture 绿；生产 >0.5% 差异有日志 |
| forecast vs path | 同窗 P50 差 >0.3% 时 meta/Web 黄标 |
| 冷启动 reliability | 无数据 score ≤40，tier alert |
| 文档 | `FORECAST-CHART-GUIDE` 与 F1/F3 行为一致 |

---

## 9. 刻意不做（v3.0）

| 项 | 原因 |
|----|------|
| LSTM/Transformer 金价预测 | 与 KPI 和数据规模不匹配；维持 FHS+相似日 |
| 用可靠性总分自动压仓位 | 易与单日门禁重复；仅 Explain 提示 |
| 删除 LLM 轨 | 产品定位不变；强化审计而非砍掉 |
| 全仓 React 重写 | 延续 v2.9 策略，先路由模块化 |
| 强制 submodule 拆日报 | 用户要求日报留主仓分析 |

---

## 10. v2.9 未完成项映射

| v2.9 包 | v3.0 接续 |
|---------|-----------|
| D1 Snippet | **D3** 进门禁 + meta |
| D2 PriceProvider | **D6** 生产接入 |
| E3 拆分 | **E3b / E3c** |
| E4 仓库 | **E4b**（日报入库已定；补 jsonl/封板） |
| G2 walk-forward OOS | **G3** 生产开关 |
| V29-05～06 反馈闭环 | **F2** |

---

## 11. 变更记录

| 日期 | 变更 |
|------|------|
| 2026-12-01 | 初稿：v2.9 缺口审计 + 数据准确/预测对齐/可靠性闭环 → v3.0 包划分与波次 |
| 2026-12-01 | **v3.0.0 Wave 1 落地**：D3 snippet 进门禁+meta；D4 `sync-market --check`；E4b `REPO-ARTIFACTS`；E3c `analysis-md-export`；F3 预测页血缘；F1c `pathForecastMismatch`；R1 冷启动封顶+阈值文件；`FORECAST-CHART-GUIDE` 衔接。**未做**：F1a/b 共用分位内核、D5/D6、E3b 路由拆分、R2、E5、G3 |
| 2026-12-01 | **v3.0.0 Wave 2/3**：D5 `stale-fields`+notify；D6 `probe --anchors`；E3b `web/routes/*`；F1a/b `forecast-quantiles-shared`+`fhs-math` 分位；R2 snippet/红档回流；G3 `calibration.walkForwardApplyOffset`；E5 `RECORD_LLM_FIXTURES` 钩子；Web `pathForecastMismatch` 黄标 |

## 12. 落地状态速查（v3.0.0）

| 包 | 状态 |
|----|------|
| D3 | ✅ |
| D4 | ✅ |
| D5 | ✅（`stale-fields`、notify、sync-meta 观测校验） |
| D6 | ✅（`probe --anchors`；collector 全量 PriceProvider 仍按需迭代） |
| E4b | ✅ |
| E3c | ✅ |
| E3b | ✅（forecast + reliability 路由） |
| F3 | ✅ |
| F1 | ✅（F1a/b 契约 + F1c 黄标） |
| R1 | ✅ |
| R2 | ✅ |
| X3 | ✅（meta `snippetAudit` / `pathForecastMismatch`） |
| F2 | ⚠️ CLI `--audit` 已有；cron AI 封板已有 |
| E5 | ⚠️ 录制钩子 + Mock 已有；fixture 库待生产机补录 |
| G3 | ✅（配置 + CLI 披露） |