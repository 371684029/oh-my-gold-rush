// AUTO-GENERATED from src/utils/feedback-ledger.ts by scripts/sync-web-cjs.mjs — DO NOT EDIT MANUALLY
// Run `npm run sync:web` after modifying src/utils/feedback-ledger.ts.
"use strict";
// GoldRush v2.9 — 成长一致：跨日自学习反馈闭环台账与 10/20 交易日药效自动验真引擎
// 单一权威源（TS），由 scripts/sync-web-cjs.mjs 自动同步生成 web/feedback-ledger.cjs。
// 铁律：所有事件检测、滚动 30 日曲线与 10/20 日后药效回填均严格零前视泄漏。
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.FEEDBACK_LEDGER_FILENAME = void 0;
exports.buildRollingBeforeAfterSeries = buildRollingBeforeAfterSeries;
exports.buildFeedbackLoopSummary = buildFeedbackLoopSummary;
exports.getFeedbackLedgerPath = getFeedbackLedgerPath;
exports.syncFeedbackLedgerFile = syncFeedbackLedgerFile;
exports.readFeedbackLedgerFile = readFeedbackLedgerFile;
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const prob_calibration_js_1 = require("./prob-calibration.cjs");
exports.FEEDBACK_LEDGER_FILENAME = 'feedback-ledger.jsonl';
function round(v, digits = 2) {
    const m = Math.pow(10, digits);
    return Math.round(v * m) / m;
}
function summarizeWindow(points, useRaw) {
    if (!points.length) {
        return { cov80: 0, lowerBreach: 0, crps: 0 };
    }
    let in80 = 0;
    let loBreach = 0;
    let crpsSum = 0;
    for (const pt of points) {
        const q = useRaw ? pt.raw : pt.calibrated;
        if (pt.actualPct >= q.p10 && pt.actualPct <= q.p90)
            in80++;
        if (pt.actualPct < q.p10)
            loBreach++;
        crpsSum += (0, prob_calibration_js_1.computeFiveQuantileCrps)(pt.actualPct, q);
    }
    return {
        cov80: round((in80 / points.length) * 100, 1),
        lowerBreach: round((loBreach / points.length) * 100, 1),
        crps: round(crpsSum / points.length, 2),
    };
}
/**
 * 计算严格因果的「纠偏前 Raw vs 纠偏后 Calibrated」滚动对比曲线（默认窗口 15 个已到期观测，确保 90D 回放也能绘出平滑演化轨迹）
 */
function buildRollingBeforeAfterSeries(history, maxAsOfDate, windowSize = 15) {
    const causal = (history || [])
        .filter(p => p.maturedDate <= maxAsOfDate)
        .sort((a, b) => a.date.localeCompare(b.date));
    const minWin = Math.min(windowSize, 8);
    if (causal.length < minWin)
        return [];
    const out = [];
    for (let i = minWin - 1; i < causal.length; i++) {
        const slice = causal.slice(Math.max(0, i - windowSize + 1), i + 1);
        const rawM = summarizeWindow(slice, true);
        const calM = summarizeWindow(slice, false);
        out.push({
            date: causal[i].date,
            rawCoverage80Pct: rawM.cov80,
            calCoverage80Pct: calM.cov80,
            rawCrpsPct: rawM.crps,
            calCrpsPct: calM.crps,
        });
    }
    return out;
}
/**
 * 严格因果扫描历史已到期观测，自动检测模型自学习反馈事件，并在满 followupSamples 笔后续到期样本后回填药效。
 * 绝不读取 maturedDate > maxAsOfDate 的未来实盘结果。
 */
function buildFeedbackLoopSummary(params) {
    const { history, horizonDays, maxAsOfDate } = params;
    const causal = (history || [])
        .filter(p => p.maturedDate <= maxAsOfDate)
        .sort((a, b) => a.date.localeCompare(b.date));
    // 5D 用 5 个采样点（约 10 个交易日），20D 用 6 个采样点（约 18–20 个交易日）作为药效验真窗口
    const followupSamples = horizonDays <= 5 ? 5 : 6;
    const recentWindowSize = horizonDays <= 5 ? 12 : 10;
    const rollingSeries = buildRollingBeforeAfterSeries(causal, maxAsOfDate, recentWindowSize);
    const detected = [];
    let inDriftAlert = false;
    let lastEventIdxByCat = {};
    const canEmit = (cat, idx, cooldown = 3) => {
        const prevIdx = lastEventIdxByCat[cat];
        return prevIdx == null || (idx - prevIdx) >= cooldown;
    };
    for (let i = 1; i < causal.length; i++) {
        const prev = causal[i - 1];
        const curr = causal[i];
        const preSlice = causal.slice(Math.max(0, i - 10), i);
        const preCal = summarizeWindow(preSlice, false);
        const prevLo = prev.autoCalibration.lowerBandScale ?? prev.autoCalibration.bandScale ?? 1;
        const currLo = curr.autoCalibration.lowerBandScale ?? curr.autoCalibration.bandScale ?? 1;
        const prevHi = prev.autoCalibration.upperBandScale ?? prev.autoCalibration.bandScale ?? 1;
        const currHi = curr.autoCalibration.upperBandScale ?? curr.autoCalibration.bandScale ?? 1;
        const prevBlend = prev.autoCalibration.baselineBlendWeight ?? 0;
        const currBlend = curr.autoCalibration.baselineBlendWeight ?? 0;
        // 1) 区间失准警戒触发 / 解除
        if (preSlice.length >= 6) {
            if (!inDriftAlert && preCal.cov80 < 68 && canEmit('drift_alert', i, 4)) {
                inDriftAlert = true;
                lastEventIdxByCat['drift_alert'] = i;
                detected.push({
                    eventId: `fb_${horizonDays}d_${curr.date}_drift_alert`,
                    date: curr.date,
                    horizonDays,
                    category: 'drift_alert',
                    categoryLabel: '区间失准警戒',
                    triggerSummary: `近 ${preSlice.length} 笔实盘只有 ${preCal.cov80}% 落在预测区间内（低于 68% 警戒线）`,
                    rootCause: preCal.lowerBreach >= 18
                        ? `近期急跌频发，跌穿预测下沿比例达 ${preCal.lowerBreach}%，说明原下沿安全垫偏薄`
                        : '近期行情节奏突变，原有波动区间一时跟不上真实振幅',
                    actionTaken: '自动拉响警戒提示、缩小参考置信度，并定向加厚风险保护带',
                    beforeParams: `状态 正常 · 上下安全垫 ×${prevLo.toFixed(2)}/×${prevHi.toFixed(2)}`,
                    afterParams: `状态 警戒 · 上下安全垫 ×${currLo.toFixed(2)}/×${currHi.toFixed(2)}`,
                    followupHorizonSamples: followupSamples,
                    followupStatus: 'pending',
                    followupLabel: '等待实盘检验',
                    followupMetrics: null,
                });
            }
            else if (inDriftAlert && preCal.cov80 >= 75 && canEmit('drift_resolved', i, 3)) {
                inDriftAlert = false;
                lastEventIdxByCat['drift_resolved'] = i;
                detected.push({
                    eventId: `fb_${horizonDays}d_${curr.date}_drift_resolved`,
                    date: curr.date,
                    horizonDays,
                    category: 'drift_resolved',
                    categoryLabel: '警戒解除 · 恢复正常',
                    triggerSummary: `连续自动纠偏后，近 ${preSlice.length} 笔区间命中率回升到 ${preCal.cov80}%（重回 75%–85% 健康区间）`,
                    rootCause: '新参数已经适应当前波动节奏，金价重新稳定落在预测区间内',
                    actionTaken: '自动解除降级警戒，恢复常规参考提示',
                    beforeParams: '状态 失准警戒',
                    afterParams: `状态 正常（区间命中 ${preCal.cov80}%）`,
                    followupHorizonSamples: followupSamples,
                    followupStatus: 'pending',
                    followupLabel: '等待实盘检验',
                    followupMetrics: null,
                });
            }
        }
        // 2) 非对称安全垫显著调整（诚实区分加宽 / 收紧 / 上下不对称微调，绝不在命中率>=80%时谎称「越界偏多」）
        const loDelta = currLo - prevLo;
        const hiDelta = currHi - prevHi;
        if ((Math.abs(loDelta) >= 0.09 || Math.abs(hiDelta) >= 0.09) && canEmit('conformal_shift', i, 3)) {
            lastEventIdxByCat['conformal_shift'] = i;
            const netDelta = (loDelta + hiDelta) / 2;
            const bothWidened = loDelta > 0.03 && hiDelta > 0.03;
            const bothNarrowed = loDelta < -0.03 && hiDelta < -0.03;
            const mixedDir = (loDelta > 0.03 && hiDelta < -0.03) || (loDelta < -0.03 && hiDelta > 0.03);
            let catLabel;
            let trigText;
            let causeText;
            if (bothWidened || (!mixedDir && netDelta > 0.03 && preCal.cov80 < 82)) {
                catLabel = '波动变大 · 放宽安全带';
                trigText = preCal.cov80 < 80
                    ? `近期实盘超出预测区间的次数偏多（区间兜住 ${preCal.cov80}% · 跌穿下沿 ${preCal.lowerBreach}%），自动加厚保护带`
                    : `近期单边振幅抬升（区间兜住 ${preCal.cov80}% · 跌穿下沿 ${preCal.lowerBreach}%），提前加厚风险缓冲带`;
                causeText = loDelta > hiDelta + 0.04
                    ? '近期急跌幅度明显大于上涨幅度，重点把下沿安全垫调厚'
                    : '市场真实波动高于过去相似行情的平均值，放宽预测带防踏空或防大跌';
            }
            else if (bothNarrowed || (!mixedDir && netDelta < -0.03)) {
                catLabel = '波动回落 · 收紧预测带';
                trigText = `近期金价稳稳落在预测区间内（兜住 ${preCal.cov80}%），振幅收窄后主动把区间收紧，避免画得太宽没参考价值`;
                causeText = '剧烈波动阶段退潮，收紧上下沿让目标价范围更聚焦';
            }
            else {
                catLabel = '上下安全垫不对称微调';
                trigText = `近期区间整体兜得住（命中 ${preCal.cov80}% · 跌穿下沿 ${preCal.lowerBreach}%），但涨跌两侧偏差不对称，分开微调上下沿`;
                causeText = hiDelta > loDelta
                    ? '上沿预留偏紧而下沿富余，顺势微调上沿并适度回收下沿冗余'
                    : '下沿下跌风险大于上沿，重点补厚下沿同时收紧偏松的上沿';
            }
            detected.push({
                eventId: `fb_${horizonDays}d_${curr.date}_conformal_shift`,
                date: curr.date,
                horizonDays,
                category: 'conformal_shift',
                categoryLabel: catLabel,
                triggerSummary: trigText,
                rootCause: causeText,
                actionTaken: `下沿保护倍率 ×${prevLo.toFixed(2)} → ×${currLo.toFixed(2)}，上沿倍率 ×${prevHi.toFixed(2)} → ×${currHi.toFixed(2)}`,
                beforeParams: `下/上 ×${prevLo.toFixed(2)} / ×${prevHi.toFixed(2)}`,
                afterParams: `下/上 ×${currLo.toFixed(2)} / ×${currHi.toFixed(2)}`,
                followupHorizonSamples: followupSamples,
                followupStatus: 'pending',
                followupLabel: '等待实盘检验',
                followupMetrics: null,
            });
        }
        // 3) 市场环境换挡 · 切换同类行情参数
        if (prev.regimeTag && curr.regimeTag && prev.regimeTag !== curr.regimeTag && curr.autoCalibration.regimeAware && canEmit('regime_switch', i, 3)) {
            lastEventIdxByCat['regime_switch'] = i;
            detected.push({
                eventId: `fb_${horizonDays}d_${curr.date}_regime_switch`,
                date: curr.date,
                horizonDays,
                category: 'regime_switch',
                categoryLabel: '行情换挡 · 换用同类参数',
                triggerSummary: `市场环境由「${prev.regimeLabel || prev.regimeTag}」切换为「${curr.regimeLabel || curr.regimeTag}」`,
                rootCause: '不同市场环境（比如单边避险 vs 平稳震荡）的涨跌脾气完全不同，继续沿用旧参数容易跑偏',
                actionTaken: `自动切入「${curr.regimeLabel || curr.regimeTag}」渐进式同类误差池（随样本量平滑混合 20%–55%，防止换挡过冲）`,
                beforeParams: `环境 ${prev.regimeLabel || prev.regimeTag}`,
                afterParams: `环境 ${curr.regimeLabel || curr.regimeTag} · 安全垫 ×${currLo.toFixed(2)}/×${currHi.toFixed(2)}`,
                followupHorizonSamples: followupSamples,
                followupStatus: 'pending',
                followupLabel: '等待实盘检验',
                followupMetrics: null,
            });
        }
        // 4) 短期模型跑输历史平均时主动保守降权
        if (prevBlend < 0.10 && currBlend >= 0.12 && canEmit('skill_shrink', i, 4)) {
            lastEventIdxByCat['skill_shrink'] = i;
            detected.push({
                eventId: `fb_${horizonDays}d_${curr.date}_skill_shrink`,
                date: curr.date,
                horizonDays,
                category: 'skill_shrink',
                categoryLabel: '短期不准 · 回归历史平均',
                triggerSummary: '近期条件预测的误差暂时不如“历史常态平均”，系统主动踩刹车降低自信度',
                rootCause: '行情正处在拐点期，照搬短期惯性容易单边猜错',
                actionTaken: `自动混入 ${Math.round(currBlend * 100)}% 历史长期平均规律，把激进预测往中间拉回`,
                beforeParams: `历史平均占比 ${Math.round(prevBlend * 100)}%`,
                afterParams: `历史平均占比 ${Math.round(currBlend * 100)}%`,
                followupHorizonSamples: followupSamples,
                followupStatus: 'pending',
                followupLabel: '等待实盘检验',
                followupMetrics: null,
            });
        }
        // 5) V31-D1 药效熔断自动回滚（Auto-Rollback Guard）
        if (!prev.autoCalibration.safeFallback && curr.autoCalibration.safeFallback && canEmit('auto_rollback', i, 4)) {
            lastEventIdxByCat['auto_rollback'] = i;
            detected.push({
                eventId: `fb_${horizonDays}d_${curr.date}_auto_rollback`,
                date: curr.date,
                horizonDays,
                category: 'auto_rollback',
                categoryLabel: '药效熔断 · 自动切回稳健兜底',
                triggerSummary: `近窗自校准样本外药效走弱（区间命中 ${preCal.cov80}% · 误差 ${preCal.crps.toFixed(2)}%），自动触发熔断回滚`,
                rootCause: '行情急变期自适应追偏或收窄区间反而放大了样本外误差，需立刻止损回撤至保守兜底参数',
                actionTaken: `中心追偏强制归零、下/上沿保底不收窄（×${currLo.toFixed(2)}/×${currHi.toFixed(2)}），历史基准权重提至 ${Math.round(currBlend * 100)}%`,
                beforeParams: `自适应纠偏（下/上 ×${prevLo.toFixed(2)}/×${prevHi.toFixed(2)}）`,
                afterParams: `稳健兜底（下/上 ×${currLo.toFixed(2)}/×${currHi.toFixed(2)} · 基准 ${Math.round(currBlend * 100)}%）`,
                followupHorizonSamples: followupSamples,
                followupStatus: 'pending',
                followupLabel: '等待实盘检验',
                followupMetrics: null,
            });
        }
    }
    // 严格零前视效果回填：仅当事件日期之后已有 >= followupSamples 笔完全到期观测（maturedDate <= maxAsOfDate）才验真
    const idxByDate = new Map(causal.map((c, idx) => [c.date, idx]));
    for (const ev of detected) {
        const idx = idxByDate.get(ev.date);
        if (idx == null)
            continue;
        const beforeSlice = causal.slice(Math.max(0, idx - followupSamples), idx);
        const afterSlice = causal.slice(idx + 1, idx + 1 + followupSamples);
        if (beforeSlice.length < 3 || afterSlice.length < followupSamples) {
            ev.followupStatus = 'pending';
            ev.followupLabel = `待满 ${followupSamples} 笔实盘检验 (${afterSlice.length}/${followupSamples})`;
            ev.followupMetrics = null;
            continue;
        }
        const beforeM = summarizeWindow(beforeSlice, false);
        const afterM = summarizeWindow(afterSlice, false);
        const beforeDist80 = Math.abs(beforeM.cov80 - 80);
        const afterDist80 = Math.abs(afterM.cov80 - 80);
        const covImproved = afterDist80 < beforeDist80 - 2;
        const crpsImproved = afterM.crps < beforeM.crps - 0.05;
        const loImproved = afterM.lowerBreach < beforeM.lowerBreach - 3;
        const covWorsened = afterDist80 > beforeDist80 + 8 && afterM.cov80 < 70;
        const crpsSharpWorse = afterM.crps > beforeM.crps + 0.35;
        const covWellBounded = afterM.cov80 >= 68 && afterM.cov80 <= 92;
        // 严苛验真铁律：绝不在平均误差大幅恶化（>+0.35%）时谎称「调整见效」
        const effectiveImprovement = (crpsImproved && afterM.cov80 >= 68) ||
            (covImproved && !crpsSharpWorse && afterM.crps <= beforeM.crps + 0.25) ||
            (loImproved && covWellBounded && !crpsSharpWorse && afterM.crps <= beforeM.crps + 0.25);
        let status = 'neutral';
        let label = '效果持平';
        if (effectiveImprovement) {
            status = 'improved';
            label = '调整见效 ✓';
        }
        else if (loImproved && crpsSharpWorse) {
            status = 'neutral';
            label = '兜住急跌 · 误差放大';
        }
        else if ((covWorsened && crpsSharpWorse) || (afterM.cov80 < 62 && crpsSharpWorse)) {
            status = 'degraded';
            label = '暂未见效 · 继续观察';
        }
        ev.followupStatus = status;
        ev.followupLabel = label;
        ev.followupMetrics = {
            windowSamples: afterSlice.length,
            beforeCoverage80Pct: beforeM.cov80,
            afterCoverage80Pct: afterM.cov80,
            beforeLowerBreachPct: beforeM.lowerBreach,
            afterLowerBreachPct: afterM.lowerBreach,
            beforeCrpsPct: beforeM.crps,
            afterCrpsPct: afterM.crps,
            summaryText: `后续 ${afterSlice.length} 笔实盘：区间兜住 ${beforeM.cov80}% → ${afterM.cov80}% · 跌穿下沿 ${beforeM.lowerBreach}% → ${afterM.lowerBreach}% · 平均误差 ${beforeM.crps.toFixed(2)}% → ${afterM.crps.toFixed(2)}%`,
        };
    }
    const latestEvents = detected.slice(-10).reverse();
    const verified = detected.filter(e => e.followupStatus !== 'pending');
    const improved = verified.filter(e => e.followupStatus === 'improved');
    const latestPoint = causal.length ? causal[causal.length - 1] : null;
    const recentWin = causal.slice(-recentWindowSize);
    const recentCal = summarizeWindow(recentWin, false);
    const recentRaw = summarizeWindow(recentWin, true);
    let loopState = 'healthy';
    let loopLabel = '自学习运行正常';
    let loopSummary = `近 ${recentWin.length} 笔实盘有 ${recentCal.cov80}% 落在预测区间内（不纠偏仅 ${recentRaw.cov80}%），自动纠偏持续护航中。`;
    if (inDriftAlert || recentCal.cov80 < 68) {
        loopState = 'degraded';
        loopLabel = '波动过大 · 降级警戒中';
        loopSummary = `近 ${recentWin.length} 笔区间命中率跌到 ${recentCal.cov80}%（偏低），系统已自动加厚安全垫并提醒降低参考权重。`;
    }
    else if (latestPoint && ((latestPoint.autoCalibration.lowerBandScale ?? 1) >= 1.15 || (latestPoint.autoCalibration.baselineBlendWeight ?? 0) >= 0.12)) {
        loopState = 'tightening';
        loopLabel = '风控自动加厚中';
        loopSummary = `近期波动或行情切换后已主动加厚安全垫（区间命中率从 ${recentRaw.cov80}% 提升到 ${recentCal.cov80}%），并持续跟踪后续实盘检验效果。`;
    }
    const latestVerified = verified.length ? verified[verified.length - 1] : null;
    const latestImprovementLine = latestVerified?.followupMetrics
        ? `最近一次实盘检验（${latestVerified.date} ${latestVerified.categoryLabel} · ${latestVerified.followupLabel}）：${latestVerified.followupMetrics.summaryText}`
        : (recentWin.length >= 4
            ? `近 ${recentWin.length} 笔实测对比：开启自动纠偏后，区间兜住率由 ${recentRaw.cov80}% 变为 ${recentCal.cov80}%，综合误差由 ${recentRaw.crps.toFixed(2)}% 变为 ${recentCal.crps.toFixed(2)}%`
            : '样本积累中，满 10 个交易日后自动回填调整效果对比');
    return {
        horizonDays,
        loopState,
        loopLabel,
        loopSummary,
        totalEvents: detected.length,
        verifiedTotalCount: verified.length,
        verifiedImprovedCount: improved.length,
        latestImprovementLine,
        events: latestEvents,
        rollingSeries,
    };
}
function getFeedbackLedgerPath(docsDir) {
    return node_path_1.default.join(docsDir, 'market-data', exports.FEEDBACK_LEDGER_FILENAME);
}
/** 严格 Append-Only 持久化反馈台账：新事件或状态演进事件追加写入，读取时按 eventId 合并最新验真态 */
function syncFeedbackLedgerFile(ledgerPath, events) {
    if (!ledgerPath || !Array.isArray(events) || events.length === 0)
        return 0;
    const existing = readFeedbackLedgerFile(ledgerPath);
    const byId = new Map(existing.map(e => [e.eventId, e]));
    let appended = 0;
    const toWrite = [];
    for (const ev of events) {
        const prev = byId.get(ev.eventId);
        if (!prev || prev.followupStatus !== ev.followupStatus) {
            toWrite.push(ev);
            byId.set(ev.eventId, ev);
            appended++;
        }
    }
    if (toWrite.length > 0) {
        node_fs_1.default.mkdirSync(node_path_1.default.dirname(ledgerPath), { recursive: true });
        node_fs_1.default.appendFileSync(ledgerPath, toWrite.map(e => JSON.stringify(e)).join('\n') + '\n', 'utf-8');
    }
    return appended;
}
function readFeedbackLedgerFile(ledgerPath) {
    if (!ledgerPath || !node_fs_1.default.existsSync(ledgerPath))
        return [];
    const raw = node_fs_1.default.readFileSync(ledgerPath, 'utf-8');
    const byId = new Map();
    for (const line of raw.split('\n')) {
        const t = line.trim();
        if (!t)
            continue;
        try {
            const parsed = JSON.parse(t);
            if (parsed && parsed.eventId)
                byId.set(parsed.eventId, parsed);
        }
        catch { /* ignore malformed line */ }
    }
    return [...byId.values()].sort((a, b) => a.date.localeCompare(b.date));
}
