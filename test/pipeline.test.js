import test from 'node:test';
import assert from 'node:assert/strict';
import { getProblem, clearProblemCache, clearTagCache } from '../server/services/luogu.js';
import { resetCookieJar } from '../server/lib/http.js';
import { config } from '../server/config.js';

// 测试桩替换的是 globalThis.fetch，先把代理关掉，确保走桩而不是真实网络
config.proxy.url = '';

const PROBLEM_PAYLOAD = {
  instance: 'main',
  template: 'problem.show',
  status: 200,
  data: {
    problem: {
      pid: 'P1002',
      type: 'P',
      name: '[NOIP 2002 普及组] 过河卒',
      difficulty: 2,
      totalSubmit: 1072096,
      totalAccepted: 329473,
      tags: [3, 82],
      limits: { time: [1000, 1000], memory: [128000, 128000] },
      samples: [['6 6 3 3\n', '6\n']],
      content: {
        background: '',
        description: '棋盘上 $A$ 点有一个过河卒。',
        formatI: '一行四个正整数。',
        formatO: '一个整数。',
        hint: '对于 $100 \\%$ 的数据。',
      },
    },
  },
};

function response(body, { status = 200, location, setCookies = [] } = {}) {
  return {
    status,
    headers: {
      get: (name) => (name.toLowerCase() === 'location' ? (location ?? null) : null),
      getSetCookie: () => setCookies,
    },
    text: async () => body,
  };
}

function page(payload = PROBLEM_PAYLOAD) {
  return `<!DOCTYPE html><html><head><script id="lentille-context" type="application/json">${JSON.stringify(payload)}</script></head><body></body></html>`;
}

const TAGS_BODY = JSON.stringify({
  tags: [
    { id: 3, name: '动态规划 DP' },
    { id: 82, name: 'NOIP 普及组' },
  ],
});

function useFetch(handler) {
  globalThis.fetch = handler;
}

test('302 校验、题面解析、标签映射与缓存都按预期工作', async () => {
  clearProblemCache();
  resetCookieJar();

  let pageHits = 0;
  const cookies = [];
  useFetch(async (url, init = {}) => {
    const target = String(url);
    if (target.endsWith('/_lfe/tags')) return response(TAGS_BODY);
    if (target.includes('/problem/P1002')) {
      pageHits += 1;
      cookies.push(init.headers?.cookie ?? '');
      if (pageHits === 1) {
        return response('', {
          status: 302,
          location: 'https://www.luogu.com.cn/problem/P1002',
          setCookies: ['C3VK=abc123; Max-Age=300; Path=/'],
        });
      }
      return response(page());
    }
    throw new Error(`未预期的请求：${target}`);
  });

  const first = await getProblem('P1002');
  assert.equal(first.pid, 'P1002');
  assert.equal(first.name, '[NOIP 2002 普及组] 过河卒');
  assert.equal(first.difficulty.label, '普及−');
  assert.deepEqual(first.tags, ['动态规划 DP', 'NOIP 普及组']);
  assert.equal(first.samples.length, 1);
  assert.equal(first.samples[0].input, '6 6 3 3');
  assert.equal(first.cached, false);
  assert.match(first.markdown, /## 题目描述/);
  assert.match(first.html, /<h2>题目描述<\/h2>/);

  // 首次无 Cookie，302 后带上了服务端下发的校验 Cookie
  assert.equal(cookies[0], '');
  assert.equal(cookies[1], 'C3VK=abc123');

  const second = await getProblem('P1002');
  assert.equal(second.cached, true);
  assert.equal(second.markdown, first.markdown);
  assert.equal(pageHits, 2);

  const forced = await getProblem('P1002', { force: true });
  assert.equal(forced.cached, false);
  assert.equal(pageHits, 3);
  assert.equal(cookies[2], 'C3VK=abc123');
});

test('上游 404 映射为 problem_not_found', async () => {
  clearProblemCache();
  resetCookieJar();
  useFetch(async (url) => {
    if (String(url).endsWith('/_lfe/tags')) return response(TAGS_BODY);
    return response('not found', { status: 404 });
  });

  await assert.rejects(
    () => getProblem('P999999'),
    (err) => err.status === 404 && err.code === 'problem_not_found',
  );
});

test('页面里没有题面数据时报 502 并重试三次', async () => {
  clearProblemCache();
  resetCookieJar();
  let hits = 0;
  useFetch(async (url) => {
    if (String(url).endsWith('/_lfe/tags')) return response(TAGS_BODY);
    hits += 1;
    return response('<html><body>风控页</body></html>');
  });

  await assert.rejects(
    () => getProblem('P1234'),
    (err) => err.status === 502 && err.code === 'payload_missing',
  );
  assert.equal(hits, 3);
});

test('网络异常包装成 502 upstream_unreachable', async () => {
  clearProblemCache();
  resetCookieJar();
  useFetch(async () => {
    throw new TypeError('fetch failed');
  });

  await assert.rejects(
    () => getProblem('P4321'),
    (err) => err.status === 502 && err.code === 'upstream_unreachable',
  );
});

test('标签接口失败不影响题面', async () => {
  clearProblemCache();
  clearTagCache();
  resetCookieJar();
  useFetch(async (url) => {
    if (String(url).endsWith('/_lfe/tags')) return response('boom', { status: 500 });
    return response(page());
  });

  const problem = await getProblem('P2000');
  assert.deepEqual(problem.tags, []);
  assert.match(problem.markdown, /## 题目描述/);
});

test('只有 contenu 字段时也能取到题面', async () => {
  clearProblemCache();
  resetCookieJar();
  const payload = {
    data: {
      problem: {
        pid: 'P3000',
        name: '旧字段题目',
        difficulty: 1,
        tags: [],
        samples: [],
        contenu: { description: '旧字段描述' },
      },
    },
  };
  useFetch(async (url) => {
    if (String(url).endsWith('/_lfe/tags')) return response('{"tags":[]}');
    return response(page(payload));
  });

  const problem = await getProblem('P3000');
  assert.equal(problem.sections.description, '旧字段描述');
  assert.match(problem.markdown, /旧字段描述/);
});

test('多语言题目优先抓中文题面', async () => {
  clearProblemCache();
  clearTagCache();
  resetCookieJar();

  const payload = {
    data: {
      problem: {
        pid: 'P18127',
        name: '[ICPC 2026 Seoul R] Potion Shop',
        difficulty: 5,
        tags: [],
        samples: [['1 2 3\n', 'A\n']],
        content: {
          locale: 'en',
          name: 'Potion Shop',
          description: 'Two apprentices play a game.',
          formatI: 'Three integers.',
          formatO: 'Print the winner.',
          hint: 'n <= 2e5',
        },
      },
      translations: {
        en: {
          locale: 'en',
          name: 'Potion Shop',
          description: 'Two apprentices play a game.',
        },
        'zh-CN': {
          locale: 'zh-CN',
          name: '魔药店',
          description: '药水店里的两名学徒。',
          formatI: '三个整数。',
          formatO: '输出胜者。',
          hint: 'n 不超过 2e5。',
        },
      },
    },
  };

  useFetch(async (url) => {
    if (String(url).endsWith('/_lfe/tags')) return response('{"tags":[]}');
    return response(page(payload));
  });

  const problem = await getProblem('P18127');
  assert.equal(problem.locale, 'zh-CN');
  assert.equal(problem.translated, true);
  assert.match(problem.name, /魔药店/);
  assert.match(problem.sections.description, /学徒/);
  assert.match(problem.sections.inputFormat, /三个整数/);
  assert.match(problem.markdown, /## 题目描述\n\n药水店/);
  assert.doesNotMatch(problem.markdown, /Two apprentices/);
});
