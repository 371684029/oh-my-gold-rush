'use strict';

// v3.1 E2 — 首页、Markdown 文章页与静态文档路由模块（从 server.cjs 抽离，统一三路由结构）

const fs = require('node:fs');
const path = require('node:path');

const STATIC_MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
};

/**
 * 处理 `/`, `/index.html`, `/*.md` 及 `docs/` 静态文件路由。
 * @param {object} ctx
 * @returns {boolean} handled
 */
function handleDocsRoutes(ctx) {
  const {
    url,
    res,
    filePath,
    docsIndexCache,
    renderIndex,
    renderArticle,
  } = ctx;

  // 目录请求 → 文件列表（命中 mtime 指纹内存缓存，免同步扫盘）
  if (url.pathname === '/' || url.pathname === '/index.html') {
    try {
      const fileInfos = docsIndexCache.getAll();
      const html = renderIndex(fileInfos);
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
    } catch {
      res.writeHead(500);
      res.end('Server error');
    }
    return true;
  }

  // .md 文件 → 渲染为文章页
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.md') {
    fs.readFile(filePath, 'utf-8', (err, data) => {
      if (err) {
        res.writeHead(404);
        return res.end('Not Found');
      }
      const filename = path.basename(filePath);
      const html = renderArticle(filename, data);
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
    });
    return true;
  }

  // 其他静态文件
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404);
      return res.end('Not Found');
    }
    res.writeHead(200, { 'Content-Type': STATIC_MIME[ext] || 'application/octet-stream' });
    res.end(data);
  });
  return true;
}

module.exports = { handleDocsRoutes, STATIC_MIME };
