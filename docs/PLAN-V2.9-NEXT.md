# GoldRush v2.9 演进规划：可维护性、决策纪律与交付减法

> **规划日期**：2026-12-01  
> **当前发布号**：`package.json` 2.6.0（代码内已含 v2.7/v2.8 能力，见 `PLAN-V2.7-EXPLAINABILITY-AUTOCAL.md`）  
> **目标版本**：**v2.9**（建议发布时同步 bump `version` 与 README 变更记录）  
> **规划方法**：全仓通读 + 569 单测绿 + 架构/产品/运维多维审计  
> **用户目标轴不变**：支付宝黄金 **定投** 助手 — **纪律、风险数字、可核对** > 点位准确率

**相关文档**（改代码前先读）：

| 文档 | 用途 |
|------|------|
| [DECISION-QUALITY.md](./DECISION-QUALITY.md) | 口径总清单、已落地 vs 刻意未做 |
| [ROADMAP-FINENG.md](./ROADMAP-FINENG.md) | 金融工程包定义与分层 |
| [OPTIMIZATION-2026-11.md](./OPTIMIZATION-2026-11.md) | 纸面权益 / Brier / 新鲜度 SLA 审计结论 |
| [PLAN-V2.7-EXPLAINABILITY-AUTOCAL.md](./PLAN-V2.7-EXPLAINABILITY-AUTOCAL.md) | 白话解读与共形纠偏（ largely 已落地） |
| [DATA-QUALITY.md](./DATA-QUALITY.md) | 锚定、门禁、零价规则 |
| `AGENTS.md` | Cloud / 新会话硬规则 |

---

## 0. 一页结论（v2.9 要干什么）

v2.7/v2.8 把 **Explain + 在线纠偏 + 因子 IC 降权** 推得很远；v2.9 的主线应是 **「跑得稳、改得动、看得懂」**，而不是再加一批指标：

1. **工程**：补上 CI、`sync:web:check`、analysis 契约测试与可注入 LLM 后端 — 让 1200 行的 `analysis.ts` 和 2200 行的 `server.cjs` 敢重构。
2. **决策**：落实 OPTIMIZATION-2026-11 的 **情景概率向气候学收缩**（Brier 实测差于基率）；强化 **仓位纪律叙事**（纸面权益进 digest、换手率观测）。
3. **数据**：**Snippet 对账** 与 **PriceProvider 抽象** — 把「LLM 数字可审计」从文档变成自动化。
4. **交付**：**默认输出减法** — 首页/CLI 默认可折叠深度块，避免研究员面板吓跑定投用户。
5. **仓库**：**日报产物与 search-raw 出 git**（或子模块/LFS/发布仓）— 降低 clone 与 review 成本。

**版本号建议**：合入首批 P0 后发布 **2.9.0**；仅文档/规划合入不改行为时可保持 2.6.x 直至工程包就绪。

---

## 1. 原则与 KPI（v2.9 不变红线）

| 原则 | 说明 |
|------|------|
| 四层架构 | 新功能必须标明 **Signals → Gates → Portfolio → Explain**；Explain 不重算仓 |
| 单一来源 | 阈值 / 前瞻收益 / 操作建议 / meta 契约 — 禁止 Web 再抄一套魔法数 |
| 零前视 | 纠偏、IC、walk-forward、纸面权益 — 已有测试守门，新逻辑必须带截断不变性 |
| KPI | **门禁触发率、仓位日变动 pp、纸面 MaxDD、P10–P90 覆盖率、Brier/CRPSS** — 不是「预测涨跌几次对」 |
| 反模式 | 冲突抬单侧权重、情景概率进 quant 权重、以点数为 KPI、HMM/深度学习择时 |

---

## 2. 实施包总览

| 包 | 名称 | 层 | 优先级 | 预估侵入 |
|----|------|-----|--------|----------|
| **E1** | CI 与质量闸门 | Infra | **P0** | 小 |
| **E2** | LLM 可测试契约层 | Infra / Signals | **P0** | 中 |
| **E3** | analysis / server 模块化拆分 | Infra / Explain | **P0** | 中 |
| **E4** | 仓库内容与产物治理 | Infra | **P1** | 小（流程） |
| **D1** | Snippet 对账与报价审计 | Signals / Gates | **P1** | 中 |
| **D2** | PriceProvider 插件化 | Signals | **P1** | 中 |
| **G1** | 情景概率收缩与展示降权 | Gates / Explain | **P0** | 小 |
| **G2** | 校准偏移真正 OOS 应用 | Gates | **P1** | 中 |
| **P1** | 纸面权益进 digest + 换手率指标 | Portfolio / Explain | **P1** | 小 |
| **P2** | 再平衡带（偏离计划仓 >15%） | Portfolio | **P2** | 小 |
| **X1** | 默认可折叠 / 「30 秒版」为首页默认 | Explain | **P1** | 小 |
| **X2** | Regime / stale 色点进 Web 首屏 | Explain | **P2** | 小 |
| **I1** | opencode 路径与环境可配置 | Infra | **P1** | 小 |

---

## 3. 工程与可维护性（Infra）

### E1 — CI 与质量闸门 【P0】

**问题**：仓库无 `.github/workflows`；协作者易漏 `sync:web:check`，TS/CJS 漂移曾造成伤害。

**产出**：

- GitHub Actions（或等效）：`npm ci` → `npm run lint` → `npm test` → `npm run sync:web:check`
- 可选：`better-sqlite3` 原生模块在 CI 镜像中预装（与 `environment.json` 一致）
- PR 模板勾选：是否改阈值 / 是否改 `report-meta` schema / 是否需重跑 `analysis --md` 样本

**验收**：

```bash
npm run lint && npm test && npm run sync:web:check
```

在 CI 绿；main 合并前必过。

---

### E2 — LLM 可测试契约层 【P0】

**问题**：`BaseAgent` 硬编码 `/usr/local/bin/opencode run` + `execSync`；analysis 全链路无集成测试，回归靠 5–15 分钟人工冒烟。

**产出**：

| 项 | 说明 |
|----|------|
| `LlmBackend` 接口 | `prompt(system, user) => string`；默认 `OpencodeCliBackend` |
| 环境变量 | `GOLDRUSH_OPENCODE_BIN`（默认 `opencode`，PATH 解析）、保留现有 model 配置 |
| `RECORD_LLM_FIXTURES=1` | 开发态录制 Agent 输出至 `test/fixtures/llm/*.json`（脱敏） |
| `MockLlmBackend` | 测试注入固定 JSON，跑 `analysis` 编排至 `report-meta` 写入（不触网） |
| 契约测试 | 至少覆盖：orchestrator JSON 解析、meta sidecar 字段完整性、`resolveOperationalAdvice` 一致性 |

**非目标**：v2.9 不把 `execSync` 改为 HTTP API（除非 opencode 稳定提供与 CLI 等价的可测接口）。

**验收**：`npm test` 新增 `test/analysis-contract.test.ts`（或同类），CI 无 opencode 也能绿。

---

### E3 — `analysis.ts` / `server.cjs` 模块化 【P0】

**问题**：`src/commands/analysis.ts` ~1200 行、`server.cjs` ~2200 行 — 上帝文件阻碍迭代。

**拆分建议**（行为不变，纯移动）：

```
src/commands/analysis.ts
  → analysis-run.ts        # 主编排入口
  → analysis-md-export.ts  # --md / meta 写出
  → analysis-smart.ts      # smart 门控复用昨日
  → analysis-json.ts       # schema v1 输出

server.cjs
  → web/routes/*.cjs       # 按路由拆（列表 / 文章 / forecast）
  → web/handlers/decision-panel.cjs  # meta 优先决策面板
```

**规则**：拆分时 **禁止** 复制 `decision-thresholds` / `forward-return`；Web 仍消费 sync 后的 `web/*.cjs`。

**验收**：`npm test` 全绿；`sync:web:check` 绿；手工冒烟 `npm run dev -- history` + 首页 HTTP 200。

---

### E4 — 仓库内容与产物治理 【P1】

**问题**：`docs/` ~6MB、数百篇日报与 `search-raw/` 进 git — clone/blame 成本高。

**方案（择一或组合）**：

| 选项 | 说明 |
|------|------|
| A | `docs/goldrush-analysis-*.md` 迁到 **独立 git submodule** 或发布仓，主仓只留 `*-latest.md` + 设计文档 |
| B | Git LFS 存大体积归档 |
| C | `.gitignore` 新日报，cron 机本地写盘；仓库只提交 schema 示例与 fixture |

**配套**：`scripts/daily-analysis.sh` 文档化「生产机写 docs、开发机读 submodule」流程。

**验收**：主仓体积下降（目标：<2MB docs 设计文档区）；CI 不依赖全量历史 MD。

---

### I1 — opencode 路径可配置 【P1】

**产出**：

- `GOLDRUSH_OPENCODE_BIN` + `which` 回退
- 启动时 `analysis`/`price` 打印一次「实际使用的 bin」（非 secret）
- `AGENTS.md` 与 README 与实现一致（消除 HTTP `OPENCODE_SERVER` 与 CLI 叙述混用）

---

## 4. 数据可信度（Signals / Gates）

### D1 — Snippet 对账（ROADMAP 包 H）【P1】

**问题**：LLM 抽价已有锚定与 3% 偏差规则，但 **Tavily snippet 是否含该数字** 未系统化审计。

**产出**：

- `src/utils/spot-verify.ts`（或扩展）接入 `collectMarketData` 审计链
- 对伦敦/沪金/518880：锚定价与 snippet 数字集合做 **子串 / 容差匹配**
- 不匹配 → `altPrices` / 门禁黄提示 + MD/Web「报价未在搜索摘要中出现」
- 日终写入 `docs/search-raw/` 侧 car 索引（可选）

**验收**：`test/spot-verify.test.ts` 扩展；新 analysis 在 fixture 日上对账率可统计。

---

### D2 — PriceProvider 插件化 【P1】

**问题**：锚定瀑布散落在 `live-anchors.ts`，新源改动牵一发动全身。

**产出**：

- 窄接口：`fetchLondonSpot()` / `fetchShanghaiSpot()` / … 返回 `{ value, observedAt, source, tier }`
- 瀑布注册表：ordered providers + circuit breaker（复用 `source-circuit-breaker`）
- 文档：`docs/DATA-QUALITY.md` 增「新增数据源 checklist」

**验收**：现有行为快照测试不变；模拟某一 provider 失败时瀑布下落有单测。

---

## 5. 决策与校准（Gates / Portfolio）

### G1 — 情景概率收缩与展示降权 【P0】

**依据**：[OPTIMIZATION-2026-11.md](./OPTIMIZATION-2026-11.md) §1.1 — Brier 0.298 > 气候学 0.249，上行概率分桶系统性失真。

**产出**：

| 项 | 说明 |
|----|------|
| 合成后处理 | `applyScenarioShrinkage(upsideProb, climateRate, λ)` — λ 默认 0.5，可配置 |
| Prompt 注入 | orchestrator 上下文附带近窗气候基率（本地 SQLite 算，非 LLM） |
| Explain | Web/MD 情景块标注「概率经历史校准收缩，叙事用」；**不加 quant 权重** |
| 复盘 | `reflect` 周报增加一行 Brier vs 气候学 |

**验收**：`calibrate --brier` 技巧分较 v2.8 基线改善或持平；`test/scenario-probability.test.ts` 覆盖收缩保序与和为 100%。

---

### G2 — 校准偏移 OOS 应用（ROADMAP 包 F 加深）【P1】

**问题**：walk-forward 当前为测试窗独立记账，非「训练估偏移 → 应用到测试再评」。

**产出**：

- `walk-forward.ts` 增加 `applyCalibrationInSample` 开关与 train/apply/test 三阶段
- CLI：`calibrate --walk-forward --apply-offset`（命名可微调）
- 文档：DECISION-QUALITY「刻意未做」表更新为 ✅ 或部分 ✅

**验收**：合成数据上偏移不泄漏到训练窗；OOS 命中与 naive 基线对比输出。

---

### P1 — 纸面权益进 digest + 换手率 【P1】

**产出**：

- `digest --md` 附录：近 90 日 `buildPaperEquity` 三曲线摘要 + MaxDD（复用 `paper-equity.ts`）
- 指标：`meanDailyPositionDeltaPp`、`daysAboveDeltaThreshold`（阈值默认 8pp，对齐 `POSITION_MAX_DAILY_DELTA` 调参）

**验收**：`test/weekly-digest.test.ts` 或新用例；纯本地无 LLM 可跑。

---

### P2 — 再平衡带 【P2】

**产出**：用户计划仓 100% 为锚；`|current - target| > 15%` 才在操作建议与 Web 提示「考虑再平衡」，避免日更噪音。

---

## 6. 交付与体验（Explain）

### X1 — 默认输出减法 【P1】

**问题**：功能面已接近投研终端，定投用户常被技术面/八维/预测扇面淹没。

**产出**：

| 触点 | 默认 | 展开后 |
|------|------|--------|
| CLI `analysis` | TL;DR + 仓位 + 可信度 + 双分一行 | `--detail` 恢复全量 |
| Web 文章页 | `report-plain-digest` 四问卡 **默认展开** | 深度块默认折叠（已有 `article-collapse` 扩展键） |
| `dashboard` | 与 digest 对齐的一句话 + 三期条 | 链到全文 |

**验收**：用户研究（哪怕是自我 dogfood）— 30 秒内能回答「贵贱 / 买不买 / 几成 / 系统最近准不准」。

---

### X2 — Regime / 新鲜度色点 【P2】

**产出**：首页 hero 旁：当前 `macroRegime` 标签 + `staleFields` 黄点（门禁已有字段，Explain 只展示）。

---

## 7. 版本发布与文档同步

| 步骤 | 内容 |
|------|------|
| 1 | 合入 E1 + G1 +（可选）E2 契约测试 → **2.9.0** |
| 2 | 更新 `README.md` 变更记录、`OPTIMIZATION.md` 指针指向本文 |
| 3 | `PLAN-V2.7` 文首加注「v2.8 能力已合 main；后续见 PLAN-V2.9」 |
| 4 | 若 E4 执行 submodule 方案，README **快速开始** 增 clone `--recurse-submodules` 说明 |

---

## 8. 建议排期（按依赖）

```mermaid
flowchart LR
  E1[CI E1] --> E3[拆分 E3]
  E2[契约 E2] --> E3
  G1[情景收缩 G1]
  E1 --> G2[G2 OOS校准]
  D1[Snippet D1] --> D2[PriceProvider D2]
  P1[纸面 digest P1]
  X1[交付减法 X1]
  E4[仓库治理 E4]
```

**第一波（建议先合）**：E1、G1、I1  
**第二波**：E2、E3、D1、P1、X1  
**第三波**：G2、D2、E4、P2、X2  

---

## 9. 验收总清单（v2.9 RC）

```bash
npm run lint
npm test
npm run sync:web:check
# 无 opencode 环境
npm test -- analysis-contract
# 纯本地
npm run cli -- calibrate --tearsheet --days 90
npm run cli -- digest --md
```

| 检查点 | 期望 |
|--------|------|
| CI | main 必绿，含 sync:web:check |
| 情景概率 | Brier 技巧分不劣于 v2.8 基线；UI 有收缩 disclosure |
| meta sidecar | 契约测试覆盖 schemaVersion=1 必填字段 |
| 纸面权益 | 周日 digest 含 90 日摘要 |
| 仓库体积 | 主仓 docs 历史日报策略按 E4 执行或列入 known issue |
| 默认可读性 | 新用户无 `--detail` 见完整 TL;DR + 仓位 |

---

## 10. 刻意不做（v2.9）

| 项 | 原因 |
|----|------|
| 用 HTTP 替换 opencode CLI 为默认 | 模型路由与配额问题；CLI 已是生产验证路径 |
| 情景概率进 quant 因子权重 | Brier 未过关；只叙事收缩 |
| React/Next 重写 Web | 范围过大；先拆 `server.cjs` |
| 删除 LLM 轨 | 产品是 Research Agent；量化轨已足够对照 |
| 自动按命中率调 LLM/量化权重 | 违反双分政策 |

---

## 11. 变更记录

| 日期 | 变更 |
|------|------|
| 2026-12-01 | 初稿：通读审计后的 v2.9 多维规划（工程 P0 + G1 + 数据/交付/仓库治理） |
| 2026-12-01 | **v2.9.0 落地**：CI、`llm-backend`、情景气候收缩、walk-forward 偏移、`snippet-price-audit`、`price-provider`、digest 纸面权益、CLI `--detail`、meta staleFields、首页 regime/stale、部分 E3 拆分（`analysis-overlays`、`home-hero-extras`）；`docs/REPO-ARTIFACTS.md` 治理说明 |
| 2026-12-01 | **RC 收尾**：`analysis-console` / `analysis-smart` 拆分；`test/analysis-contract.test.ts`；README v2.9 记录；reflect Brier；`server.cjs` 接 `home-hero-extras` |
| 2026-12-01 | **后续**：数据准确与预测对齐见 **[`PLAN-V3.0-NEXT.md`](./PLAN-V3.0-NEXT.md)** |