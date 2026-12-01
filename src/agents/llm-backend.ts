// LLM 后端抽象（v2.9 E2）— 默认可测、可注入；生产仍走 opencode CLI

import { execSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { ModelConfig } from '../types/config.js';

/** Agent 超时专用错误（与 base.ts 同类，避免循环依赖） */
export class AgentTimeoutError extends Error {
  constructor(agentName: string, timeoutMs: number) {
    super(`Agent ${agentName}: LLM call timed out after ${Math.round(timeoutMs / 1000)}s`);
    this.name = 'AgentTimeoutError';
  }
}

export interface LlmPromptOptions {
  system?: string;
  timeoutMs?: number;
  model?: ModelConfig | null;
  agentName?: string;
}

export interface LlmBackend {
  prompt(user: string, options?: LlmPromptOptions): Promise<string>;
}

let globalBackend: LlmBackend | null = null;

export function setLlmBackend(backend: LlmBackend | null): void {
  globalBackend = backend;
}

export function getLlmBackend(): LlmBackend {
  return globalBackend ?? new OpencodeCliBackend();
}

/** 解析 opencode 可执行路径：GOLDRUSH_OPENCODE_BIN → PATH → 常见安装位 */
export function resolveOpencodeBin(): string {
  const fromEnv = process.env.GOLDRUSH_OPENCODE_BIN?.trim();
  if (fromEnv) return fromEnv;
  try {
    const which = execSync('command -v opencode', { encoding: 'utf-8', timeout: 3000 }).trim();
    if (which) return which;
  } catch { /* ignore */ }
  return '/usr/local/bin/opencode';
}

function cleanCliOutput(raw: string): string {
  return raw
    .split('\n')
    .map(l => l.trim())
    .filter(l => l.length > 0)
    .filter(l => !l.startsWith('timestamp='))
    .filter(l => !l.startsWith('> '))
    .filter(l => !l.startsWith('Usage:'))
    .join('\n');
}

export class OpencodeCliBackend implements LlmBackend {
  async prompt(user: string, options: LlmPromptOptions = {}): Promise<string> {
    const agentName = options.agentName ?? 'agent';
    const timeoutMs = options.timeoutMs ?? 300_000;
    const fullPrompt = options.system ? `${options.system}\n\n${user}` : user;
    const modelArg = options.model
      ? ` -m ${options.model.providerID}/${options.model.modelID}`
      : '';
    const bin = resolveOpencodeBin();
    const cmd = `${bin} run${modelArg} 2>/dev/null`;

    try {
      const result = execSync(cmd, {
        input: fullPrompt,
        timeout: timeoutMs,
        maxBuffer: 1024 * 1024 * 10,
        shell: '/bin/bash',
        encoding: 'utf-8',
      });
      const text = cleanCliOutput(result || '').trim();
      if (process.env.RECORD_LLM_FIXTURES === '1') {
        try {
          const dir = path.resolve(process.cwd(), 'test/fixtures/llm');
          fs.mkdirSync(dir, { recursive: true });
          const id = crypto.createHash('sha256').update(fullPrompt).digest('hex').slice(0, 16);
          fs.writeFileSync(
            path.join(dir, `${agentName}-${id}.json`),
            JSON.stringify({ agent: agentName, promptHash: id, response: text.slice(0, 50_000) }, null, 2),
          );
        } catch { /* non-blocking */ }
      }
      return text;
    } catch (err: unknown) {
      if (err instanceof Error && 'code' in err && (err as NodeJS.ErrnoException).code === 'ETIMEDOUT') {
        throw new AgentTimeoutError(agentName, timeoutMs);
      }
      throw err;
    }
  }
}

/** 测试 / 契约：返回固定文本 */
export class MockLlmBackend implements LlmBackend {
  constructor(private readonly responder: (user: string, options?: LlmPromptOptions) => string) {}

  async prompt(user: string, options?: LlmPromptOptions): Promise<string> {
    return this.responder(user, options);
  }
}