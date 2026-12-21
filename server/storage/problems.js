import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config.js';
import { AppError } from '../lib/errors.js';

const PID_PATTERN = /^[A-Za-z][A-Za-z0-9_]{0,19}$/;

function keyOf(pid) {
  const value = String(pid ?? '');
  if (!PID_PATTERN.test(value)) {
    throw new AppError(400, `非法的题号：${pid}`, 'invalid_pid');
  }
  return value;
}

function filesFor(pid) {
  const key = keyOf(pid);
  const dir = config.archiveDir;
  return {
    key,
    dir,
    markdown: path.join(dir, `${key}.md`),
    meta: path.join(dir, `${key}.json`),
    formalized: path.join(dir, `${key}.formalized.md`),
  };
}

async function writeAtomic(target, content) {
  await fs.mkdir(path.dirname(target), { recursive: true });
  const temp = `${target}.${process.pid}.tmp`;
  await fs.writeFile(temp, content, 'utf8');
  await fs.rename(temp, target);
}

async function readFileOrNull(file) {
  try {
    return await fs.readFile(file, 'utf8');
  } catch (err) {
    if (err?.code === 'ENOENT') return null;
    throw err;
  }
}

/**
 * 每份抓取到的题面按题号落盘：
 *   <pid>.md              题面 Markdown（原文）
 *   <pid>.json            题面元数据（名称、难度、标签、样例、来源……）
 *   <pid>.formalized.md   形式化后的题面（懒生成）
 */
export async function saveProblem(problem) {
  const files = filesFor(problem.pid);
  const savedAt = new Date().toISOString();

  // 重新抓取会重建 meta，但不能丢掉「已形式化」的时间标记
  let formalizedAt = null;
  const previous = await readFileOrNull(files.meta);
  if (previous) {
    try {
      formalizedAt = JSON.parse(previous).formalizedAt ?? null;
    } catch {
      /* 旧 meta 损坏就忽略 */
    }
  }

  const meta = {
    pid: problem.pid,
    name: problem.name ?? '',
    url: problem.url ?? '',
    difficulty: problem.difficulty ?? { value: 0, label: '未知' },
    limits: problem.limits ?? { timeMs: null, memoryKb: null },
    tags: problem.tags ?? [],
    stats: problem.stats ?? { submit: 0, accepted: 0 },
    samples: problem.samples ?? [],
    sections: problem.sections ?? {},
    locale: problem.locale ?? null,
    translated: Boolean(problem.translated),
    fetchedAt: problem.fetchedAt ?? savedAt,
    savedAt,
    ...(formalizedAt ? { formalizedAt } : {}),
  };

  await writeAtomic(files.markdown, `${problem.markdown ?? ''}`.trimEnd() + '\n');
  await writeAtomic(files.meta, `${JSON.stringify(meta, null, 2)}\n`);
  return meta;
}

export async function saveFormalized(pid, markdown) {
  const files = filesFor(pid);
  await writeAtomic(files.formalized, `${markdown ?? ''}`.trimEnd() + '\n');

  const rawMeta = await readFileOrNull(files.meta);
  if (rawMeta) {
    try {
      const meta = JSON.parse(rawMeta);
      meta.formalizedAt = new Date().toISOString();
      await writeAtomic(files.meta, `${JSON.stringify(meta, null, 2)}\n`);
    } catch {
      /* 元数据损坏就先放着，下次抓取会重写 */
    }
  }
  return files.formalized;
}

export async function readArchivedProblem(pid) {
  const files = filesFor(pid);
  const [rawMeta, markdown] = await Promise.all([
    readFileOrNull(files.meta),
    readFileOrNull(files.markdown),
  ]);
  if (!rawMeta || markdown === null) return null;

  let meta;
  try {
    meta = JSON.parse(rawMeta);
  } catch {
    return null;
  }

  const formalized = await readFileOrNull(files.formalized);
  return { ...meta, markdown, formalized, archived: true };
}

export async function listArchivedProblems() {
  let names;
  try {
    names = await fs.readdir(config.archiveDir);
  } catch (err) {
    if (err?.code === 'ENOENT') return [];
    throw err;
  }

  const items = [];
  for (const name of names) {
    if (!name.endsWith('.json')) continue;
    const raw = await readFileOrNull(path.join(config.archiveDir, name));
    if (!raw) continue;
    try {
      const meta = JSON.parse(raw);
      items.push({
        pid: meta.pid,
        name: meta.name ?? '',
        difficulty: meta.difficulty ?? null,
        tags: meta.tags ?? [],
        savedAt: meta.savedAt ?? meta.fetchedAt ?? null,
        formalizedAt: meta.formalizedAt ?? null,
      });
    } catch {
      /* 跳过损坏文件 */
    }
  }

  items.sort((a, b) => String(b.savedAt ?? '').localeCompare(String(a.savedAt ?? '')));
  return items;
}

export async function deleteArchivedProblem(pid) {
  const files = filesFor(pid);
  const targets = [files.markdown, files.meta, files.formalized];
  const removed = [];
  for (const target of targets) {
    try {
      await fs.unlink(target);
      removed.push(path.basename(target));
    } catch (err) {
      if (err?.code !== 'ENOENT') throw err;
    }
  }
  return removed;
}
