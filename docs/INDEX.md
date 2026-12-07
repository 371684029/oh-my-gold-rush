# 📚 GoldRush 项目文档总导航（INDEX）

> **当前版本**：`v3.1.0`  
> 按「**先用起来 → 搞懂原理 → 看清技术 → 追踪版本**」整理全仓文档；新老专题与历史规划全部归档可查，无需在几十份文件里翻找。

---

## 🌟 核心主文档（推荐按身份直达）

| 文档 | 适合谁看 | 一句话内容 |
|------|---------|-----------|
| **[🗺️ 图解手册（DIAGRAMS.md）](./DIAGRAMS.md)** | 所有人（一图速览） | 9 张 Mermaid 矢量图：**项目架构图 · 代码导读图（含 5 条速读路线）· 金融原理图** |
| **[🧭 使用指南（USER-GUIDE.md）](./USER-GUIDE.md)** | 普通投资者 / 首次上手 | 3 分钟读懂 30 秒决策卡、双打分、三周期、走势预测图、可靠性体检与 A/C 类基金选择 |
| **[🧠 原理篇（PRINCIPLES.md）](./PRINCIPLES.md)** | 投资者 & 研究者 | 用大白话讲透先锚定后搜索、双打分、八维正交、通胀“双刃剑”、防钓鱼、对数 FHS 预测与风控自证原理 |
| **[🛠️ 技术篇（TECH-ARCHITECTURE.md）](./TECH-ARCHITECTURE.md)** | 开发者 & 运维者 | v3.1.0 系统架构图、159 TS / 45 Web CJS 目录、23 份单源镜像同步、16 个 CLI 命令、Web 路由与定时运维 |
| **[📜 版本篇（VERSIONS.md）](./VERSIONS.md)** | 所有人 | v1.x → v3.1.0 完整版本时间线、每代核心改动与当前系统健康快照 |

---

## 1. 投资者实战专题

- [走势预测图解读指南](./FORECAST-CHART-GUIDE.md) — `/forecast` 图表元素、三层数据血缘、算法步骤与使用边界
- [三个时间尺度（短 / 中 / 长）](./HORIZONS.md) — 5 日、1–3 个月、1/3/5 年口径差异与各自怎么用
- [双打分机制（LLM × 量化）](./DUAL-SCORE.md) — 双轨并排展示、冲突克制与分轨校准细则
- [仓位推荐与历史预测对账](./POSITION-AND-TRACK.md) — 相对计划黄金仓 0–100%、风控刹车与预测对错统计面板
- [操作可信度卡片](./RELIABILITY.md) — 单日可信度 0–100、评分区间半宽与搜索原文存档
- [长期 1/3/5 年展望规则](./LONG-TERM-OUTLOOK.md) — 慢变量主导、配置档位与防日度抖动平滑
- [较昨日 Δ 归因与研究卫生](./DAILY-DELTA.md) — 差分速读、因子 IC 与 Walk-Forward 样本外校验
- [周末错因反思机制](./WEEKLY-REFLECT.md) — 周日复盘打脸原因并回灌下周研判

---

## 2. 数据质量、工程规范与运维守则

- [数据质量硬规则](./DATA-QUALITY.md) — 零 LLM 直连锚定、零值防线、红/黄/绿门禁与新鲜度 SLA
- [决策质量总清单](./DECISION-QUALITY.md) — 口径单一来源、Wilson 置信区间与“永远看涨”基准规范
- [仓库产物与数据入库规范](./REPO-ARTIFACTS.md) — 哪些日报/JSONL 必须提交 Git、哪些仅本地留存
- [Web 路由模块说明](../web/routes/README.md) — `docs-routes` / `forecast-routes` / `reliability-routes` 三域拆分
- [开发与运维硬约定（AGENTS.md）](../AGENTS.md) — 全仓不可破坏的工程红线与出站源现状

---

## 3. 版本详细规划归档（按时间倒序）

> 精简总览请直接看 **[📜 版本篇（VERSIONS.md）](./VERSIONS.md)**；下方保留各版本完整实施规格与验收记录：

| 版本 | 规划文档 | 核心主题 |
|------|---------|---------|
| **v3.1** | [PLAN-V3.1-NEXT.md](./PLAN-V3.1-NEXT.md) | 可靠性跃升、去漂移止血、零 LLM 保底日报、通胀双刃剑与三波收口（已全部完成） |
| **v3.0** | [PLAN-V3.0-NEXT.md](./PLAN-V3.0-NEXT.md) | 数据核对、路径对齐、`/reliability` 体检闭环与路由拆分 |
| **v2.9** | [PLAN-V2.9-NEXT.md](./PLAN-V2.9-NEXT.md) · [封板闭环详案](./PLAN-V2.9-FORECAST-SNAPSHOT-FEEDBACK.md) | 瞬时一致 · 成长一致 · 信任一致、不可篡改封板账本与 CI |
| **v2.7/2.8** | [PLAN-V2.7-EXPLAINABILITY-AUTOCAL.md](./PLAN-V2.7-EXPLAINABILITY-AUTOCAL.md) | 非金融白话解读与分宏观体制在线自动纠偏 |
| **v2.6** | [PLAN-V2.6-SYSTEM-OPTIMIZATION.md](./PLAN-V2.6-SYSTEM-OPTIMIZATION.md) | 全链路校准闭环、宏观预期差、单源同步与熔断器 |
| **v2.5** | [PLAN-V2.5-NEWS-VERACITY-ALPHA.md](./PLAN-V2.5-NEWS-VERACITY-ALPHA.md) | 消息面四道防线与跨市场防钓鱼证伪引擎 |
| **v2.4** | [PLAN-V2.4-FINENG-AUDIT.md](./PLAN-V2.4-FINENG-AUDIT.md) | 18 项金融工程数学修复与「三基 + 五专」八维全景体系 |

---

## 4. 早期研究与历史参考归档

> 以下文档记录了项目早期立意、专项调研与历史演进过程；涉及最新架构、规则与版本号请以顶部 **四大核心主文档** 为准。

- **概率路径与主力专项**：[PROB-PATH-FORECAST-V1.md](./PROB-PATH-FORECAST-V1.md) · [PROB-PATH-FORECAST-ARCHITECTURE.md](./PROB-PATH-FORECAST-ARCHITECTURE.md) · [PROB-PATH-FORECAST-RESEARCH.md](./PROB-PATH-FORECAST-RESEARCH.md) · [PROB-PATH-META-SCHEMA.md](./PROB-PATH-META-SCHEMA.md) · [PROB-PATH-V1.1-EVAL.md](./PROB-PATH-V1.1-EVAL.md) · [FLOW-PLAN.md](./FLOW-PLAN.md)
- **金融工程与多轮审计**：[ROADMAP-FINENG.md](./ROADMAP-FINENG.md) · [OPTIMIZATION.md](./OPTIMIZATION.md) · [OPTIMIZATION-2026-11.md](./OPTIMIZATION-2026-11.md) · [USER-VALUE.md](./USER-VALUE.md) · [ARCHITECTURE-CODE-GUIDE.md](./ARCHITECTURE-CODE-GUIDE.md)（v2.4 逐模块代码导读）
- **仓库根目录早期立意文档**：[ARCHITECTURE.md](../ARCHITECTURE.md) · [CORRECTNESS-SPEC.md](../CORRECTNESS-SPEC.md) · [IMPROVEMENTS.md](../IMPROVEMENTS.md) · [METHODOLOGY-DEEP-DIVE.md](../METHODOLOGY-DEEP-DIVE.md) · [PARADIGMS.md](../PARADIGMS.md) · [PLAN.md](../PLAN.md)
