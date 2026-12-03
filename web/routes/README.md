# Web Routes (`web/routes/`)

HTTP 路由从 `server.cjs` 拆分而来，按业务域划分为三个独立模块，避免单文件巨无霸：

| 模块 | 职责 | 路由 |
|------|------|------|
| `reliability-routes.cjs` | 系统可靠性体检页与实时 JSON API | `/reliability`, `/api/system-reliability` |
| `forecast-routes.cjs` | 黄金走势预测页、行情刷新、实盘封板与自学习审计 API | `/forecast`, `/api/forecast*`, `/api/market-sync` |
| `docs-routes.cjs` | 首页报告列表、Markdown 文章渲染与 `docs/` 静态文件服务 | `/`, `/index.html`, `/*.md`, 静态资源 |

所有路由均接收统一的 `routeCtx`，返回 `true` 表示已处理响应。