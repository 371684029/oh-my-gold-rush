// AUTO-GENERATED from src/utils/fetch-concurrency.ts by scripts/sync-web-cjs.mjs — DO NOT EDIT MANUALLY
// Run `npm run sync:web` after modifying src/utils/fetch-concurrency.ts.
"use strict";
// GoldRush v2.8 — V28-06 受控只读抓取并发执行器（TS 单源自动同步至 web/fetch-concurrency.cjs）
//
// 严格遵守后端稳定性底线：
//   - LLM 代理调用层（BaseAgent）保持 100% 串行，绝不使用本模块或任何并发化；
//   - 仅用于只读外部行情/宏观数据源抓取：默认严格串行（并发 = 1）；
//   - 仅当环境变量 GOLDRUSH_FETCH_CONCURRENCY 显式开启时允许最高 2 并发（硬上限锁死为 2）；
//   - 若外部数据源熔断器有任意源处于熔断（open）态，立即自动退回单并发（1）冷却。
Object.defineProperty(exports, "__esModule", { value: true });
exports.MAX_READ_ONLY_FETCH_CONCURRENCY = void 0;
exports.resolveReadOnlyFetchConcurrency = resolveReadOnlyFetchConcurrency;
exports.runWithControlledConcurrency = runWithControlledConcurrency;
exports.MAX_READ_ONLY_FETCH_CONCURRENCY = 2;
/**
 * 解析当前允许的只读抓取并发数：默认 1，硬上限 2，熔断器开启时强退 1。
 */
function resolveReadOnlyFetchConcurrency(envValue, hasOpenCircuit = false) {
    if (hasOpenCircuit)
        return 1;
    const parsed = typeof envValue === 'number'
        ? Math.floor(envValue)
        : typeof envValue === 'string'
            ? Number.parseInt(envValue.trim(), 10)
            : 1;
    if (!Number.isFinite(parsed) || parsed <= 1)
        return 1;
    return Math.min(exports.MAX_READ_ONLY_FETCH_CONCURRENCY, parsed);
}
/**
 * 以受控并发（默认 1，最高 2，熔断实时退回 1）顺序采集一组只读异步任务，
 * 保持结果数组与输入顺序严格一致，单个任务失败不阻塞其余任务（交由调用方或内部捕获）。
 */
async function runWithControlledConcurrency(tasks, options = {}) {
    const results = new Array(tasks.length);
    if (tasks.length === 0)
        return results;
    const isOpen = () => {
        try {
            return Boolean(options.hasOpenCircuit && options.hasOpenCircuit());
        }
        catch {
            return false;
        }
    };
    const initialLimit = resolveReadOnlyFetchConcurrency(options.envValue, isOpen());
    if (initialLimit <= 1) {
        for (let i = 0; i < tasks.length; i++) {
            results[i] = await tasks[i]();
        }
        return results;
    }
    // 受控 worker 池（最多 2 个 worker）；若中途熔断器跳闸，第二个 worker 主动退出，自动降级为串行
    let cursor = 0;
    let activeWorkers = 0;
    async function worker(workerId) {
        while (true) {
            if (workerId > 0 && isOpen()) {
                return;
            }
            const idx = cursor++;
            if (idx >= tasks.length)
                return;
            activeWorkers++;
            try {
                results[idx] = await tasks[idx]();
            }
            finally {
                activeWorkers--;
            }
            // 防未使用警告（保留运行期活跃度统计扩展点）
            void activeWorkers;
        }
    }
    const workers = [];
    for (let w = 0; w < initialLimit; w++) {
        workers.push(worker(w));
    }
    await Promise.all(workers);
    return results;
}
