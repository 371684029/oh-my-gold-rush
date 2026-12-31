import fs from 'node:fs';
import path from 'node:path';

/** 先写同目录临时文件再 rename，避免读者看到半截 MD / meta / 账本。 */
export function atomicWriteFile(filePath: string, content: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, content, 'utf-8');
  fs.renameSync(tmp, filePath);
}
