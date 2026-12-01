# 仓库产物治理（v2.9 E4）

生产机每日 `analysis --md` / `flow --md` 会在 `docs/` 下累积数百篇日报与 `search-raw/` 归档，导致 clone 与 review 变慢。

## 推荐做法

1. **开发/CI 仓**：仅保留设计文档（`*QUALITY*.md`、`PLAN-*.md` 等）与少量 fixture 日报；本地 cron 写入路径不进 git。
2. **归档仓 / submodule**：完整历史日报推送到独立仓库，主仓通过 `git submodule` 引用。
3. **新克隆**：若只需跑 CLI/测试，无需拉全量 `docs/goldrush-analysis-*.md`。

## 本地忽略（可选）

在**个人环境**的 `docs/.gitignore.local`（不入库）或全局 git 配置中忽略新日报，勿在共享分支上一次性删除已跟踪历史（避免巨大 diff）。