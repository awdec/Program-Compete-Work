import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server/app.js';
import { config } from '../server/config.js';

const realFetch = globalThis.fetch;
const ORIGINAL = { archiveDir: config.archiveDir, proxyUrl: config.proxy.url, ...config.mistral };

let server;
let baseUrl;
let tmpDir;
let mistralBody = null;

const PAGE_PAYLOAD = {
  instance: 'main',
  status: 200,
  data: {
    problem: {
      pid: 'P1002',
      name: '[NOIP 2002 普及组] 过河卒',
      difficulty: 2,
      totalSubmit: 100,
      totalAccepted: 50,
      tags: [3],
      limits: { time: [1000], memory: [128000] },
      samples: [['1 2\n', '3\n']],
      content: {
        background: '',
        description: '求两个整数的和。',
        formatI: '一行两个整数。',
        formatO: '一个整数。',
        hint: '数据范围很小。',
      },
    },
  },
};

function htmlResponse(body, status = 200) {
  return {
    ok: status < 400,
    status,
    headers: { get: () => null, getSetCookie: () => [] },
    text: async () => body,
  };
}

function jsonResponse(body, status = 200) {
  return {
    ok: status < 400,
    status,
    headers: { get: () => null, getSetCookie: () => [] },
    text: async () => JSON.stringify(body),
  };
}

test.before(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cpwork-api-'));
  config.archiveDir = tmpDir;
  // 测试桩替换的是 globalThis.fetch，关掉代理才会命中桩
  config.proxy.url = '';
  config.mistral.apiKey = 'test-key';
  config.mistral.apiUrl = 'https://api.mistral.test/v1/chat/completions';
  config.mistral.model = 'test-model';

  await new Promise((resolve) => {
    server = createApp().listen(0, '127.0.0.1', resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  globalThis.fetch = async (url, init = {}) => {
    const target = String(url);
    if (target.startsWith('http://127.0.0.1:')) return realFetch(url, init);
    if (target.endsWith('/_lfe/tags')) {
      return jsonResponse({ tags: [{ id: 3, name: '动态规划 DP' }] });
    }
    if (target.includes('/problem/P1002')) {
      const page = `<html><head><script id="lentille-context" type="application/json">${JSON.stringify(PAGE_PAYLOAD)}</script></head><body></body></html>`;
      return htmlResponse(page);
    }
    if (target.includes('/problem/')) return htmlResponse('not found', 404);
    if (target.startsWith('https://api.mistral.test/')) {
      mistralBody = JSON.parse(init.body);
      return jsonResponse({
        model: 'test-model',
        choices: [{ message: { content: '# P1002 形式化题面\n\n## 题目概要\n\n求两数之和。\n' } }],
        usage: { total_tokens: 12 },
      });
    }
    throw new Error(`未预期的请求：${target}`);
  };
});

test.after(async () => {
  globalThis.fetch = realFetch;
  await new Promise((resolve) => server.close(resolve));
  await fs.rm(tmpDir, { recursive: true, force: true });
  config.archiveDir = ORIGINAL.archiveDir;
  config.proxy.url = ORIGINAL.proxyUrl;
  config.mistral.apiKey = ORIGINAL.apiKey;
  config.mistral.apiUrl = ORIGINAL.apiUrl;
  config.mistral.model = ORIGINAL.model;
});

test('/api/meta 暴露 Mistral 配置状态', async () => {
  const response = await fetch(`${baseUrl}/api/meta`);
  const payload = await response.json();
  assert.equal(response.status, 200);
  assert.equal(payload.mistral.configured, true);
  assert.equal(payload.mistral.model, 'test-model');
  assert.equal(payload.archiveDir, tmpDir);
});

test('抓取题面时自动按题号落盘', async () => {
  const response = await fetch(`${baseUrl}/api/problems/P1002`);
  const payload = await response.json();

  assert.equal(response.status, 200);
  assert.equal(payload.pid, 'P1002');
  assert.equal(payload.difficulty.label, '普及−');
  assert.deepEqual(payload.tags, ['动态规划 DP']);
  assert.match(payload.markdown, /## 题目描述/);
  assert.equal(payload.archived, true);

  const markdown = await fs.readFile(path.join(tmpDir, 'P1002.md'), 'utf8');
  assert.match(markdown, /求两个整数的和/);
  const meta = JSON.parse(await fs.readFile(path.join(tmpDir, 'P1002.json'), 'utf8'));
  assert.equal(meta.pid, 'P1002');
});

test('归档列表与读取接口', async () => {
  const listResponse = await fetch(`${baseUrl}/api/archive`);
  const list = await listResponse.json();
  assert.equal(listResponse.status, 200);
  assert.equal(list.items.length, 1);
  assert.equal(list.items[0].pid, 'P1002');
  assert.equal(list.items[0].formalizedAt, null);

  const readResponse = await fetch(`${baseUrl}/api/archive/P1002`);
  const problem = await readResponse.json();
  assert.equal(readResponse.status, 200);
  assert.equal(problem.archived, true);
  assert.match(problem.markdown, /求两个整数的和/);
  assert.equal(problem.formalized, null);
  assert.match(problem.html, /<h2>题目描述<\/h2>/);
});

test('形式化接口写入 .formalized.md 并可通过归档读取', async () => {
  const response = await fetch(`${baseUrl}/api/problems/P1002/formalize`, { method: 'POST' });
  const payload = await response.json();

  assert.equal(response.status, 200);
  assert.equal(payload.pid, 'P1002');
  assert.match(payload.markdown, /## 题目概要/);
  assert.equal(payload.model, 'test-model');

  const saved = await fs.readFile(path.join(tmpDir, 'P1002.formalized.md'), 'utf8');
  assert.match(saved, /求两数之和/);

  const markdownResponse = await fetch(
    `${baseUrl}/api/archive/P1002/markdown?variant=formalized&download=1`,
  );
  assert.equal(markdownResponse.status, 200);
  assert.match(markdownResponse.headers.get('content-type'), /text\/markdown/);
  assert.match(markdownResponse.headers.get('content-disposition'), /P1002\.formalized\.md/);
  assert.match(await markdownResponse.text(), /## 题目概要/);

  const meta = JSON.parse(await fs.readFile(path.join(tmpDir, 'P1002.json'), 'utf8'));
  assert.ok(meta.formalizedAt);

  // 送给模型的只有题面正文：没有标题，也没有链接/难度/标签/提交数
  const sent = mistralBody.messages[1].content;
  assert.match(sent, /## 题目描述/);
  assert.match(sent, /## 样例 #1/);
  assert.match(sent, /## 提示/);
  assert.doesNotMatch(sent, /^# /m);
  assert.doesNotMatch(sent, /^- (链接|难度|限制|标签|数据)：/m);
  assert.doesNotMatch(sent, /排队|通过率/);
});

test('旧存档缺少结构化字段时退化为裁剪元信息', async () => {
  await fs.writeFile(
    path.join(tmpDir, 'P4000.md'),
    `# P4000 旧格式题目

- 链接：https://www.luogu.com.cn/problem/P4000
- 标签：动态规划 DP
- 数据：提交 1 ｜ 通过 1

## 题目描述

旧格式正文。
`,
    'utf8',
  );
  await fs.writeFile(
    path.join(tmpDir, 'P4000.json'),
    JSON.stringify({ pid: 'P4000', name: '旧格式题目', savedAt: new Date().toISOString() }, null, 2),
    'utf8',
  );

  const response = await fetch(`${baseUrl}/api/problems/P4000/formalize`, { method: 'POST' });
  assert.equal(response.status, 200);

  const sent = mistralBody.messages[1].content;
  assert.match(sent, /旧格式正文/);
  assert.match(sent, /## 题目描述/);
  assert.doesNotMatch(sent, /^- (链接|标签|数据)：/m);
  assert.doesNotMatch(sent, /^# P4000/m);
});

test('force 抓取会重写存档，且保留 formalizedAt', async () => {
  const metaPath = path.join(tmpDir, 'P1002.json');
  const before = JSON.parse(await fs.readFile(metaPath, 'utf8'));
  const statBefore = await fs.stat(metaPath);
  assert.ok(before.formalizedAt);

  const response = await fetch(`${baseUrl}/api/problems/P1002?force=1`);
  assert.equal(response.status, 200);

  const statAfter = await fs.stat(metaPath);
  const after = JSON.parse(await fs.readFile(metaPath, 'utf8'));
  assert.ok(statAfter.mtimeMs > statBefore.mtimeMs);
  assert.equal(after.formalizedAt, before.formalizedAt);
});

test('非法题号返回 400，未知题目返回 404', async () => {
  const invalid = await fetch(`${baseUrl}/api/problems/hello`);
  assert.equal(invalid.status, 400);
  const invalidBody = await invalid.json();
  assert.equal(invalidBody.error.code, 'invalid_pid');

  const missing = await fetch(`${baseUrl}/api/problems/P999999`);
  assert.equal(missing.status, 404);
  assert.equal((await missing.json()).error.code, 'problem_not_found');

  const missingArchive = await fetch(`${baseUrl}/api/archive/P888888`);
  assert.equal(missingArchive.status, 404);
  assert.equal((await missingArchive.json()).error.code, 'archive_not_found');
});

test('删除接口清理该题号的本地文件', async () => {
  const response = await fetch(`${baseUrl}/api/archive/P1002`, { method: 'DELETE' });
  const payload = await response.json();
  assert.equal(response.status, 200);
  assert.equal(payload.ok, true);
  assert.ok(payload.removed.includes('P1002.md'));
  assert.ok(payload.removed.includes('P1002.formalized.md'));

  const list = await (await fetch(`${baseUrl}/api/archive`)).json();
  assert.equal(list.items.some((item) => item.pid === 'P1002'), false);

  const again = await fetch(`${baseUrl}/api/archive/P1002`, { method: 'DELETE' });
  assert.equal(again.status, 404);
  assert.equal((await again.json()).error.code, 'archive_not_found');

  // 删除后再抓一次（命中内存缓存）应重新落盘
  const refetch = await fetch(`${baseUrl}/api/problems/P1002`);
  assert.equal(refetch.status, 200);
  const meta = JSON.parse(await fs.readFile(path.join(tmpDir, 'P1002.json'), 'utf8'));
  assert.equal(meta.pid, 'P1002');
});

test('没有关闭处理器时接口返回 503', async () => {
  const response = await fetch(`${baseUrl}/api/shutdown`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ confirm: true }),
  });
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error.code, 'shutdown_unavailable');
});

test('关闭接口校验请求体并调用 shutdown 处理器', async () => {
  let called = 0;
  const app = createApp({
    onShutdown: () => {
      called += 1;
    },
  });
  const srv = await new Promise((resolve) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });
  const url = `http://127.0.0.1:${srv.address().port}/api/shutdown`;

  try {
    const noJson = await fetch(url, { method: 'POST' });
    assert.equal(noJson.status, 415);

    const noConfirm = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    });
    assert.equal(noConfirm.status, 400);
    assert.equal((await noConfirm.json()).error.code, 'confirm_required');

    const ok = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ confirm: true }),
    });
    assert.equal(ok.status, 200);
    assert.deepEqual(await ok.json(), { ok: true, message: '工作台即将关闭' });

    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(called, 1);
  } finally {
    await new Promise((resolve) => srv.close(resolve));
  }
});
