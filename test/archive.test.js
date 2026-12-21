import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { config } from '../server/config.js';
import {
  deleteArchivedProblem,
  listArchivedProblems,
  readArchivedProblem,
  saveFormalized,
  saveProblem,
} from '../server/storage/problems.js';

const problem = {
  pid: 'P1002',
  name: '[NOIP 2002 普及组] 过河卒',
  url: 'https://www.luogu.com.cn/problem/P1002',
  difficulty: { value: 2, label: '普及−' },
  limits: { timeMs: 1000, memoryKb: 128000 },
  tags: ['动态规划 DP'],
  stats: { submit: 100, accepted: 50 },
  samples: [{ index: 1, input: '6 6 3 3', output: '6' }],
  sections: { description: '棋盘上有一个过河卒。' },
  markdown: '# P1002 [NOIP 2002 普及组] 过河卒\n\n## 题目描述\n\n棋盘上有一个过河卒。\n',
  fetchedAt: '2026-11-30T03:30:00.000Z',
};

let tmpDir;

test.before(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cpwork-archive-'));
  config.archiveDir = tmpDir;
});

test.after(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

test('按题号保存 Markdown 与元数据', async () => {
  const meta = await saveProblem(problem);

  const markdown = await fs.readFile(path.join(tmpDir, 'P1002.md'), 'utf8');
  assert.match(markdown, /## 题目描述/);
  assert.equal(markdown.endsWith('\n'), true);

  const raw = JSON.parse(await fs.readFile(path.join(tmpDir, 'P1002.json'), 'utf8'));
  assert.equal(raw.pid, 'P1002');
  assert.equal(raw.name, problem.name);
  assert.equal(raw.difficulty.label, '普及−');
  assert.deepEqual(raw.tags, ['动态规划 DP']);
  assert.ok(raw.savedAt);
  assert.equal(meta.pid, 'P1002');
});

test('读回归档题面，未形式化时 formalized 为 null', async () => {
  const archived = await readArchivedProblem('P1002');
  assert.equal(archived.archived, true);
  assert.equal(archived.pid, 'P1002');
  assert.match(archived.markdown, /棋盘上有一个过河卒/);
  assert.equal(archived.formalized, null);
  assert.equal(archived.sections.description, '棋盘上有一个过河卒。');
});

test('保存形式化题面并回写 formalizedAt', async () => {
  await saveFormalized('P1002', '# 形式化题面\n\n## 题目概要\n\n求路径数。\n');

  const archived = await readArchivedProblem('P1002');
  assert.match(archived.formalized, /## 题目概要/);

  const raw = JSON.parse(await fs.readFile(path.join(tmpDir, 'P1002.json'), 'utf8'));
  assert.ok(raw.formalizedAt);
});

test('列表按保存时间倒序返回', async () => {
  const older = { ...problem, pid: 'P2000', name: '旧题目' };
  await saveProblem(older);
  // 手工把 P2000 的 savedAt 改早，验证排序
  const metaPath = path.join(tmpDir, 'P2000.json');
  const meta = JSON.parse(await fs.readFile(metaPath, 'utf8'));
  meta.savedAt = '2000-01-01T00:00:00.000Z';
  await fs.writeFile(metaPath, JSON.stringify(meta, null, 2));

  const items = await listArchivedProblems();
  assert.equal(items.length, 2);
  assert.equal(items[0].pid, 'P1002');
  assert.equal(items[0].formalizedAt !== null, true);
  assert.equal(items[1].pid, 'P2000');
});

test('目录不存在时列表返回空数组', async () => {
  config.archiveDir = path.join(tmpDir, 'not-created-yet');
  assert.deepEqual(await listArchivedProblems(), []);
  config.archiveDir = tmpDir;
});

test('删除归档会移除该题号的所有文件', async () => {
  const removed = await deleteArchivedProblem('P2000');
  assert.ok(removed.includes('P2000.md'));
  assert.equal(await readArchivedProblem('P2000'), null);

  await assert.rejects(
    async () => fs.access(path.join(tmpDir, 'P2000.json')),
    (err) => err.code === 'ENOENT',
  );
});

test('拒绝非法题号，防止路径穿越', async () => {
  await assert.rejects(() => saveProblem({ ...problem, pid: '../evil' }), { status: 400 });
  await assert.rejects(() => saveProblem({ ...problem, pid: 'a/b' }), { status: 400 });
  await assert.rejects(() => readArchivedProblem('..'), { status: 400 });
});

test('重新保存题面不会丢掉 formalizedAt', async () => {
  const before = JSON.parse(await fs.readFile(path.join(tmpDir, 'P1002.json'), 'utf8'));
  assert.ok(before.formalizedAt);

  await saveProblem({ ...problem, name: '改名后的题目' });

  const after = JSON.parse(await fs.readFile(path.join(tmpDir, 'P1002.json'), 'utf8'));
  assert.equal(after.name, '改名后的题目');
  assert.equal(after.formalizedAt, before.formalizedAt);

  const archived = await readArchivedProblem('P1002');
  assert.match(archived.formalized, /## 题目概要/);
});
