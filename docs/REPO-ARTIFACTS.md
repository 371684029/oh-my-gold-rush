# 仓库产物治理（v2.9 E4）

生产机每日 `analysis --md` / `flow --md` 会在 `docs/` 下累积日报与 `search-raw/` 归档。clone 会变大，但 **`docs/goldrush-analysis-*.md` / `.meta.json` 与 flow 日报需要留在 git**，供回测、forecast 对齐与历史分析。

## 默认策略（本仓）

1. **日报与 sidecar**：正常 `git add` / 提交；`.gitignore` **不**忽略 `goldrush-analysis-*` / `goldrush-flow-*`。
2. **搜索原文**：`docs/search-raw/` 仍在 `.gitignore`（体积大、可本地再生成）；需要审计时再单独提交或外置归档。
3. **勿**在共享分支上批量删除已跟踪历史日报（巨大 diff、破坏 Web/forecast 数据融合）。

## 本地瘦身（可选）

若个人环境不想把「当日新生成」日报推上远程，可用 `docs/.gitignore.local`（不入库）或 `git update-index --skip-worktree`，**不要**改共享 `.gitignore` 拦截日报。