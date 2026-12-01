# GoldRush — 黄金投资研究 Agent

一个 CLI 工具，一条命令自动采集金价数据、四维度分析、强制反驳、回测校准、主力动向监测，输出**短期+中长期双视角**策略报告。

面向通过**支付宝基金**做黄金中长期配置的个人投资者，同时兼顾短线参考。

---

## 快速开始

### 前置条件

- Node.js >= 20
- opencode CLI 已安装且可用（`opencode run` 能正常调用）
- （可选）Tavily API Key — 用于联网金融数据搜索

### 安装

```bash
git clone https://github.com/371684029/oh-my-gold-rush.git
cd oh-my-gold-rush
npm install
npm run build
```

仓库 `docs/` 内含历史投资日报（`goldrush-analysis-*.md` 及 `.meta.json`），用于回测、校准与 Web 报告站；克隆后即自带，**请勿**在 `.gitignore` 中忽略日报（见 `docs/REPO-ARTIFACTS.md`）。

### 配置（可选）

**环境变量**（或写入 `.env`，见 `.env.example`）：

```bash
# Tavily API（联网金融数据搜索，不配也能跑，会降级为空结果）
export TAVILY_API_KEY=your_tavily_api_key_here

# Webhook 告警（可选，也可写在 goldrush.config.json 的 alerts 段）
export GOLDRUSH_WEBHOOK_URL=
export GOLDRUSH_WEBHOOK_TYPE=generic   # generic | dingtalk | wecom

# opencode CLI 路径（非默认安装位置时）
export GOLDRUSH_OPENCODE_BIN=opencode
```

**`goldrush.config.json`**（仓库根目录，可选，缺省全部走默认值）：

```jsonc
{
  // LLM 模型（单一配置，所有 Agent 共用）
  // null     = 不传 -m，继承 opencode CLI 默认模型（~/.config/opencode/opencode.jsonc 的 model）
  // "p/m"    = 字符串写法 "providerID/modelID"
  // { … }    = 对象写法 { "providerID": "…", "modelID": "…" }
  "model": null,
  "search": { "tavilyApiKey": "", "defaultResults": 5 },
  "database": { "path": "./data/goldrush.db" },
  "alerts": { "webhookUrl": "", "webhookType": "generic" }
}
```

- 旧配置写法 `llm.models` / `models`（八个 Agent 各配一个模型）仍兼容，会收口为单一 `model`（取首个有效项）。
- `model: null` 时实际生效的是 opencode CLI 自身默认模型，`run-manifest` 会记录生效结果。

### 运行

```bash
# 默认仪表盘 — 一眼看懂（金价 + 研判 + 主力 + 建议）
node dist/index.js

# 实时金价
node dist/index.js price

# 综合分析报告（默认双视角 + 信号一致性 + 人话建议）
node dist/index.js analysis

# 导出 Markdown 投资日报
node dist/index.js analysis --md

# 主力动向监测（CFTC 持仓 + ETF 资金流 + 央行购金 + 背离检测）
node dist/index.js flow

# 导出主力监测日报
node dist/index.js flow --md

# 基金对比分析
node dist/index.js fund

# 首次回填历史（无需 Tavily，Yahoo 日线）
node dist/index.js init-history --days 60

# 首次回填主力数据
node dist/index.js flow --init
```

建议设置 alias 方便使用：

```bash
alias goldrush="node /path/to/goldRush/dist/index.js"
goldrush                    # 默认仪表盘
goldrush price
goldrush analysis
goldrush flow
```

---

## 命令一览

| 命令 | 说明 |
|------|------|
| `goldrush` | **默认仪表盘**（金价 + 最新研判 + 主力动向 + 操作建议） |
| `goldrush price` | 实时金价速查，自动存 SQLite |
| `goldrush analysis` | 综合分析报告（四维度+反驳+情景+双轨策略+信号一致性+人话建议） |
| `goldrush analysis -H short` | 仅短期视角（日线/入场止损） |
| `goldrush analysis -H mid` | 仅中长期视角（周线/定投加减仓） |
| `goldrush analysis --json` | JSON 格式输出 |
| `goldrush analysis --md` | 保存报告为 Markdown 到 docs/ 目录（建议提交 git 留存） |
| `goldrush analysis --detail` | 终端输出完整版（默认精简） |
| `goldrush flow` | **主力动向监测**（CFTC + GLD ETF + 央行购金 + 背离检测） |
| `goldrush flow --init` | 首次回填 CFTC + GLD 全部历史数据 |
| `goldrush flow --json` | JSON 格式输出 |
| `goldrush flow --md` | 主力日报写入 docs/ |
| `goldrush fund` | 黄金基金对比（费率/溢价/定投信号） |
| `goldrush calibrate` | 回测校准（历史准确率统计） |
| `goldrush calibrate --days 90` | 回顾 90 天 |
| `goldrush calibrate --tearsheet` | 区间收益分布 + **纸面权益回放**（日频不重叠 + MaxDD，策略 vs 满仓 vs 半仓） |
| `goldrush calibrate --brier` | **情景概率 Brier 校准**（预报上行概率 vs 实际上涨频率） |
| `goldrush calibrate --md` | 导出 Tearsheet / IC / walk-forward / Brier 到 docs/ |
| `goldrush calibrate --walk-forward-apply-offset` | walk-forward 应用训练窗分桶偏移（见 `calibrate --help`） |
| `goldrush snapshot` | 手动保存当日数据快照 |
| `goldrush init-history` | Yahoo GC=F 回填 60 天 |
| `goldrush history` | 查看历史金价/报告/基金 |
| `goldrush diff <dateA> <dateB>` | 对比两日报告变化 |
| `goldrush digest --days 7` | 周期摘要（均分、跳变） |
| `goldrush reflect --days 14 --md` | 周末预测错因反思（打脸分桶+下周清单） |
| `goldrush notify --test` | Webhook 连通性测试 |
| `goldrush outlook` | **1/3/5 年长期档**（配置向·慢变量；`outlook --md` 写 docs） |
| `goldrush path` | **概率路径扇形**（5/20 日 P10/P50/P90 SVG，纯本地；`analysis --md` 同步） |

---

## 架构

```
用户 CLI 命令
    │
    ▼
Commander.js (命令路由)
    │
    ▼
Orchestrator (编排层)
    │
    ├──→ 数据采集层
    │     ├── Tavily 搜索 (LLM 提取金价/美元/美债)
    │     ├── Yahoo Finance 直连 (GC=F/DXY 实时价, A级锚定源)
    │     ├── CFTC.gov ZIP 解析 (COT 持仓报告, 周度)
    │     └── SPDR CSV 解析 (GLD ETF 持仓, 日度)
    │
    ├──→ 数据验证层
    │     ├── 多源交叉验证 (Yahoo锚定 + Tavily多源)
    │     ├── 来源分级 (A/B/C)
    │     └── Yahoo A级源注入 → 置信度 46%→65%+
    │
    ├──→ 主力动向层 (纯本地计算, 不依赖 LLM)
    │     ├── CFTC 持仓评分 (非商业净多百分位 + 趋势)
    │     ├── GLD ETF 资金流评分 (5日/20日持仓变化)
    │     ├── 央行购金信号 (PBOC 月度储备)
    │     ├── 背离检测 (价-仓-量 背离)
    │     └── 综合主力评分
    │
    ├──→ 四维度分析 (LLM)
    │     ├── 技术面 (本地 MA/RSI/MACD + LLM 解读)
    │     ├── 基本面 (美元/美债/美联储)
    │     ├── 情绪面 (注入本地主力数据替代 LLM 猜测)
    │     └── 基金面 (费率/溢价/估值水位)
    │
    ├──→ 强制反驳 Agent (独立 session)
    │
    └──→ 综合编排 Agent
          注入校准上下文 + 三情景分析 + 尾部风险
          输出双轨策略 + 信号一致性 + 人话建议
```

---

## 核心设计

### 数据源

| 数据源 | 方式 | 频率 | 用途 | 现网可达性（阿里云） |
|--------|------|------|------|---------------------|
| Tavily 搜索 | LLM 提取 | 按需 | 金价/美元/美债/新闻 | 需 `TAVILY_API_KEY` |
| **Yahoo Finance** | HTTP 直连（零 LLM） | 实时/日线 | GC=F / DXY / 10Y / GLD 份额 | ⚠️ 部分机房超时，有瀑布回落 |
| **gold-api.com** | HTTP 直连 | 实时 | XAU 现货锚定 | ✅ |
| **新浪财经** | `hq.sinajs.cn` | 实时 | 纽约金 `hf_GC`、美元指数等 | ✅ |
| **LBMA** | JSON 历史定盘 | 日度 | 金价历史回填（Yahoo 失败时） | ✅ |
| **CFTC.gov** | ZIP + 本地解析 | 周度 | COT 持仓（黄金 088691） | ✅ |
| **SPDR / Yahoo GLD** | CSV / quoteSummary | 日度 | GLD 持仓吨数 | ⚠️ 官网 SPA/Yahoo 常失败 |
| PBOC / 公开页 | 启发式解析 | 月度 | 中国央行黄金储备 | ⚠️ 页面结构易变，可能为空 |

**锚定瀑布（`src/data/live-anchors.ts` + `yahoo-live.ts`）**：Yahoo → gold-api / 新浪 / LBMA / FRED（FRED 在部分机房亦超时）。LLM 提取失败或为 0 时，用直连锚定补齐，**禁止把 0 当有效金价入库**。

### 主力动向监测 (`goldrush flow`)

纯本地计算，不依赖 LLM。追踪三大维度：

| 维度 | 数据 | 评分逻辑 |
|------|------|----------|
| CFTC 投机持仓 | 非商业净多头 | 历史百分位 (40%) + 趋势 (30%) + 极端信号 (20%) |
| GLD ETF 资金流 | 日度持仓变化 | 5日趋势 (40%) + 20日趋势 (30%) + 持仓水位 (20%) |
| 央行购金 | PBOC 月度储备 | 连续增持月数 (50%) + 月度变化 (30%) |

综合评分 = 0.40×CFTC + 0.30×ETF + 0.15×央行 + 0.15×其他。

### 信息可靠性

1. **多源 A 级锚定** — Yahoo / gold-api / 新浪 / LBMA 直连，不依赖 LLM 编造
2. **来源分级** — A级(交易所/央行/官方) > B级(财经媒体) > C级(自媒体)
3. **3源交叉验证** — 同一数据尽量多源；单源标注 `single_source`
4. **零值防线** — `parseMarketData` / `saveSnapshot` / `forwardFillCloses` 拒绝 `0` 与 `N/A` 污染历史
5. **中英文双搜 + 反向核查** — 降低信息茧房与乐观偏差

### 强制反驳机制

正常分析天然偏乐观。强制反驳 Agent 独立运行，专门找看空论据：

```
四维度分析 → 初步评分 70 分
    ↓
反驳 Agent (看不到综合评分，避免锚定)
    ↓
看空力度 42/100，反驳强度 moderate
    ↓
评分修正: 70 → 64 (下调 6 分)
    ↓
最终输出: 64 分 + 反驳摘要 + 尾部风险 + 信号一致性 + 人话建议
```

### 信号一致性检查

四维度方向一致性检测：

| 一致性 | 标记 | 含义 |
|--------|------|------|
| 4/4 一致 | ✅ 强一致 | 全部维度同方向 |
| 3/4 一致 | ⚠️ 中等 | 1个维度唱反调 |
| ≤2/4 一致 | 🔴 弱 | 方向分歧，谨慎参考 |

### 人话分数映射

| 评分 | 建议 |
|------|------|
| 0-30 | 🔴 暂停定投，等待评分回升至 45 以上 |
| 30-45 | 🟠 放慢定投节奏，不加仓 |
| 45-55 | 🟡 维持基础定投，按日历执行 |
| 55-75 | 🟢 维持定投；急跌可小幅加码，高位不追 |
| 75-100 | 🔵 可适度加码，但高位不追、设好止盈 |

### 双视角输出

| 维度 | 短期 | 中长期 |
|------|------|--------|
| 时间框架 | 日线/小时线 | 周线/月线 |
| 持仓周期 | 数天~2周 | 1~6个月 |
| 推荐品种 | 518880 场内ETF | 000216/002610 联接基金 |
| 策略核心 | 入场点位、止盈止损 | 定投节奏、加减仓 |
| 风控方式 | 固定止损 3-5% | 估值止盈、仓位管理 |

### 长期档（1 / 3 / 5 年，配置向）

与「中长期周线策略」不同：这是 **多年配置档位**，见 [docs/LONG-TERM-OUTLOOK.md](./docs/LONG-TERM-OUTLOOK.md)。

| 原则 | 说明 |
|------|------|
| 慢变量主导 | 3/5 年几乎不吃当日技术与 overall 短线分 |
| 不吓人 | 累计参考区间硬顶约 ±35%；**low 置信不展示点位** |
| 可操作 | `overweight` / `neutral` / `underweight` + 定投文案（非清仓） |
| 防乱翻 | 相对上一报告平滑 |

```bash
node dist/index.js outlook          # 按最新 analysis 重算
node dist/index.js outlook --md     # docs/goldrush-outlook-latest.md
```

### 双打分制（LLM + 量化并行，健全版）

`analysis` 同时跑**两套独立分数**，始终并排展示，**不合成一个黑箱分**。详见 [docs/DUAL-SCORE.md](./docs/DUAL-SCORE.md)。

| 轨道 | 路径 | 特点 |
|------|------|------|
| **LLM 分** | 四维 → 反驳 → 校准偏移 → `overall.score` | 可读叙事，有随机性 |
| **量化分** | 本地因子加权 → `overall.quantScore` + 因子明细 | 零 LLM，可复现 |

**冲突规则**（`src/utils/dual-score.ts`）：

| 条件 | 操作 |
|------|------|
| \|LLM−量化\| ≤ 8 且同向 | 可参考综合结论 |
| 微偏同向 | 叙事看 LLM，结构可参考量化 |
| **\|Δ\| > 15** 或方向相反或四维弱一致 | **操作弃权：维持定投**（两套分仍展示） |
| 数据门禁红档 | 优先关闭操作（与双分无关） |

**不**在冲突时自动抬高某一侧权重；谁更准看 `calibrate` 分轨统计。

```
综合研判(LLM): 📈 67/100
🔢 量化评分: 63/100 | 偏差=LLM偏高 +4 | 策略=both
  （因子表：trend/rsi/macd/flow/dxy/tips/…）
```

量化因子权重：`src/indicators/quant-score.ts` 的 `DEFAULT_WEIGHTS`（**总和=1.0**；`event_heat` 默认 **0**；无效因子可置 0 后归一）。

### 仓位推荐 + 历史预测对错（Web 日报）

完整说明见 **[docs/POSITION-AND-TRACK.md](./docs/POSITION-AND-TRACK.md)**。

### 可信度一览与评分区间

- 日报 / Web 顶部：**可信度 0–100**（操作可信，非涨跌准确率）+ **评分区间**（如 55–67）+ **三行看懂**
- 合成因子：门禁、双分、四维一致、校准样本、滚动命中
- 搜索原文：`docs/search-raw/YYYY-MM-DD.json`（30 天，审计 LLM 抽价）

完整说明见 **[docs/RELIABILITY.md](./docs/RELIABILITY.md)**。

### 后续规划（金融工程 / 业界）

风险约束仓位 v2、纸面 MaxDD、Regime 命中、因子 IC、walk-forward 等 **规划与反模式** 见：

→ **[docs/ROADMAP-FINENG.md](./docs/ROADMAP-FINENG.md)** · 摘要索引 [docs/OPTIMIZATION.md](./docs/OPTIMIZATION.md) v1.8 · 决策质量总清单 [docs/DECISION-QUALITY.md](./docs/DECISION-QUALITY.md) · 2026-11 审计 [docs/OPTIMIZATION-2026-11.md](./docs/OPTIMIZATION-2026-11.md)

`analysis --md` 额外输出两块，并写入供 Web 读取：

| 功能 | 模块 | 展示 |
|------|------|------|
| **当前仓位推荐** | `position-recommend.ts` | 相对计划黄金仓 0–100%；定投层/波段层；门禁红上限 35%、双分冲突 ≤50% |
| **历史预测对错** | `prediction-track.ts` | LLM/量化 5 日方向命中、高/低分段涨概率、冲突日、分桶表、近 12 日明细 |

- JSON：`docs/goldrush-stats-latest.json`（每次 analysis 刷新）
- Web 首页：统计卡「LLM命中 / 量化命中 / 建议仓位」+ 面板
- Web 文章页：预测仪表盘下方同款面板
- 旧日报无仓位小节时：Web 按分数**粗推**档位（标注旧报告）

> 仓位百分比均相对于你预设的「黄金计划仓」=100%，不是总资产杠杆；命中率非业绩承诺。

### 回测校准闭环（分轨）

```bash
node dist/index.js calibrate --days 90 --detail
```

- **LLM 分桶** + **量化分桶**（独立）
- 方向命中率（>55 预测涨 / <45 预测跌）
- 冲突日若跟 LLM / 跟量化各自命中次数
- **排除**无效金价、报告数据红档样本

校准上下文仍会注入综合编排 prompt（LLM 分区间历史涨概率）。

### 纸面权益回放与情景校准（2026-11）

回答两个此前没有数字的问题：

**「按建议操作会怎样？」** —— `calibrate --tearsheet` 输出日频不重叠的纸面权益回放（决策日收盘 → 次日收益，无前视；仓位优先用入库的推荐仓位，旧报告按分数映射近似并标注）：

```bash
node dist/index.js calibrate --tearsheet --days 120
# 📈 纸面权益回放（日频不重叠 · 决策日收盘 → 次日收益）
#   策略(推荐仓位)  累计 +1.67% · MaxDD 7.4%
#   满仓持有        累计 -0.40% · MaxDD 18%
#   固定50%标配     累计 +0.38% · MaxDD 9.1%
```

**「情景概率报得准吗？」** —— `calibrate --brier` 对三情景中的上行概率做 Brier 校准（含气候学基准、技巧分、可靠性分桶）。2026-11 实测技巧分为负（预报概率接近噪音），因此情景概率只作叙事参考、不进仓位。完整读数与改进方向见 [docs/OPTIMIZATION-2026-11.md](./docs/OPTIMIZATION-2026-11.md)。

> 纸面权益为简化模拟（不计费率滑点），单段行情不构成策略有效的统计证据；非投资业绩承诺。

### 数据新鲜度门禁（2026-11）

门禁在「无金价 / 锚定偏差 / 低置信度」之外新增**新鲜度 SLA**：伦敦金 `verifiedAt` >48h 未更新降黄（覆盖正常周末）、>96h 硬拦红档（连续多日采集失败或来源停更）；可选字段 >7 天提示。绿灯要求无任何新鲜度提示，旧报价不再能凭「数字合法」混进高可信报告。

---

## Web 报告展示

启动内置 HTTP 服务即可在浏览器查看所有报告：

```bash
node server.cjs
# → http://localhost 或服务器 IP: http://106.14.92.235
```

**Web 特性**：
- 🏠 首页：最新研判 + 历史报告列表 + 搜索/排序
- 🟢🟡🔴 **数据质量点**：列表/英雄卡置信度色点（旧报按 conf 推断）
- 📊 **30秒速读卡片**：评分 + 操作建议 + 门禁标签
- 📈 **预测仪表盘**：大号评分 + 校准 + 三情景 + **双打分横幅**
- ⚖️ 冲突日展示「操作弃权 · 维持定投」
- 📁 **智能折叠**：默认只展开策略+情景
- 🏦 **主力仪表盘**：CFTC/ETF/央行 评分条

### 每日定时分析

已在服务器设置每日自动执行分析并生成 Markdown 报告（cron，以服务器实际为准）：

```bash
crontab -l
# 现网示例（可能随运维调整）：
# 0 10 * * * cd /root/git/goldRush && ./scripts/daily-analysis.sh >> logs/cron.log 2>&1
```

日志在 `logs/daily-YYYY-MM-DD.log` / `logs/cron.log`，报告写入 `docs/`（分析日报 + 主力监测日报）。

**周日额外**：同一脚本会跑 `digest --md` 与 `reflect --md`（预测错因反思，见 `docs/WEEKLY-REFLECT.md`）。

---

## 本地数据存储

SQLite 数据库自动创建在 `data/goldrush.db`：

| 表 | 用途 |
|----|------|
| `gold_prices` | 每日金价快照（伦敦金/上海金/ETF/美元/美债） |
| `fund_nav` | 基金净值快照（000216/002610 等） |
| `institutional_flows` | **主力动向数据**（CFTC持仓/GLD持仓/PBOC储备） |
| `analysis_reports` | 分析报告存档（含完整 JSON） |
| `scenario_features` | 市场特征向量（含主力维度，用于历史模式匹配） |
| `search_cache` | 搜索缓存（5分钟内免重复请求） |

每次运行 `price`、`analysis` 或 `flow` 自动存数据，无需手动操作。

---

## 技术指标

本地计算，100% 客观，不依赖 LLM：

| 指标 | 实现 | 用途 |
|------|------|------|
| MA5/MA20/MA60 | `src/indicators/ma.ts` | 均线趋势、金叉死叉 |
| RSI(14) | `src/indicators/rsi.ts` | 超买超卖信号 |
| MACD | `src/indicators/macd.ts` | 动量方向、金叉死叉 |
| 布林带 | `src/indicators/bollinger.ts` | 波动区间、%B |
| 历史百分位 | `src/indicators/percentile.ts` | 估值水位判断 |
| **主力信号** | `src/indicators/flow-signal.ts` | CFTC/ETF/央行评分 + 背离检测 |

数据积累 20 天后技术指标自动生效，注入技术面 Agent prompt。

---

## 项目结构

```
goldRush/
├── src/
│   ├── index.ts              # CLI 入口 (Commander.js)
│   ├── commands/
│   │   ├── dashboard.ts      # [新] 默认仪表盘
│   │   ├── price.ts          # 实时金价
│   │   ├── analysis.ts       # 综合分析报告 (含主力+一致性+人话)
│   │   ├── flow.ts           # [新] 主力动向监测
│   │   ├── fund.ts           # 基金对比
│   │   ├── calibrate.ts      # 回测校准
│   │   ├── snapshot.ts       # 数据快照
│   │   └── history.ts        # 历史数据
│   ├── agents/
│   │   ├── base.ts           # Agent 基类 (opencode CLI)
│   │   ├── data-collector.ts # 数据采集 + Tavily 搜索
│   │   ├── validator.ts      # 信息验证 (含 Yahoo 锚定源注入)
│   │   ├── analysis-agents.ts# 四维度 Agent (情绪面注入主力数据)
│   │   ├── rebuttal.ts       # 强制反驳 Agent
│   │   └── orchestrator.ts   # 综合编排 Agent
│   ├── data/
│   │   ├── live-anchors.ts   # 多源实时锚定 (gold-api/新浪/LBMA/FRED)
│   │   ├── yahoo-live.ts     # Yahoo 实时价 + 锚定回落
│   │   ├── yahoo-gold-history.ts # Yahoo 日线 + LBMA 历史回落
│   │   ├── cftc-grabber.ts   # CFTC COT 报告采集
│   │   ├── etf-grabber.ts    # GLD 吨数（东财新闻优先）
│   │   ├── pboc-grabber.ts   # PBOC 储备（东财搜索）
│   │   ├── eastmoney-search.ts # 东财 JSONP 搜索
│   │   ├── search-router.ts  # Tavily 搜索封装及路由
│   │   └── tavily-client.ts  # Tavily API 客户端
│   ├── db/
│   │   ├── index.ts          # SQLite 初始化 (含 institutional_flows)
│   │   ├── gold-prices.ts    # 金价 CRUD
│   │   ├── institutional-flows.ts # [新] 主力数据 CRUD
│   │   ├── fund-nav.ts       # 基金净值 CRUD
│   │   ├── reports.ts        # 报告存档 CRUD
│   │   ├── scenario-features.ts # 特征向量 CRUD (含主力维度)
│   │   ├── search-cache.ts   # 搜索缓存
│   │   └── calibration.ts    # 校准回测逻辑
│   ├── indicators/
│   │   ├── ma.ts / rsi.ts / macd.ts / bollinger.ts / percentile.ts
│   │   └── flow-signal.ts    # [新] 主力信号计算
│   ├── types/
│   │   ├── institutional.ts  # [新] 主力数据类型
│   │   └── ...
│   └── utils/
│       ├── ensure-flows.ts   # [新] 主力数据自动补齐
│       ├── plain-advice.ts   # [新] 人话建议 + 信号一致性
│       └── ...
├── web/
│   └── article-collapse.cjs  # Web 智能折叠 (只展开策略+情景)
├── server.cjs                # Web 服务 (端口80, 含新仪表盘)
├── data/goldrush.db          # SQLite (自动创建)
├── docs/                     # 报告存档
│   ├── FLOW-PLAN.md          # 主力监测设计规划
│   ├── OPTIMIZATION.md       # 优化路线图 (五维度)
│   └── ROADMAP-FINENG.md     # 金融工程/业界借鉴后续
├── scripts/daily-analysis.sh # 每日定时分析 (含 flow --md)
└── package.json
```

---

## 技术栈

| 组件 | 选型 | 原因 |
|------|------|------|
| 语言 | TypeScript | 类型安全 |
| CLI | Commander.js | 成熟稳定 |
| LLM | opencode CLI | Go 套餐 $10/月封顶 |
| 搜索(联网) | Tavily | 金融分类搜索、内容提取 |
| 实时数据 | **Yahoo Finance API** | 免费、零 LLM、A 级锚定源 |
| 持仓数据 | **CFTC.gov + SPDR** | 官方数据、本地解析 |
| 数据库 | SQLite (better-sqlite3) | 零配置、本地、够用 |
| 终端输出 | chalk + cli-table3 | 表格+颜色 |
| 报告展示 | 内置 HTTP 服务 (server.cjs) | 端口80 仪表盘+折叠 |

---

## 开发

```bash
# 开发模式（直接运行 TS）
npm run dev -- price

# 编译
npm run build

# 类型检查
npm run lint

# 测试
npm test
```

---

## 文档

| 文档 | 内容 |
|------|------|
| [docs/DUAL-SCORE.md](./docs/DUAL-SCORE.md) | **双打分机制**（冲突规则、分轨校准、因子） |
| [docs/HORIZONS.md](./docs/HORIZONS.md) | **短/中/长三期尺度**（中期慢变量、命中分轨） |
| [docs/DECISION-QUALITY.md](./docs/DECISION-QUALITY.md) | **2026-07 决策质量待办总清单**（改分/命中/Web 先读） |
| [docs/LONG-TERM-OUTLOOK.md](./docs/LONG-TERM-OUTLOOK.md) | **1/3/5 年长期档**（慢变量、配置向、防吓人区间） |
| [docs/POSITION-AND-TRACK.md](./docs/POSITION-AND-TRACK.md) | **仓位推荐 + 历史预测对错**（Web 统计面板） |
| [docs/RELIABILITY.md](./docs/RELIABILITY.md) | **可信度一览 / 评分区间 / 搜索原文存档** |
| [docs/ROADMAP-FINENG.md](./docs/ROADMAP-FINENG.md) | **金融工程 + 业界借鉴后续包**（仓位 v2 / MaxDD / IC…） |
| [docs/OPTIMIZATION-2026-11.md](./docs/OPTIMIZATION-2026-11.md) | **2026-11 审计轮**（三轴可优化项清单：准确性/数据/收益风险） |
| [docs/DATA-QUALITY.md](./docs/DATA-QUALITY.md) | **数据质量**（零价/门禁/锚定/Web 色点） |
| [docs/FORECAST-CHART-GUIDE.md](./docs/FORECAST-CHART-GUIDE.md) | **走势预测图**（`/forecast` 数据血缘、算法、局限与用法） |
| [docs/REPO-ARTIFACTS.md](./docs/REPO-ARTIFACTS.md) | **仓库产物**（日报入库策略、`search-raw` 忽略说明） |
| [docs/PLAN-V2.9-NEXT.md](./docs/PLAN-V2.9-NEXT.md) | **v2.9 规划与落地对照** |
| [docs/PLAN-V3.0-NEXT.md](./docs/PLAN-V3.0-NEXT.md) | **v3.0 规划**（数据准确、预测对齐、可靠性闭环） |
| [docs/FLOW-PLAN.md](./docs/FLOW-PLAN.md) | 主力动向监测设计规划 |
| [docs/OPTIMIZATION.md](./docs/OPTIMIZATION.md) | 优化路线图（五维度 + 完成状态；链到 FINENG） |
| [AGENTS.md](./AGENTS.md) | 开发/运维约定（硬规则、出站源） |
| [IMPROVEMENTS.md](./IMPROVEMENTS.md) | 多轮体检与修复存档 |
| [CORRECTNESS-SPEC.md](./CORRECTNESS-SPEC.md) | 正确率与风险暴露规范 |
| [ARCHITECTURE.md](./ARCHITECTURE.md) | 架构决策记录 |
| [PLAN.md](./PLAN.md) | 完整项目规划（偏早期） |
| [METHODOLOGY-DEEP-DIVE.md](./METHODOLOGY-DEEP-DIVE.md) | 金融 AI 方法论 |
| [PARADIGMS.md](./PARADIGMS.md) | 金融 Agent 范式参考 |

---

## 版本记录

### v3.0.0（2026-12）

- 数据：**Snippet 对账** 进黄档门禁 + meta `snippetAudit`；`sync-market --check` DB↔jsonl 对账
- 预测：meta **`pathForecastMismatch`**（path vs `/forecast` 5D P50）；页上 **dataSource / priceSource / N_eff**
- 可靠性：冷启动封顶 **40** 分；阈值见 `system-reliability-thresholds.ts`
- 工程：`analysis-md-export` 单一写出；`REPO-ARTIFACTS` 定稿 jsonl/封板入库
- 规划全文：`docs/PLAN-V3.0-NEXT.md`

### v2.9.0（2026-12）

- CI：`lint` + `test` + `sync:web:check`；PR 模板
- LLM：`llm-backend` + `GOLDRUSH_OPENCODE_BIN`；`analysis --detail` 默认精简输出
- 决策：情景概率气候学收缩；`calibrate --walk-forward-apply-offset`；digest 纸面权益摘要
- 数据：`snippet-price-audit`、`price-provider` 瀑布
- Web：meta `staleFields`、首页 hero regime/stale
- 规划全文：`docs/PLAN-V2.9-NEXT.md` · 下一版：**`docs/PLAN-V3.0-NEXT.md`**（数据准确 / 预测对齐 / 可靠性）

**日报产物**：`docs/goldrush-analysis-*.md` / `.meta.json` 与 flow 日报**应入库**供回测与 Web 对齐（见 `docs/REPO-ARTIFACTS.md`）；仅 `docs/search-raw/` 默认忽略。

---

## 注意事项

- 本工具仅供投资研究参考，**不构成投资建议**
- LLM 分析存在固有局限；**优先看数据质量门禁与双打分是否冲突**
- 报告中的「数据置信度」、红/黄/绿门禁、双分偏差需优先阅读
- 若出现「价格为 0 / 数据真空」：见 `docs/DATA-QUALITY.md`；检查 opencode、Tavily、出站
- `calibrate` 建议积累 20 天以上**有效**金价；坏样本/红档会自动排除
- 纸面权益 / 命中率 / Brier 均为研究统计，**不是业绩承诺**；样本不足 10 次不具统计意义
- Tavily API 免费额度约 1000 次/月
- 主力：`flow --init` 回填 CFTC；**GLD/PBOC 优先东财新闻解析**（现网可用）；失败不编造
