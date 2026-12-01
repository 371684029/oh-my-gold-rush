'use strict';

// v3.0 E3b — 系统可靠性页与 JSON API

/**
 * @param {object} ctx
 * @param {import('node:url').URL} ctx.url
 * @param {import('node:http').ServerResponse} ctx.res
 * @param {(noCache?: boolean) => object} ctx.getLiveSystemReliability
 * @param {() => void} ctx.clearScorecardCache
 * @param {string} ctx.homeCss
 * @param {(html: string) => string} ctx.renderSystemReliabilityPage
 * @returns {boolean} handled
 */
function handleReliabilityRoutes(ctx) {
  const { url, res, getLiveSystemReliability, clearScorecardCache, homeCss, renderSystemReliabilityPage } = ctx;

  if (url.pathname === '/reliability') {
    try {
      const fresh = url.searchParams.get('fresh') === '1';
      if (fresh) clearScorecardCache();
      const report = getLiveSystemReliability(fresh);
      const html = renderSystemReliabilityPage({ report, baseCss: homeCss });
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Reliability render error: ' + (err?.message || err));
    }
    return true;
  }

  if (url.pathname === '/api/system-reliability') {
    try {
      const fresh = url.searchParams.get('fresh') === '1';
      if (fresh) clearScorecardCache();
      const report = getLiveSystemReliability(fresh);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ ok: true, report }));
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: err?.message || String(err) }));
    }
    return true;
  }

  return false;
}

module.exports = { handleReliabilityRoutes };