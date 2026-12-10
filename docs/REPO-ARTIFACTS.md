# 仓库产物治理（v3.0 E4b）

生产机每日 `analysis --md` / `flow --md`、行情同步与预测封板会在 `docs/` 下累积产物。clone 会变大，但下列文件 **建议入库**，供回测、forecast 对齐与审计。

## 必须 / 强烈推荐入库

| 路径 | 用途 |
|------|------|
| `docs/goldrush-analysis-*.md` + `*.meta.json` | 日报与机器契约；forecast 融合 AI 分与门禁 |
| `docs/goldrush-flow-*.md` | 主力监测日报 |
| `docs/market-data/gold-daily-5y.jsonl` | **走势预测底表**（`/forecast`、DB 对账） |
| `docs/market-data/gold-monthly-25y.jsonl` | 长期 1/2/5 年预测 |
| `docs/market-data/sync-meta.json` | 同步观测日、锚定偏差、源健康 |
| `docs/market-data/forecast-snapshots.jsonl` | **不可篡改预测封板**（昨日虚影、成绩单） |
| `docs/market-data/feedback-ledger.jsonl` | 纠偏反馈闭环（可选，建议与封板同步提交） |
| `docs/market-data/analysis-reports.jsonl` | **历史评分账本**（144+ 条 analysis，含 `report_json`）；新机器回灌后 `calibrate`/`diff` 才有样本 |
| `docs/market-data/institutional-flows.jsonl` | CFTC / GLD / 央行周度；`flow` 因子与历史回测的输入 |

## 默认忽略

| 路径 | 原因 |
|------|------|
| `docs/search-raw/` | Tavily 原文体积大，可本地再生成 |
| `data/*.db` | 本地 SQLite（见根目录 `.gitignore`） |

日报 **不要** 再写入根 `.gitignore`；见 README「日报产物」说明。

## 本地瘦身（可选）

若个人环境不想推送「当日新生成」文件，用 `docs/.gitignore.local`（不入库）或 `git update-index --skip-worktree`，**不要**改共享 `.gitignore` 拦截日报或 jsonl 底表。

## 对账命令（v3.0）

```bash
goldrush sync-market --check   # SQLite vs gold-daily-5y.jsonl 伦敦金
goldrush sync-market --ledger-only  # 仅回灌 + 导出数据账本（无出站网络）
goldrush forecast --audit      # 封板与预测成绩单
```