# Web 路由拆分（v2.9 E3）

`server.cjs` 仍为主 HTTP 入口；下列模块已抽离：

| 模块 | 职责 |
|------|------|
| `web/home-hero-extras.cjs` | 首页 hero stale / regime 色点 |
| `web/report-meta.cjs` | meta sidecar 读取 |
| `web/report-extract.cjs` | MD 回落解析 |

后续可将 `server.cjs` 内 `createServer` 按 `/` / `/article` / `/forecast` 拆入本目录，**禁止**复制 `decision-thresholds` / `forward-return` 阈值。