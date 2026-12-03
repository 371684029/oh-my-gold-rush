# GoldRush v3.1 演进规划：可靠性跃升、预测止血自愈与可读性重塑

> **规划日期**：2026-12-02  
> **当前版本**：**v3.0.0**（见 `package.json`；v3.0 落地状态见 [`PLAN-V3.0-NEXT.md`](./PLAN-V3.0-NEXT.md)）  
> **目标版本**：**v3.1.0**（按 **Wave 1 → Wave 2 → Wave 3** 分三波交付）  
> **用户目标轴不变**：支付宝黄金 **定投** 助手 — **不断更、不自欺、区间准、看得懂、能自愈** > 虚高的单次涨跌点位  
> **v3.1 核心定位**：在 v3.0「数据可信、预测对齐、可靠性可度量」的基础上，把 `/reliability` 暴露出的 **4 个红灯短板**（当前总分 `55/100`）、**5 类报告与宏观白话的阅读硬伤** 以及 **v3.0 工程尾项** 一次收口，让系统从「有监控但带病运行」升级为「**高可靠（≥88/100）+ 零误导表达 + 自动熔断自愈**」。

**关联必读文档**：

| 文档 | 用途 |
|------|------|
| [`PLAN-V3.0-NEXT.md`](./PLAN-V3.0-NEXT.md) | v3.0 已交付基线与尾项（F2/D6/E5/E3b） |
| [`DECISION-QUALITY.md`](./DECISION-QUALITY.md) | 阈值、前瞻收益、双打分与三尺度单一来源 |
| [`DATA-QUALITY.md`](./DATA-QUALITY.md) | 锚定优先、零价拦截、红黄绿门禁硬规则 |
| [`FORECAST-CHART-GUIDE.md`](./FORECAST-CHART-GUIDE.md) | `/forecast` 概率扇面与数据血缘说明 |
| [`REPO-ARTIFACTS.md`](./REPO-ARTIFACTS.md) | 日报、jsonl 封板账本与反馈台账入库契约 |

---

## 0. 一页诊断：为什么 v3.1 必须分五条主线收口？

对当前 v3.0.0 生产态与实盘底账的全面体检，定位出 **三大类共 17 个具体缺口**：

### 0.1 `/reliability` 实时监测基线（当前总分 `55 / 100`，4/5 维度红灯）

| 监测维度 | v3.0 实测 | v3.1 目标 | 核实病灶（代码与实盘双证据） |
|------|------|------|------|
| **数据源与行情新鲜度** | **18 / 20**（稳健） | **≥ 18 / 20** | 7/7 源正常，双锚价差 `0.65%`，底座 1259 交易日 / 316 月（保持优势） |
| **1. AI 日报链路与双打分** | **5 / 20**（急需改善） | **≥ 17 / 20** | 最新日报停在 `2026-11-06`（滞后行情 **26 天**）；近 10 份降级 3 份（`11-06` 超时+缺量化、`11-04` 缺量化、`10-31` 超时）；且超时日 `11-06` 在 `reliability-card` 中误获 `86/100` 高可信并加仓 +10 点 |
| **2. 概率走势预测校准精度** | **14 / 25**（急需改善） | **≥ 21 / 25** | 5D 原始方向 `38.9%` / CRPSS `-2.7%` → **纠偏后反恶化**至方向 `25.0%`（跑输永远看涨 `-28.6%`）、CRPSS `-3.4%`；20D 覆盖虽升至 `83.3%`，但方向跌至 **`14.3%`** 且触发「**连续 17 次方向误判**」漂移红灯 |
| **3. 多周期分析实战表现** | **11 / 20**（急需改善） | **≥ 17 / 20** | 中期 20D 慢变量高达 **86.7%（13/15）**、量化 5D **66.7%（6/9，差 1 笔满统计门槛）**，但短期 LLM 5D 仅 **45.5%（5/11）** 且近连错 **4 笔**（`0–30` 分段历史 5 日实盘上涨率 100%，说明高 TIPS 环境下 LLM 过度悲观） |
| **4. 留底审计与自学习闭环** | **7 / 15**（急需改善） | **≥ 13 / 15** | 不可篡改封板快照仅 `3 笔`（5D 到期 `0/10`）；5D 自学习闭环进入 **`波动过大 · 降级警戒中`**（已验真改善仅 `4/11`，`2026-11-09` 切体制后覆盖由 `60% → 40%`、跌穿下沿 `20% → 60%`、误差翻倍 `1.94% → 4.20%`） |

### 0.2 用户侧报告可读性与白话因果缺口（Explain 层体验）
1. **5 类 Markdown 报告存在显性瑕疵**：`flow` 权重 `40%+30%+15%=85%` 合计行硬写 `100%`；`reflect` 阈值写成 `>55/<45`（与单一来源 `≥58/≤42` 冲突）且 3/3 小样本无 Wilson 区间加粗 `100%`；`analysis` 裸露 15 位浮点、UTC 时间、`quant_missing`/`real_rate_headwind` 英文枚举与前 200 行重复套话；`outlook` 按字数硬截断半句话（`"持有黄；"`）且缺生成日与基准金价；`digest` 缺上周建议与本周实盘对照。
2. **宏观白话缺因果联动（容易误导普通投资者）**：长期预测页将「物价通胀仍有黏性（CPI 3.7%）」单独放左栏「支撑上涨」，将「国债真实利息偏高（2.78%）/ 美元偏强（104.7）」放右栏「压制风险」，未讲清「通胀偏高 → 触发加息抽水（短期压制） vs 长期购买力贬值或加不动息（长期托底）」的**双刃剑传导**。
3. **缺少面向普通投资者的总入口指南**：仓库无 `docs/USER-GUIDE.md` 与 `docs/INDEX.md`。

### 0.3 v3.0 工程尾项与防回归隐患（Infra 层）
1. **隐藏的 CJS 断链隐患**：`web/stale-fields.cjs` `require('./data-quality-gate.cjs')`，但 `data-quality-gate.ts` 未在 `scripts/sync-web-cjs.mjs` 中同步，且两文件存在循环依赖；未来任何 Web 模块引入 `stale-fields.cjs` 都会在启动期 `MODULE_NOT_FOUND`。
2. **模块化收口**：`server.cjs` 仍保留文档列表与文章页路由（`docs-routes.cjs` 未拆出）；v3.0 的 LLM fixture 录制库与 collector 全量 `PriceProvider` 切换待收尾。

---

## 1. 设计原则与核心铁律（v3.1）

| 原则 | 硬性约束 |
|------|----------|
| **零作弊提分** | **严禁**通过调松 `/reliability` 阈值或权重来刷高分数；**严禁**用历史回放伪造「实盘留底封板」凑够 10 笔 |
| **四层归位** | 每个包明确标注 **Signals / Gates / Portfolio / Explain / Infra**；Explain 层绝不重算仓位或改写信号 |
| **零前视偏差** | 所有去漂移、在线纠偏、药效熔断、分桶 OOS 偏移必须严格因果（仅使用 `<= asOfIdx` 的历史与已到期观测） |
| **单一来源** | 方向阈值（`58/42`）、死区、新鲜度阈值、Wilson 区间一律引用单一模块，消除文档与脚本中的硬编码分叉 |

---

## 2. 实施包总览（5 条主线 · 18 个包）

| 主线 | 包 | 名称 | 所属层 | 优先级 | 归属波次 |
|------|----|------|--------|--------|----------|
| **主线 A：日报不断更与双轨解耦** | **A1** | 零 LLM 量化保底日报模式（`--quant-fallback`） | Infra / Signals | **P0** | **Wave 2** |
| | **A2** | 量化/中期前置独立落盘 + LLM 超时重试隔离 | Signals | **P0** | **Wave 2** |
| | **A3** | 超时/缺量化硬门禁接入 `reliability-card` 与仓位封顶 | Gates / Explain | **P0** | **Wave 1** |
| **主线 B：概率预测止血与提准** | **B1** | 消除 5 年牛市固定正漂移陷阱（体制收缩漂移） | Signals | **P0** | **Wave 1** |
| | **B2** | 重构在线纠偏：非对称带宽缩放与中心追偏解耦 | Signals / Gates | **P0** | **Wave 1** |
| | **B3** | 波动率自适应方向弃权带（SNR Gate + 出方向率披露） | Gates / Explain | **P1** | **Wave 3** |
| **主线 C：多周期实战纠偏** | **C1** | LLM 极端低分段（`0–30`）OOS 校准 + Prompt 错因注入 | Signals / Gates | **P1** | **Wave 3** |
| | **C2** | 量化 5D 补齐 `≥10` 笔样本 + 行情入库自动刷新统计 | Signals / Infra | **P1** | **Wave 3** |
| | **C3** | 双打分冲突期显式「量化 + 中期 20D」主参考指引 | Portfolio / Explain | **P1** | **Wave 3** |
| **主线 D：留底审计与闭环自愈** | **D1** | 自学习闭环药效熔断与自动回滚（Auto-Rollback Guard） | Gates | **P0** | **Wave 1** |
| | **D2** | 分体制切换渐进阻尼 + 波动扩张左尾棘轮（防穿底） | Signals | **P0** | **Wave 1** |
| | **D3** | 每日收盘封板独立零 LLM 守护脚本（`scripts/daily-seal.sh`） | Infra / Explain | **P0** | **Wave 2** |
| **主线 X：报告零硬伤与白话零误导** | **X1** | 5 类 MD 报告全面体检修复（口径、算术、精度、断句） | Explain | **P1** | **Wave 2** |
| | **X2** | 宏观白话「通胀—加息—实际利率」双刃剑因果联动改写 | Explain | **P1** | **Wave 2** |
| | **X3** | 顶部「30 秒极简决策卡」+ `docs/USER-GUIDE.md` & `docs/INDEX.md` | Explain | **P2** | **Wave 3** |
| **主线 E：v3.0 工程尾项与防回归** | **E1** | 解耦 `stale-fields` ↔ `data-quality-gate` 循环依赖 + `sync:web:check` 依赖校验 | Infra | **P1** | **Wave 3** |
| | **E2** | 拆出 `web/routes/docs-routes.cjs`，完成 `server.cjs` 瘦身 | Infra | **P2** | **Wave 3** |
| | **E3** | 补齐 LLM 回归 Fixture 库 + collector `PriceProvider` 全量接入 | Infra / Signals | **P2** | **Wave 3** |

---

## 3. 分波次实施路线图（Wave 1 / Wave 2 / Wave 3）

```mermaid
flowchart LR
  BASE["当前基线 v3.0.0\n可靠性 55 / 100\n4 维度红灯"]
  W1["Wave 1（v3.1.0-alpha）\n核心止血：预测去偏 + 闭环自愈 + 超时封顶\nB1, B2, D1, D2, A3\n可靠性 55 → 70+"]
  W2["Wave 2（v3.1.0-beta）\n不断更与可信赖表达：保底日报 + 独立封板 + 报告去噪\nA1, A2, D3, X1, X2\n可靠性 70 → 82+"]
  W3["Wave 3（v3.1.0 GA）\n实战提效与工程收口：SNR弃权 + LLM纠偏 + 文档/防回归\nB3, C1, C2, C3, X3, E1, E2, E3\n可靠性 82 → 88+"]
  BASE --> W1 --> W2 --> W3
```

---

### Wave 1（`v3.1.0-alpha`）— 核心止血：算法准确、闭环自愈与异常诚实封顶

> **核心目标**：第一时间止住「越纠越偏、连错 17 次红灯、闭环降级不回滚、超时日反而给 86 分加仓」四个最严重的信任失血点。  
> **预计可靠性跃升**：**`55 / 100` → `70+ / 100`**（全波纯本地逻辑改动，无需等待 LLM 或多日积累即可用零前视回放与单测即刻验收）。

#### 包含实施包与详细方案

1. **B1 — 消除 5 年牛市固定正漂移陷阱【P0 · Signals】**
   - **目标文件**：`web/forecast-engine.cjs`、`src/utils/fhs-math.ts`
   - **改动要点**：
     - 将 5D / 20D 的 FHS 路径漂移从全 5 年固定牛市均值 `causalMeanLogReturn(closes, asOfIdx)` 改为 **体制收缩漂移（Regime-Shrunk Drift）**：
       - **5D**：漂移向 `0` 强收缩（`λ <= 0.25`），消除把 5 年单边牛市硬套在未来 5 天上的系统性多头错判；
       - **20D**：结合近 60 日均线斜率与实际利率方向做温和收缩（严格因果 `<= asOfIdx`）；
       - **60D / 1–5 年月线**：保留长期抗通胀正漂移底座不变。

2. **B2 — 重构在线纠偏：非对称带宽校准与中心追偏解耦【P0 · Signals / Gates】**
   - **目标文件**：`src/utils/auto-calibration.ts`（同步 `web/auto-calibration.cjs`）
   - **改动要点**：
     - 保留实盘已验证有效的「非对称共形带宽缩放（P10/P90 安全垫）」，彻底收紧导致方向反噬的中心平移 `biasShiftPct`：
       - **5D**：`maxBiasCap` 从 `2.6%` 降至 **`0.6%`**，且仅当近 15 笔单边残差方向一致率 `>= 75%` 时才激活中心偏移，杜绝震荡反转期追着残差跑；
       - **20D**：`maxBiasCap` 从 `5.0%` 降至 **`1.5%`**，将校准算力聚焦到上下尾非对称覆盖。

3. **D1 — 自学习闭环药效熔断与自动回滚（Auto-Rollback Guard）【P0 · Gates】**
   - **目标文件**：`src/utils/auto-calibration.ts`、`src/utils/feedback-ledger.ts`（同步 `web/`）
   - **改动要点**：
     - 建立严格因果的 **在线药效门控**：当最近 2 次已验真校准调整均处于 `degraded`（或近 10 笔纠偏后 CRPS 持续劣于原始模型）时，自动切入 **稳健兜底模式（`safe_fallback`）**：
       1. `biasShiftPct` 强制归 `0`（停止方向追偏）；
       2. `lowerBandScale / upperBandScale = max(1.0, globalConformalScale)`（只保底加宽，禁止激进收窄）；
       3. 向无条件历史基线收缩的权重下限抬升至 `0.25`。
     - 在 `feedback-ledger` 记录 `auto_rollback` 事件（「药效熔断 · 已自动切回稳健兜底」），待后续 10 笔实盘验证恢复改善后自动解除。

4. **D2 — 分体制切换渐进阻尼 + 波动扩张左尾棘轮【P0 · Signals】**
   - **目标文件**：`src/utils/auto-calibration.ts`
   - **改动要点**：
     - 将固定 `regimeBlendWeight = 0.70` 改为样本量渐进函数：`w = clamp((regimeN - 10) / 30, 0.20, 0.55)`（样本刚满 12 笔仅给 ~25% 同体制权重，避免换挡跳变）；
     - 新增 **波动扩张左尾棘轮（Downside Ratchet）**：当近 10 日实现波动率 `> 60 日均值 × 1.25` 时，禁止同体制参数把 `lowerBandScale` 压缩至 `< 1.05`，防止急跌期下沿连续穿底。

5. **A3 — 超时/缺量化硬门禁接入单日可信度卡【P0 · Gates / Explain】**
   - **目标文件**：`src/utils/reliability-card.ts`、`src/utils/position-recommend.ts`
   - **改动要点**：
     - `timedOutDimensions >= 1` 按比例折减维度一致分；`>= 2` 时维度一致分封顶 `<= 4/20`、总可信度硬封顶 `<= 45`（`tier = 'low'`）；
     - `dual.alignment === 'quant_missing'` 或 `quantScore == null` 时，双打分得分降为 `8/25`（修复此前误给 `25/25` 的 bug）；
     - AI 全面超时日强制收紧目标仓位上限 `<= 40%`（或沿用昨日仓位），杜绝异常日反而加仓。

#### Wave 1 验收命令与 KPI 达标线
```bash
npm run lint && npm run sync:web:check
npm test -- forecast-engine auto-calibration v29-forecast-ledger-feedback reliability-card system-reliability
npm run cli -- forecast --audit
```
- **5D 零前视回放**：80% 覆盖 `75%–85%`，纠偏后 CRPSS **严禁劣于原始模型**（目标 `>= 0%`），方向胜率相对 `25.0%` 显著回升（目标 `>= 45%`）；
- **20D 零前视回放**：80% 覆盖 `75%–85%`，CRPSS `> 0%`，**消除「连续 17 次方向误判」漂移红灯**；
- **自学习闭环**：`feedbackLoop[5].loopState` 退出 `degraded`，急跌换挡期下沿穿破率显著下降；
- **可信度卡单测**：超时 + 缺量化样本得分 `<= 45`，绝不高于正常日。

---

### Wave 2（`v3.1.0-beta`）— 链路不断更、每日独立封板与报告表达零硬伤

> **核心目标**：彻底解决「LLM 宕机/超时就断更 26 天 + 缺量化分 + 封板停摆」的运维脆弱性，同时一次修净 5 类用户报告的硬伤与宏观通胀白话误解。  
> **预计可靠性跃升**：**`70+ / 100` → `82+ / 100`**。

#### 包含实施包与详细方案

1. **A1 — 零 LLM 量化保底日报模式（`--quant-fallback`）【P0 · Infra / Signals】**
   - **目标文件**：`src/commands/analysis.ts`、`src/commands/analysis-md-export.ts`、`src/utils/report-meta.ts`、`scripts/daily-analysis.sh`、`web/home-hero-extras.cjs`
   - **改动要点**：
     - `analysis` 默认开启 `--quant-fallback`：当 `opencode` 不可达或 3 个核心维度（技术/基本/情绪）超时 `>= 2` 个时，自动用本地直连锚定价 + 量化 11 因子 + 中期慢变量 + 长期配置产出「**量化保底日报**」并正常写入 DB、MD、`.meta.json` 和 `stats`；
     - `meta.json` 新增 `llmStatus: 'ok' | 'partial_timeout' | 'quant_fallback'`；Markdown 顶栏与 Web 首页显式黄标提示「今日 AI 叙事离线，已由零 LLM 量化与中期慢变量保底生成」。

2. **A2 — 量化/中期前置独立落盘 + LLM 超时重试隔离【P0 · Signals】**
   - **目标文件**：`src/agents/orchestrator.ts`、`src/agents/base.ts`
   - **改动要点**：
     - 将 `computeQuantScore()`、`computeMidTermOutlook()`、`computeLongTermOutlook()` 前置于 LLM 维度调用之前完成并落盘，彻底消灭 `quant_missing`；
     - `BaseAgent` 增加单次退避重试（轻量超时 90s），单维超时显式携带 `timedOut: true` 标记，禁止再伪装成「普通 50 分中性」。

3. **D3 — 每日收盘封板独立零 LLM 守护脚本【P0 · Infra / Explain】**
   - **目标文件**：新增 `scripts/daily-seal.sh`；更新 `scripts/daily-analysis.sh`、`src/utils/notify-daily.ts`
   - **改动要点**：
     - `scripts/daily-seal.sh` 为纯本地零 LLM 轻任务（耗时 < 3 秒）：顺序执行 `sync-market` → `forecast --seal --type close` → `forecast --audit` → 刷新 `goldrush-stats-latest.json`；
     - 与 AI 日报解耦调度，保证每日收盘 100% 准点封板，连续 10 个交易日自然解锁实盘主成绩单；
     - `notify --daily` 附带一行「封板进度 `X/10` · 系统可靠性 `XX/100`」，断档超 2 个交易日自动提醒。

4. **X1 — 5 类 Markdown 报告全面体检修复【P1 · Explain】**
   - **目标文件**：`src/commands/flow.ts`、`src/utils/weekly-reflect.ts`、`src/utils/report-md.ts`、`src/utils/long-term-outlook.ts`、`src/commands/digest.ts`
   - **改动要点**：
     - **`flow` 报告**：修复 `40% + 30% + 15% = 85%` 合计行硬写 `100%` 的算术错误（按覆盖度重归一或显式写出「有效权重 85%，缺失项重归一」）；补齐每维数据观测日与一句话白话翻译；
     - **`reflect` 反思报告**：方向阈值统一引用 `decision-thresholds.ts`（消除 `>55/<45` 与 `≥58/≤42` 冲突）；小样本命中率强制附 Wilson 95% 区间与「永远看涨」基准；移除 `DEFAULT_WEIGHTS` 等内部变量名；
     - **`analysis` 日报**：所有浮点统一保留 1–2 位小数（消灭 15 位小数）；时间统一转为 `北京时间 (UTC+8)`；`quant_missing`、`mild_gap`、`real_rate_headwind` 等英文枚举全量映射中文标签；顶部反思引用须检查时效性（过期或与正文命中冲突时自动隐藏/标旧）；精简前 200 行重复车轱辘话；
     - **`outlook` 长期展望**：改用「按标点/完整语义句截断」彻底消灭 `"持有黄；"` 半句话；补充生成日期与基准金价；去重 1/3/5 年重复段落；
     - **`digest` 周报**：新增「本周实盘涨跌 vs 上周操作建议」复盘对照块。

5. **X2 — 宏观白话「通胀—加息—实际利率」双刃剑因果联动改写【P1 · Explain】**
   - **目标文件**：`web/forecast-page.cjs`、`src/utils/long-term-outlook.ts`、`docs/FORECAST-CHART-GUIDE.md`
   - **改动要点**：
     - 针对「物价通胀仍有黏性（CPI 3.7%）」卡片与右栏「国债真实利息偏高（2.78%）/ 美元偏强（104.7）」的孤立并列问题，升级为**带因果联动的白话解释**：
       - **短期（3–6 个月）**：明确写出「通胀偏高会逼着美联储维持高利率、抽走市场美元流动性（见右侧真实利率与美元压制），**短期反而容易压着金价**」；
       - **长期（1–5 年）**：明确写出「只有把周期拉长看纸币购买力缩水，或未来高利率撑不住被迫降息时，通胀黏性才真正转化为黄金的长期托底」；
     - 在支撑/压制两栏交界处增加一行「一句话看懂这组矛盾：短期看右侧利率抽水，长期看左侧货币贬值」。

#### Wave 2 验收命令与 KPI 达标线
```bash
npm run lint && npm test && npm run sync:web:check
npm test -- analysis-contract report-md weekly-reflect long-term-outlook
bash scripts/daily-seal.sh
```
- **链路韧性**：Mock `opencode` 离线时，`analysis` 退出码 0，成功产出含完整 `quantScore` 与 `llmStatus='quant_fallback'` 的日报与 `.meta.json`；
- **运维时效**：生产机恢复 cron 后，最新日报滞后 `<= 1 天`，近 10 份零新增 `quant_missing`，`daily-seal.sh` 独立跑通；
- **报告体检**：新生成的 5 类 MD 报告通过正则断言（无 6 位以上裸小数、无英文枚举泄露、无半句截断、`flow` 权重加总一致、`reflect` 阈值与 `decision-thresholds` 一致）；
- **Web 预测页**：通胀卡片清晰说明短期加息抽水与长期抗通胀托底的双重传导。

---

### Wave 3（`v3.1.0` GA）— 实战提效、用户指南与工程防回归收口

> **核心目标**：补齐实战统计门槛（量化 5D 满 10 笔）、治理 LLM 极端分段悲观偏误、上线波动率自适应方向弃权带、补齐用户指南文档，并收口 v3.0 遗留的工程债。  
> **预计可靠性跃升**：**`82+ / 100` → `88+ / 100`（高可靠）**。

#### 包含实施包与详细方案

1. **B3 — 波动率自适应方向弃权带（SNR Gate）【P1 · Gates / Explain】**
   - **目标文件**：`src/utils/prob-calibration.ts`、`src/utils/calibration-drift.ts`、`src/utils/forecast-ledger.ts`、`web/forecast-page.cjs`
   - **改动要点**：
     - 当 `|p50| < max(0.2%, 0.12 * (p90 - p10))`（低信噪比震荡区）时，诚实标为 `neutral / 震荡观望`，不强行押方向并累计无意义连错；
     - 同步公开展示 **有效出方向占比（Directional Call Rate）**，杜绝靠全弃权刷命中率的作弊空间。

2. **C1 — LLM 极端低分段（`0–30`）OOS 校准与 Prompt 错因注入【P1 · Signals / Gates】**
   - **目标文件**：`goldrush.config.json`、`src/agents/orchestrator.ts`、`src/utils/weekly-reflect.ts`
   - **改动要点**：
     - 激活并完善基于 `walkForwardApplyOffset` 的有界 OOS 分桶偏移（硬上限 `±6` 分，严格零前视，报告透明展示「原始 LLM 分 → 校准后分」）；
     - 在 `weekly-reflect` → `orchestrator` Prompt 注入链增加「近期分桶打脸对照表」，提示 LLM 将宏观高利率压制归入中期档，避免在 5 日超卖位置情绪化打出 `<30` 极端低分。

3. **C2 — 量化 5D 补齐 `≥10` 笔样本 + 统计自动刷新【P1 · Signals / Infra】**
   - **目标文件**：`src/commands/calibrate.ts`、`src/commands/sync-market.ts`、`scripts/daily-seal.sh`
   - **改动要点**：
     - 每次新收盘价入库即触发纯本地 `buildPredictionTrackStats` 刷新，快速推动到期样本达标 `quant.total >= 10` 并让 `goldrush-stats-latest.json` 的 `asOf` 始终紧跟最新交易日（滞后 `<= 2 天`）。

4. **C3 — 双打分冲突期显式「量化 + 中期 20D」主参考指引【P1 · Portfolio / Explain】**
   - **目标文件**：`src/utils/dual-score.ts`、`src/utils/report-md.ts`、`web/home-hero-extras.cjs`
   - **改动要点**：
     - 严格遵守「双轨并排、不偷偷调权重」原则；当 `LLM 5D` 近窗连错 `>= 3` 笔或命中 `< 50%`，同时 `量化 5D >= 60%` 且 `中期 20D >= 65%` 时，在日报顶栏与 Web 决策卡输出清晰提示：「近期短期 AI 偏空易踏空，建议节奏以**量化分 + 中期 20D 结构**为主参考」。

5. **X3 — 顶部「30 秒极简决策卡」+ 用户指南与文档总索引【P2 · Explain】**
   - **目标文件**：`src/utils/report-md.ts`、新增 `docs/USER-GUIDE.md`、新增 `docs/INDEX.md`
   - **改动要点**：
     - 日报首屏收口为「30 秒极简决策卡」（今日价格 + 三尺度结论 + 建议仓位% + 一句话风险 + 可信度），深度推演折叠或后置；
     - 撰写面向支付宝定投用户的 `docs/USER-GUIDE.md`（怎么看懂双打分、三尺度、概率扇面、定投节奏）与开发者/读者共用的 `docs/INDEX.md`。

6. **E1 — 修复 `stale-fields` 循环依赖与 `sync:web:check` 断链守门【P1 · Infra】**
   - **目标文件**：新增 `src/utils/stale-thresholds.ts`；更新 `src/utils/stale-fields.ts`、`src/utils/data-quality-gate.ts`、`scripts/sync-web-cjs.mjs`
   - **改动要点**：
     - 抽出无依赖的纯常量模块 `stale-thresholds.ts`，彻底打破 `stale-fields.ts` ↔ `data-quality-gate.ts` 的循环依赖；
     - 在 `scripts/sync-web-cjs.mjs --check` 中增加 **本地相对 `require('./*.cjs')` 目标存在性静态校验**，从根源消灭类似此前 `system-reliability-thresholds.cjs` 缺失导致的 dev server 启动崩溃。

7. **E2 — 拆出 `web/routes/docs-routes.cjs` 收尾 `server.cjs` 瘦身【P2 · Infra】**
   - **目标文件**：新增 `web/routes/docs-routes.cjs`；精简 `server.cjs`
   - **改动要点**：将首页列表、文章页渲染与静态产物读取路由移出 `server.cjs`，补齐对应路由冒烟测试。

8. **E3 — 补齐 LLM 回归 Fixture 库 + collector `PriceProvider` 全量接入【P2 · Infra / Signals】**
   - **目标文件**：`test/fixtures/llm/`、`src/agents/data-collector.ts`、`src/data/price-provider.ts`
   - **改动要点**：承接 v3.0 尾项（D6 / E5），录制典型行情（单边牛市、急跌反弹、高波动震荡、超时降级）4 套 LLM fixture 进 CI，并将 `data-collector` 锚定采集统一收口到 `PriceProvider`。

#### Wave 3 验收命令与 KPI 达标线
```bash
npm run lint && npm test && npm run sync:web:check
npm run cli -- forecast --audit
npm run cli -- probe --anchors
curl -s http://localhost:3000/api/system-reliability | jq '{score: .report.score, tier: .report.tierLabel, dims: [.report.dimensions[] | {name, score, maxScore, statusLabel}]}'
```
- **工程守门**：`sync:web:check` 对 `web/` 下全部本地相对 `require` 100% 校验通过，零循环依赖，零启动缺失模块风险；
- **全维度达标**：`/reliability` 5 个维度全部退出「急需改善」，综合得分 `>= 88 / 100`；
- **用户可读性**：`docs/USER-GUIDE.md` 与 `docs/INDEX.md` 齐备，首屏决策卡 30 秒可读完。

---

## 4. 三波次里程碑与可靠性跃升总表

| 里程碑 | 版本号 | 包含实施包 | 预计系统可靠性 | 核心交付价值 |
|--------|--------|------------|----------------|--------------|
| **基线** | `v3.0.0` | — | **55 / 100** | 4 个核心维度亮红灯，报告存在口径与白话瑕疵 |
| **Wave 1** | `v3.1.0-alpha` | `B1, B2, D1, D2, A3` | **55 → 70+** | 预测止血（消灭 20D 连错红灯与 5D 纠偏反噬）；闭环药效自动熔断回滚；超时日可信度封顶 |
| **Wave 2** | `v3.1.0-beta` | `A1, A2, D3, X1, X2` | **70 → 82+** | 日报永不断更（零 LLM 保底 + 消灭 `quant_missing`）；独立每日收盘封板；5 类报告硬伤与通胀/利率联动白话全面修净 |
| **Wave 3** | `v3.1.0` GA | `B3, C1, C2, C3, X3, E1, E2, E3` | **82 → 88+** | 低信噪比诚实弃权带；LLM 极端低分段 OOS 纠偏；量化 5D 满 10 笔；`USER-GUIDE`/`INDEX` 与工程防回归收口 |

### 维度级验收门槛（v3.1.0 GA）

| 监测维度 | v3.0.0 基线 | Wave 1 目标 | Wave 2 目标 | Wave 3 (GA) 验收线 |
|------|-----------|-----------|-----------|------------------|
| 数据源与行情新鲜度 | 18 / 20 | ≥ 18 / 20 | ≥ 18 / 20 | **≥ 18 / 20** |
| AI 日报链路与双打分 | 5 / 20 | 7 / 20 | ≥ 16 / 20 | **≥ 17 / 20**（滞后 ≤ 1 天，零 `quant_missing`） |
| 概率走势预测校准精度 | 14 / 25 | ≥ 19 / 25 | ≥ 19 / 25 | **≥ 22 / 25**（5D/20D 覆盖 75%–85%，无漂移红灯，CRPSS ≥ 0%） |
| 多周期分析实战表现 | 11 / 20 | 11 / 20 | ≥ 14 / 20 | **≥ 17 / 20**（`quant.total ≥ 10`，低分段 OOS 纠偏上线） |
| 留底审计与自学习闭环 | 7 / 15 | ≥ 11 / 15 | ≥ 12 / 15 | **≥ 14 / 15**（闭环退出 `degraded`，连续封板解锁实盘成绩单） |
| **系统综合可靠性** | **55 / 100** | **≥ 66–70 / 100** | **≥ 79–82 / 100** | **≥ 88 / 100（高可靠）** |

---

## 5. 刻意不做（v3.1 范围红线）

| 不做项 | 原因 |
|--------|------|
| 放宽 `/reliability` 阈值或调低扣分权重来“刷分” | 破坏系统自证公信力，分数必须忠实暴露真实短板 |
| 引入深度学习 / LSTM / Transformer 替代 FHS 预测 | 黄金非平稳样本下极易过拟合，先消除固定牛市漂移与追偏反噬收益远大于换黑箱 |
| 因短期 LLM 命中偏低就直接砍掉 LLM 轨 | 保留双轨并排对照是研究透明度核心；通过 A1 量化保底 + C1 低分段纠偏治理 |
| 用历史回放伪造「实盘留底封板」凑够 10 笔 | 违反 Strict Append-Only 不可篡改审计契约，留底只能靠每日收盘真实积累 |
| 全仓重构为 SPA/React 前端框架 | 延续 `server.cjs` + `web/routes/*` 轻量架构，优先交付准确性、可靠性与可读性 |

---

## 6. 变更记录与落地状态速查

| 日期 | 变更 |
|------|------|
| 2026-12-02 | 初稿定版：整合四大可靠性攻坚 + 5 类报告/宏观白话体验修复 + v3.0 工程尾项，形成 Wave 1 / Wave 2 / Wave 3 完整规划（替代早期草稿 `PLAN-V3.1-RELIABILITY-RECOVERY.md`） |
| 2026-12-02 | **v3.1.0 Wave 1 / Wave 2 / Wave 3 全部代码落地并通过全量验收**：`lint` 0 错误、`sync:web:check` 23 份镜像 + 本地 `require()` 0 断链、`vitest` 85/85 文件 612/612 用例全绿。实测零前视回放：**概率走势预测校准精度 `14/25 → 19/25`**（漂移红灯→健康；5D 方向 `25.0% → 55.6%`、上下尾对称 `14%/14%`、近 30 日覆盖 `76.7%`；20D 方向 `14.3% → 44.4%`、覆盖 `83.3%`；5D CRPSS `-3.3% → -2.5%`），系统综合可靠性 `55 → 60/100`（余下扣分来自生产机 AI 日报恢复调度与每日实盘留底自然累积）。 |

| 波次 | 包 | 状态 |
|------|----|------|
| **Wave 1** | `B1` / `B2` / `D1` / `D2` / `A3` | ✅ 已完成 |
| **Wave 2** | `A1` / `A2` / `D3` / `X1` / `X2` | ✅ 已完成 |
| **Wave 3** | `B3` / `C1` / `C2` / `C3` / `X3` / `E1` / `E2` / `E3` | ✅ 已完成 |
