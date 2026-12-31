import fs from 'node:fs';
import path from 'node:path';

const LOCK_NAME = 'goldrush.run.lock';

function lockPath(): string {
  return path.resolve(process.cwd(), 'data', LOCK_NAME);
}

function pidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/**
 * 分析、封板、行情同步共用一把锁。
 * 已有存活进程持锁时抛错；持锁进程已退出则回收陈旧锁。
 */
export function isRunLockError(err: unknown): boolean {
  return err instanceof Error && (err as NodeJS.ErrnoException).code === 'GOLDRUSH_LOCKED';
}

export function acquireRunLock(label: string): () => void {
  const file = lockPath();
  fs.mkdirSync(path.dirname(file), { recursive: true });

  const tryCreate = (): boolean => {
    try {
      const fd = fs.openSync(file, 'wx');
      fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, label, at: new Date().toISOString() }));
      fs.closeSync(fd);
      return true;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code !== 'EEXIST') throw err;
      return false;
    }
  };

  if (!tryCreate()) {
    let holderPid = 0;
    try {
      const raw = JSON.parse(fs.readFileSync(file, 'utf-8')) as { pid?: number };
      holderPid = Number(raw.pid) || 0;
    } catch {
      holderPid = 0;
    }
    if (pidAlive(holderPid) && holderPid !== process.pid) {
      const err = new Error(`GoldRush 正在运行（pid ${holderPid}），${label} 已跳过以免和行情同步或封板抢库`) as NodeJS.ErrnoException;
      err.code = 'GOLDRUSH_LOCKED';
      throw err;
    }
    try { fs.unlinkSync(file); } catch { /* 竞争下可能已被删 */ }
    if (!tryCreate()) {
      const err = new Error(`GoldRush 运行锁获取失败，${label} 已中止`) as NodeJS.ErrnoException;
      err.code = 'GOLDRUSH_LOCKED';
      throw err;
    }
  }

  return () => {
    try {
      const raw = JSON.parse(fs.readFileSync(file, 'utf-8')) as { pid?: number };
      if (raw.pid === process.pid) fs.unlinkSync(file);
    } catch {
      /* 锁文件已不在 */
    }
  };
}
