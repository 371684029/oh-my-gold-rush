#!/usr/bin/env bash
# GoldRush v3.1 (D3) — 每日收盘独立零 LLM 封板守护脚本
# 耗时约 2~5 秒，完全不依赖 opencode LLM 服务。
# 建议每日美盘/亚盘收盘后由 cron 独立触发，确保连续积累不可篡改封板快照并刷新实盘统计。

set -e

cd "$(dirname "$0")/.."
PROJECT_DIR="$(pwd)"

LOG_DIR="$PROJECT_DIR/logs"
mkdir -p "$LOG_DIR"
LOG_FILE="$LOG_DIR/seal-$(date +%Y-%m-%d).log"

echo "[$(date '+%Y-%m-%d %H:%M:%S')] GoldRush 零 LLM 每日收盘封板开始" >> "$LOG_FILE" 2>&1

# 若 dist/ 尚未构建则先构建一次
if [ ! -f "$PROJECT_DIR/dist/index.js" ]; then
  npm run build >> "$LOG_FILE" 2>&1
fi

# 1. 同步 5 年日线 + 26 年月线行情（纯本地/公开数据源，零 LLM）
node "$PROJECT_DIR/dist/index.js" sync-market >> "$LOG_FILE" 2>&1 || true

# 2. 写入当日不可篡改收盘封板快照（Strict Append-Only，同日去重）
node "$PROJECT_DIR/dist/index.js" forecast --seal --type close >> "$LOG_FILE" 2>&1

# 3. 执行严格零前视审计体检并持久化反馈台账
node "$PROJECT_DIR/dist/index.js" forecast --audit >> "$LOG_FILE" 2>&1 || true

# 4. 刷新本地预测对错统计 JSON（保证 goldrush-stats-latest.json 与最新交易日同步）
node "$PROJECT_DIR/dist/index.js" reflect --days 14 --refresh-stats >> "$LOG_FILE" 2>&1 || true

echo "[$(date '+%Y-%m-%d %H:%M:%S')] ✅ 每日收盘封板与统计刷新完成" >> "$LOG_FILE" 2>&1
