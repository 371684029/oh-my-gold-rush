// v3.0 D6 — 锚定源探针（零 LLM）

import chalk from 'chalk';
import { fetchSpotQuote, listSpotProviders, type SpotField } from '../data/price-provider.js';

const FIELDS: SpotField[] = ['london', 'shanghai', 'etf518880'];

export async function probeCommand(opts: { json?: boolean }): Promise<number> {
  const rows: Array<{
    field: string;
    ok: boolean;
    value?: number;
    source?: string;
    observedAt?: string;
    latencyMs: number;
    providers: string[];
    error?: string;
  }> = [];

  for (const field of FIELDS) {
    const t0 = Date.now();
    try {
      const q = await fetchSpotQuote(field);
      const latencyMs = Date.now() - t0;
      rows.push({
        field,
        ok: q != null,
        value: q?.value,
        source: q?.source,
        observedAt: q?.observedAt,
        latencyMs,
        providers: listSpotProviders(field),
      });
    } catch (err) {
      rows.push({
        field,
        ok: false,
        latencyMs: Date.now() - t0,
        providers: listSpotProviders(field),
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  if (opts.json) {
    console.log(JSON.stringify({ probes: rows }, null, 2));
    return rows.every(r => r.ok) ? 0 : 1;
  }

  console.log(chalk.cyan('⚓ 现货锚定探针'));
  for (const r of rows) {
    if (r.ok) {
      console.log(chalk.green(`  ${r.field}: ${r.value} (${r.source}) · ${r.latencyMs}ms · obs ${r.observedAt ?? '—'}`));
    } else {
      console.log(chalk.yellow(`  ${r.field}: 失败 ${r.error ?? '无报价'} · ${r.latencyMs}ms`));
      console.log(chalk.gray(`    瀑布: ${r.providers.join(' → ')}`));
    }
  }
  return rows.some(r => r.ok) ? 0 : 1;
}