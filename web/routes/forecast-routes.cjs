'use strict';

// v3.0 E3b — /forecast 页面与相关 API

/**
 * @param {object} ctx
 * @returns {boolean} handled
 */
function handleForecastRoutes(ctx) {
  const {
    url,
    req,
    res,
    DOCS_DIR,
    isIsoDate,
    homeCss,
    loadDailyForecastDataset,
    loadMonthlyForecastDataset,
    buildDailyGoldForecast,
    buildDailyForecastArchive,
    buildForecastAlignmentContext,
    renderForecastPage,
    readSyncMeta,
    buildForecastScorecard,
    getSourceHealth,
    getForecastLedgerPath,
    readSealedSnapshots,
    buildForecastSnapshotRecord,
    appendSealedSnapshot,
    syncMarketData,
    clearScorecardCache,
    docsIndexCache,
  } = ctx;

  if (url.pathname === '/forecast') {
    try {
      const records = loadDailyForecastDataset(DOCS_DIR);
      const monthlyRecords = loadMonthlyForecastDataset(DOCS_DIR);
      const rawDate = url.searchParams.get('date');
      const reqDate = rawDate && isIsoDate(rawDate) ? rawDate : undefined;
      const forecast = buildDailyGoldForecast(records, reqDate, monthlyRecords);
      const snapshots = readSealedSnapshots(getForecastLedgerPath(DOCS_DIR));
      const alignmentContext = buildForecastAlignmentContext(records, forecast, snapshots);
      const allDates = records.map(r => r.date);
      const archive = buildDailyForecastArchive(records, 18);
      const syncMeta = readSyncMeta(DOCS_DIR);
      const scorecard = buildForecastScorecard(records, buildDailyGoldForecast, { docsDir: DOCS_DIR });
      const sourceHealth = getSourceHealth();
      const html = renderForecastPage({
        forecast,
        allDates,
        archive,
        syncMeta,
        scorecard,
        sourceHealth,
        alignmentContext,
        baseCss: homeCss,
      });
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forecast render error: ' + (err?.message || err));
    }
    return true;
  }

  if (url.pathname === '/api/forecast/status') {
    try {
      const records = loadDailyForecastDataset(DOCS_DIR);
      const monthlyRecords = loadMonthlyForecastDataset(DOCS_DIR);
      const syncMeta = readSyncMeta(DOCS_DIR);
      const snapshots = readSealedSnapshots(getForecastLedgerPath(DOCS_DIR));
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({
        ok: true,
        tradingDays: records.length,
        earliestDate: records[0]?.date || null,
        latestDate: records[records.length - 1]?.date || null,
        monthlyBars: monthlyRecords.length,
        monthlyRange: monthlyRecords.length
          ? { from: monthlyRecords[0].ym, to: monthlyRecords[monthlyRecords.length - 1].ym }
          : null,
        sealedSnapshots: snapshots.length,
        latestSealedDate: snapshots.length ? snapshots[snapshots.length - 1].asOfDate : null,
        meta: syncMeta,
        sourceHealth: getSourceHealth(),
        docsIndexCache: docsIndexCache.getStats(),
      }));
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: err?.message || String(err) }));
    }
    return true;
  }

  if (url.pathname === '/api/forecast/seal') {
    if (req.method !== 'POST') {
      res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8', Allow: 'POST' });
      res.end(JSON.stringify({ ok: false, message: 'Method Not Allowed, use POST' }));
      return true;
    }
    const originHeader = req.headers.origin;
    if (originHeader && req.headers.host) {
      try {
        if (new URL(originHeader).host !== req.headers.host) {
          res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ ok: false, message: 'Forbidden cross-origin seal' }));
          return true;
        }
      } catch {
        res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, message: 'Invalid origin header' }));
        return true;
      }
    }
    let body = '';
    req.on('data', chunk => {
      body += chunk;
      if (body.length > 16_384) req.destroy();
    });
    req.on('end', () => {
      try {
        const parsed = body ? JSON.parse(body) : {};
        const reqDate = parsed?.date && isIsoDate(parsed.date) ? parsed.date : undefined;
        const allowedTypes = new Set(['daily_ai_seal', 'daily_close_seal', 'manual_seal', 'intraday_revision']);
        const sealType = allowedTypes.has(parsed?.sealType) ? parsed.sealType : 'manual_seal';
        const records = loadDailyForecastDataset(DOCS_DIR);
        const monthlyRecords = loadMonthlyForecastDataset(DOCS_DIR);
        const forecast = buildDailyGoldForecast(records, reqDate, monthlyRecords);
        if (!forecast) {
          res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ ok: false, message: '暂无可用预测数据' }));
          return;
        }
        const snap = buildForecastSnapshotRecord(forecast, sealType);
        const ledgerPath = getForecastLedgerPath(DOCS_DIR);
        const resSeal = appendSealedSnapshot(ledgerPath, snap);
        clearScorecardCache();
        const snapshots = readSealedSnapshots(ledgerPath);
        const alignmentContext = buildForecastAlignmentContext(records, forecast, snapshots);
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({
          ok: true,
          appended: resSeal.appended,
          message: resSeal.reason,
          snapshotId: resSeal.snapshot.snapshotId,
          totalSnapshots: snapshots.length,
          alignmentContext,
        }));
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, message: err?.message || String(err) }));
      }
    });
    return true;
  }

  if (url.pathname === '/api/forecast/refresh') {
    if (req.method !== 'POST') {
      res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8', Allow: 'POST' });
      res.end(JSON.stringify({ ok: false, message: 'Method Not Allowed, use POST' }));
      return true;
    }
    const originHeader = req.headers.origin;
    if (originHeader && req.headers.host) {
      try {
        if (new URL(originHeader).host !== req.headers.host) {
          res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ ok: false, message: 'Forbidden cross-origin refresh' }));
          return true;
        }
      } catch {
        res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, message: 'Invalid origin header' }));
        return true;
      }
    }
    syncMarketData({ docsDir: DOCS_DIR, mode: 'incremental' })
      .then((syncRes) => {
        const records = loadDailyForecastDataset(DOCS_DIR);
        const monthlyRecords = loadMonthlyForecastDataset(DOCS_DIR);
        const forecast = buildDailyGoldForecast(records, undefined, monthlyRecords);
        const ledgerPath = getForecastLedgerPath(DOCS_DIR);
        if (forecast) {
          try {
            const snap = buildForecastSnapshotRecord(forecast, 'intraday_revision');
            if (snap) appendSealedSnapshot(ledgerPath, snap);
          } catch { /* non-blocking */ }
        }
        const snapshots = readSealedSnapshots(ledgerPath);
        const alignmentContext = buildForecastAlignmentContext(records, forecast, snapshots);
        const allDates = records.map(r => r.date);
        const archive = buildDailyForecastArchive(records, 18);
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ...syncRes, forecast, alignmentContext, allDates, archive }));
      })
      .catch((err) => {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, message: err?.message || String(err) }));
      });
    return true;
  }

  if (url.pathname === '/api/forecast') {
    try {
      const rawDate = url.searchParams.get('date');
      if (rawDate && !isIsoDate(rawDate)) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'Invalid date format, expected YYYY-MM-DD' }));
        return true;
      }
      const records = loadDailyForecastDataset(DOCS_DIR);
      const monthlyRecords = loadMonthlyForecastDataset(DOCS_DIR);
      const forecast = buildDailyGoldForecast(records, rawDate || undefined, monthlyRecords);
      if (!forecast) {
        res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'No forecast available' }));
        return true;
      }
      const snapshots = readSealedSnapshots(getForecastLedgerPath(DOCS_DIR));
      const alignmentContext = buildForecastAlignmentContext(records, forecast, snapshots);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ...forecast, alignmentContext }));
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: err?.message || String(err) }));
    }
    return true;
  }

  return false;
}

module.exports = { handleForecastRoutes };