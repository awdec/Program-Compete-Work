import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

const here = path.dirname(fileURLToPath(import.meta.url));
const html = fs.readFileSync(path.join(here, '..', 'web', 'index.html'), 'utf8');
const script = fs.readFileSync(path.join(here, '..', 'web', 'app.js'), 'utf8');

const PAYLOAD = {
  pid: 'P1002',
  name: '[NOIP 2002 普及组] 过河卒',
  url: 'https://www.luogu.com.cn/problem/P1002',
  difficulty: { value: 2, label: '普及−' },
  limits: { timeMs: 1000, memoryKb: 128000 },
  tags: ['动态规划 DP', '递推'],
  stats: { submit: 1072096, accepted: 329473 },
  samples: [{ index: 1, input: '6 6 3 3', output: '6' }],
  sections: { description: '棋盘上 $A$ 点有一个过河卒。' },
  markdown: '# P1002 [NOIP 2002 普及组] 过河卒\n\n## 题目描述\n\n棋盘上 $A$ 点有一个过河卒。\n',
  html: '<h1>P1002 [NOIP 2002 普及组] 过河卒</h1><h2>题目描述</h2><p>棋盘上 $A$ 点有一个过河卒。</p>',
  fetchedAt: '2026-11-30T03:30:00.000Z',
  savedAt: '2026-11-30T03:30:00.000Z',
  locale: 'zh-CN',
  translated: true,
  cached: false,
  archived: true,
  formalized: null,
  formalizedHtml: null,
};

const FORMALIZED = {
  pid: 'P1002',
  markdown: '# P1002 过河卒\n\n## 题目概要\n\n棋盘上求路径数。\n',
  html: '<h1>P1002 过河卒</h1><h2>题目概要</h2><p>棋盘上求路径数。</p>',
  model: 'test-model',
  usage: { total_tokens: 1234 },
};

const ARCHIVE_ITEM = {
  pid: 'P1002',
  name: '[NOIP 2002 普及组] 过河卒',
  difficulty: { value: 2, label: '普及−' },
  tags: ['动态规划 DP'],
  savedAt: '2026-11-30T03:30:00.000Z',
  formalizedAt: null,
};

function jsonResponse(body, status = 200) {
  // 每次返回深拷贝，避免前端把状态写回共享桩数据
  return { ok: status < 400, status, json: async () => structuredClone(body) };
}

function makeFetch(options = {}) {
  const calls = [];
  const deleted = [];
  const {
    problem = PAYLOAD,
    problemStatus = 200,
    items = [ARCHIVE_ITEM],
    archived = { ...PAYLOAD, archived: true, cached: undefined },
    formalized = FORMALIZED,
    mistralConfigured = true,
  } = options;

  const fetchImpl = async (url, init = {}) => {
    const target = String(url);
    const method = init.method ?? 'GET';
    calls.push({ url: target, method });

    if (target === '/api/shutdown') {
      return jsonResponse({ ok: true, message: '工作台即将关闭' });
    }
    if (target === '/api/meta') {
      return jsonResponse({
        mistral: { configured: mistralConfigured, model: 'test-model' },
        archiveDir: '/tmp/problems',
      });
    }
    if (target === '/api/archive') return jsonResponse({ items });
    if (target.startsWith('/api/archive/')) {
      if (method === 'DELETE') {
        const pid = decodeURIComponent(target.slice('/api/archive/'.length));
        deleted.push(pid);
        return jsonResponse({ ok: true, pid, removed: [`${pid}.md`, `${pid}.json`] });
      }
      if (!archived) return jsonResponse({ error: { code: 'archive_not_found', message: '本地没有' } }, 404);
      return jsonResponse(archived);
    }
    if (target.endsWith('/formalize')) {
      if (formalized?.error) return jsonResponse(formalized, formalized.status ?? 500);
      return jsonResponse(formalized);
    }
    if (target.startsWith('/api/problems/')) {
      if (problemStatus >= 400) {
        return jsonResponse(
          { error: { code: 'upstream_unreachable', message: '请求 www.luogu.com.cn 失败' } },
          problemStatus,
        );
      }
      return jsonResponse(problem);
    }
    return jsonResponse({ error: { code: 'not_found', message: '接口不存在' } }, 404);
  };

  return { calls, deleted, fetch: fetchImpl };
}

function boot(api, { search = '', confirmResult = true } = {}) {
  const dom = new JSDOM(html, {
    url: `http://127.0.0.1:5180/${search}`,
    runScripts: 'outside-only',
    pretendToBeVisual: true,
  });
  dom.window.confirm = () => confirmResult;
  dom.window.fetch = api.fetch;
  dom.window.eval(script);
  return dom;
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const settle = async (times = 4) => {
  for (let i = 0; i < times; i += 1) await tick();
};

test('输入题号时即时拼接链接', () => {
  const api = makeFetch();
  const dom = boot(api);
  const { document, Event } = dom.window;
  const input = document.getElementById('pid-input');
  const preview = document.getElementById('url-preview');

  assert.match(preview.textContent, /填入题号/);

  input.value = 'P1002';
  input.dispatchEvent(new Event('input'));
  assert.equal(preview.textContent, 'www.luogu.com.cn/problem/P1002');
  assert.equal(preview.getAttribute('href'), 'https://www.luogu.com.cn/problem/P1002');

  input.value = 'hello';
  input.dispatchEvent(new Event('input'));
  assert.match(preview.textContent, /填入题号/);
  assert.equal(preview.getAttribute('href'), null);
});

test('提交后渲染题目信息，并刷新本地存档列表', async () => {
  const api = makeFetch();
  const dom = boot(api);
  const { document, Event } = dom.window;

  document.getElementById('pid-input').value = 'p1002';
  document.getElementById('fetch-form').dispatchEvent(new Event('submit'));
  await settle();

  assert.ok(api.calls.some((call) => call.url === '/api/problems/p1002'));
  assert.equal(document.getElementById('result').hidden, false);
  assert.match(document.getElementById('result-title').textContent, /过河卒/);
  assert.match(document.getElementById('result-meta').textContent, /普及−/);
  assert.match(document.getElementById('result-meta').textContent, /30\.7%/);
  assert.match(document.getElementById('result-meta').textContent, /中文翻译/);
  assert.match(document.getElementById('view-preview').innerHTML, /<h2>题目描述<\/h2>/);
  assert.match(document.getElementById('source-code').textContent, /## 题目描述/);
  assert.match(document.getElementById('view-meta').textContent, /已抓取/);

  assert.ok(api.calls.some((call) => call.url === '/api/archive'));

  const download = document.getElementById('download-link');
  assert.equal(download.getAttribute('href'), '/api/archive/P1002/markdown?download=1');
  assert.equal(download.getAttribute('download'), 'P1002.md');
  assert.equal(document.getElementById('open-link').getAttribute('href'), PAYLOAD.url);
  assert.equal(dom.window.location.search, '?pid=P1002');

  assert.equal(document.getElementById('history').hidden, false);
  assert.match(document.getElementById('history-list').textContent, /P1002/);
  assert.equal(document.getElementById('history-count').textContent, '1 份');
});

test('本地存档列表可点击加载，不访问网络', async () => {
  const api = makeFetch();
  const dom = boot(api);
  const { document } = dom.window;
  await settle();

  const chip = document.querySelector('#history-list .chip');
  assert.ok(chip);
  assert.match(chip.textContent, /P1002/);

  chip.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
  await settle();

  assert.ok(api.calls.some((call) => call.url === '/api/archive/P1002'));
  assert.ok(!api.calls.some((call) => call.url.startsWith('/api/problems/')));
  assert.equal(document.getElementById('result').hidden, false);
  assert.match(document.getElementById('view-meta').textContent, /本地存档/);
  assert.equal(document.getElementById('pid-input').value, 'P1002');
});

test('形式化按钮调用接口并展示第三个视图', async () => {
  const api = makeFetch();
  const dom = boot(api);
  const { document, Event } = dom.window;

  document.getElementById('pid-input').value = 'P1002';
  document.getElementById('fetch-form').dispatchEvent(new Event('submit'));
  await settle();

  const button = document.getElementById('formalize-btn');
  assert.equal(button.disabled, false);
  assert.equal(button.textContent, '形式化题面');

  button.dispatchEvent(new Event('click'));
  await settle();

  const formalizeCall = api.calls.find((call) => call.url.endsWith('/formalize'));
  assert.ok(formalizeCall);
  assert.equal(formalizeCall.method, 'POST');
  assert.equal(formalizeCall.url, '/api/problems/P1002/formalize');

  const tab = document.querySelector('.view-tab[data-view="formalized"]');
  assert.equal(tab.hidden, false);
  assert.equal(tab.classList.contains('is-active'), true);
  assert.match(document.getElementById('view-formalized').innerHTML, /题目概要/);
  assert.equal(document.getElementById('view-formalized').hidden, false);
  assert.equal(document.getElementById('view-preview').hidden, true);
  assert.match(document.getElementById('notice').textContent, /形式化题面/);
  assert.equal(document.getElementById('formalize-btn').textContent, '重新形式化');

  const download = document.getElementById('download-link');
  assert.match(download.getAttribute('href'), /variant=formalized/);
  assert.equal(download.getAttribute('download'), 'P1002.formalized.md');
});

test('未配置 Mistral 时形式化按钮禁用', async () => {
  const api = makeFetch({ mistralConfigured: false });
  const dom = boot(api);
  const { document, Event } = dom.window;

  await settle();
  document.getElementById('pid-input').value = 'P1002';
  document.getElementById('fetch-form').dispatchEvent(new Event('submit'));
  await settle();

  const button = document.getElementById('formalize-btn');
  assert.equal(button.disabled, true);
  assert.match(button.title, /MISTRAL_API_KEY/);
  assert.ok(!api.calls.some((call) => call.url.endsWith('/formalize')));
});

test('形式化失败时提示错误且不产生第三视图', async () => {
  const api = makeFetch({
    formalized: { error: { code: 'mistral_not_configured', message: '未配置 MISTRAL_API_KEY' }, status: 503 },
  });
  const dom = boot(api);
  const { document, Event } = dom.window;

  document.getElementById('pid-input').value = 'P1002';
  document.getElementById('fetch-form').dispatchEvent(new Event('submit'));
  await settle();

  document.getElementById('formalize-btn').dispatchEvent(new Event('click'));
  await settle();

  assert.match(document.getElementById('notice').textContent, /MISTRAL_API_KEY/);
  assert.equal(document.querySelector('.view-tab[data-view="formalized"]').hidden, true);
});

test('抓取失败时回退到本地存档', async () => {
  const api = makeFetch({ problemStatus: 502 });
  const dom = boot(api);
  const { document, Event } = dom.window;

  document.getElementById('pid-input').value = 'P1002';
  document.getElementById('fetch-form').dispatchEvent(new Event('submit'));
  await settle();

  assert.equal(document.getElementById('result').hidden, false);
  assert.match(document.getElementById('view-meta').textContent, /本地存档/);
  assert.match(document.getElementById('notice').textContent, /本地存档/);
  assert.equal(document.getElementById('notice').classList.contains('is-info'), true);
});

test('抓取失败且无存档时报错', async () => {
  const api = makeFetch({ problemStatus: 502, archived: null });
  const dom = boot(api);
  const { document, Event } = dom.window;

  document.getElementById('pid-input').value = 'P999999';
  document.getElementById('fetch-form').dispatchEvent(new Event('submit'));
  await settle();

  assert.equal(document.getElementById('result').hidden, true);
  assert.match(document.getElementById('notice').textContent, /失败/);
});

test('非法题号不发请求', async () => {
  const api = makeFetch();
  const dom = boot(api);
  const { document, Event } = dom.window;
  await settle();

  document.getElementById('pid-input').value = 'abc';
  document.getElementById('fetch-form').dispatchEvent(new Event('submit'));
  await settle();

  assert.ok(!api.calls.some((call) => call.url.startsWith('/api/problems/')));
  assert.match(document.getElementById('notice').textContent, /有效题号/);
});

test('删除当前题面的存档后清空结果区', async () => {
  const api = makeFetch();
  const dom = boot(api);
  const { document, Event } = dom.window;

  document.getElementById('pid-input').value = 'P1002';
  document.getElementById('fetch-form').dispatchEvent(new Event('submit'));
  await settle();

  const button = document.getElementById('delete-btn');
  assert.equal(button.disabled, false);
  button.dispatchEvent(new Event('click'));
  await settle();

  assert.deepEqual(api.deleted, ['P1002']);
  assert.equal(document.getElementById('result').hidden, true);
  assert.equal(document.getElementById('empty').hidden, false);
  assert.match(document.getElementById('notice').textContent, /已删除 P1002 的本地存档/);
  assert.equal(document.getElementById('notice').classList.contains('is-info'), true);
});

test('取消确认时不发送删除请求', async () => {
  const api = makeFetch();
  const dom = boot(api, { confirmResult: false });
  const { document } = dom.window;
  await settle();

  const remove = document.querySelector('.chip-delete');
  assert.ok(remove);
  remove.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
  await settle();

  assert.deepEqual(api.deleted, []);
});

test('删除非当前题目不影响正在查看的结果', async () => {
  const other = {
    pid: 'P2000',
    name: '另一道题',
    difficulty: { value: 1, label: '入门' },
    tags: [],
    savedAt: '2026-11-30T02:00:00.000Z',
    formalizedAt: null,
  };
  const api = makeFetch({ items: [other, ARCHIVE_ITEM] });
  const dom = boot(api);
  const { document, Event } = dom.window;

  document.getElementById('pid-input').value = 'P1002';
  document.getElementById('fetch-form').dispatchEvent(new Event('submit'));
  await settle();

  const group = [...document.querySelectorAll('.chip-group')].find((item) =>
    item.textContent.includes('P2000'),
  );
  assert.ok(group);
  group.querySelector('.chip-delete').dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
  await settle();

  assert.deepEqual(api.deleted, ['P2000']);
  assert.equal(document.getElementById('result').hidden, false);
  assert.match(document.getElementById('result-title').textContent, /过河卒/);
});

test('深链接 ?pid= 自动抓取', async () => {
  const api = makeFetch();
  const dom = boot(api, { search: '?pid=P1002' });
  await settle();

  assert.ok(api.calls.some((call) => call.url === '/api/problems/P1002'));
  assert.equal(dom.window.document.getElementById('pid-input').value, 'P1002');
  assert.equal(dom.window.document.getElementById('result').hidden, false);
});

test('关闭工作台会调用关闭接口并切到已关闭状态', async () => {
  const api = makeFetch();
  const dom = boot(api);
  const { document, Event } = dom.window;

  const button = document.getElementById('shutdown-btn');
  button.dispatchEvent(new Event('click'));
  await settle();

  assert.ok(api.calls.some((call) => call.url === '/api/shutdown' && call.method === 'POST'));
  assert.equal(document.getElementById('closed').hidden, false);
  assert.equal(document.getElementById('tool-problem').hidden, true);
  assert.equal(button.disabled, true);
  assert.equal(button.textContent, '已关闭');
});

test('取消确认时不发送关闭请求', async () => {
  const api = makeFetch();
  const dom = boot(api, { confirmResult: false });

  dom.window.document.getElementById('shutdown-btn').dispatchEvent(new dom.window.Event('click'));
  await settle();

  assert.ok(!api.calls.some((call) => call.url === '/api/shutdown'));
  assert.equal(dom.window.document.getElementById('closed').hidden, true);
});
