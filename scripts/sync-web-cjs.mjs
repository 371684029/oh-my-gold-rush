#!/usr/bin/env node
/**
 * GoldRush v2.6 — 单源同步脚本：从 src/utils/*.ts 自动生成 web/*.cjs 镜像
 *
 * 彻底消除 TS (ESM) 与 Web (CJS) 两端人工双写导致的公式/阈值漂移。
 * 零新增依赖：直接使用仓库 devDependencies 中已安装的 typescript 编译器 API。
 *
 * 用法：
 *   node scripts/sync-web-cjs.mjs           # 生成/覆盖受管 web/*.cjs 镜像
 *   node scripts/sync-web-cjs.mjs --check   # 校验模式（用于 CI/单测，有漂移则退出码 1）
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

/** 单一权威源映射表：src/utils/*.ts -> web/*.cjs */
export const SYNC_TARGETS = [
  { src: 'src/utils/decision-thresholds.ts', dest: 'web/decision-thresholds.cjs' },
  { src: 'src/utils/source-rank.ts',         dest: 'web/source-rank.cjs' },
  { src: 'src/utils/fhs-math.ts',            dest: 'web/fhs-math.cjs' },
  { src: 'src/utils/source-circuit-breaker.ts', dest: 'web/source-circuit-breaker.cjs' },
  { src: 'src/utils/macro-surprise.ts',      dest: 'web/macro-surprise.cjs' },
  { src: 'src/utils/regime-kernel.ts',       dest: 'web/regime-kernel.cjs' },
  { src: 'src/utils/prob-calibration.ts',    dest: 'web/prob-calibration.cjs' },
  { src: 'src/utils/auto-calibration.ts',    dest: 'web/auto-calibration.cjs' },
  { src: 'src/utils/plain-forecast-explain.ts', dest: 'web/plain-forecast-explain.cjs' },
  { src: 'src/utils/news-veracity.ts',       dest: 'web/news-veracity.cjs' },
  { src: 'src/utils/eight-dimensions.ts',    dest: 'web/eight-dimensions-core.cjs' },
  { src: 'src/utils/calibration-drift.ts',   dest: 'web/calibration-drift.cjs' },
  { src: 'src/utils/report-plain-digest.ts', dest: 'web/report-plain-digest.cjs' },
  { src: 'src/utils/fetch-concurrency.ts',   dest: 'web/fetch-concurrency.cjs' },
  { src: 'src/utils/forecast-reflection.ts', dest: 'web/forecast-reflection.cjs' },
  { src: 'src/utils/forecast-ledger.ts',     dest: 'web/forecast-ledger.cjs' },
  { src: 'src/utils/feedback-ledger.ts',     dest: 'web/feedback-ledger.cjs' },
  { src: 'src/utils/system-reliability-thresholds.ts', dest: 'web/system-reliability-thresholds.cjs' },
  { src: 'src/utils/system-reliability.ts',  dest: 'web/system-reliability.cjs' },
  { src: 'src/utils/forecast-path-alignment.ts', dest: 'web/forecast-path-alignment.cjs' },
  { src: 'src/utils/forecast-quantiles-shared.ts', dest: 'web/forecast-quantiles-shared.cjs' },
  { src: 'src/utils/stale-thresholds.ts', dest: 'web/stale-thresholds.cjs' },
  { src: 'src/utils/stale-fields.ts', dest: 'web/stale-fields.cjs' },
];

export function transpileTsToWebCjs(sourceCode, srcRelPath) {
  const result = ts.transpileModule(sourceCode, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
      removeComments: false,
      strict: false,
    },
    fileName: path.basename(srcRelPath),
  });

  // 将同目录 ESM 相对 .js 引用改写为对应的 .cjs 镜像
  const rewritten = result.outputText.replace(
    /require\((["'])(\.\/[^"']+)\.js\1\)/g,
    'require($1$2.cjs$1)',
  );

  const banner = [
    `// AUTO-GENERATED from ${srcRelPath} by scripts/sync-web-cjs.mjs — DO NOT EDIT MANUALLY`,
    `// Run \`npm run sync:web\` after modifying ${srcRelPath}.`,
    '',
  ].join('\n');

  return banner + rewritten;
}

/** v3.1 E1: 静态检查 web/*.cjs 与 web/routes/*.cjs 内所有本地相对 require() 目标是否存在，杜绝运行期 MODULE_NOT_FOUND */
export function auditWebLocalRequires(rootDir = ROOT) {
  const missing = [];
  const scanDirs = [path.join(rootDir, 'web'), path.join(rootDir, 'web', 'routes')];
  for (const dir of scanDirs) {
    if (!fs.existsSync(dir)) continue;
    for (const name of fs.readdirSync(dir)) {
      if (!name.endsWith('.cjs')) continue;
      const fullPath = path.join(dir, name);
      const code = fs.readFileSync(fullPath, 'utf-8');
      const re = /require\((["'])(\.\.?\/[^"']+)\1\)/g;
      let m;
      while ((m = re.exec(code)) !== null) {
        const relTarget = m[2];
        const resolved = path.resolve(dir, relTarget);
        const exists = fs.existsSync(resolved) || fs.existsSync(`${resolved}.cjs`) || fs.existsSync(`${resolved}.js`);
        if (!exists) {
          missing.push(`${path.relative(rootDir, fullPath)} -> ${relTarget}`);
        }
      }
    }
  }
  return missing;
}

export function runSync({ checkOnly = false, rootDir = ROOT } = {}) {
  const drifted = [];
  const updated = [];

  for (const target of SYNC_TARGETS) {
    const srcAbs = path.join(rootDir, target.src);
    const destAbs = path.join(rootDir, target.dest);
    const srcCode = fs.readFileSync(srcAbs, 'utf-8');
    const generated = transpileTsToWebCjs(srcCode, target.src);
    const existing = fs.existsSync(destAbs) ? fs.readFileSync(destAbs, 'utf-8') : null;

    if (existing !== generated) {
      if (checkOnly) {
        drifted.push(target.dest);
      } else {
        fs.writeFileSync(destAbs, generated, 'utf-8');
        updated.push(target.dest);
      }
    }
  }

  const missingRequires = auditWebLocalRequires(rootDir);
  return { drifted, updated, total: SYNC_TARGETS.length, missingRequires };
}

// 仅作为 CLI 直接执行时运行
const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  const checkOnly = process.argv.includes('--check');
  const res = runSync({ checkOnly });
  if (checkOnly) {
    if (res.drifted.length > 0) {
      console.error(`❌ Web CJS mirrors out of sync (${res.drifted.length}): ${res.drifted.join(', ')}`);
      console.error('   Run `npm run sync:web` to regenerate.');
      process.exit(1);
    }
    if (res.missingRequires.length > 0) {
      console.error(`❌ Broken local require() in web/*.cjs (${res.missingRequires.length}):`);
      for (const item of res.missingRequires) console.error(`   - ${item}`);
      process.exit(1);
    }
    console.log(`✅ All ${res.total} web/*.cjs mirrors match src/utils/*.ts (0 broken local requires)`);
  } else {
    console.log(`✅ Synced ${res.total} TS -> CJS mirrors (${res.updated.length} updated): ${res.updated.join(', ') || 'all up-to-date'}`);
    if (res.missingRequires.length > 0) {
      console.error(`⚠️ Detected broken local require() in web/*.cjs: ${res.missingRequires.join('; ')}`);
      process.exit(1);
    }
  }
}
