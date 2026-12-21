import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { config } from '../server/config.js';
import { formalizeStatement, loadSystemPrompt } from '../server/services/mistral.js';

const realFetch = globalThis.fetch;
const ORIGINAL = { ...config.mistral, promptFile: config.promptFile, proxyUrl: config.proxy.url };
const API_URL = 'https://api.mistral.test/v1/chat/completions';

const okBody = (content) => ({
  model: 'test-model',
  choices: [{ message: { content } }],
  usage: { total_tokens: 42 },
});

test.before(() => {
  // 测试桩替换的是 globalThis.fetch，关掉代理才会命中桩
  config.proxy.url = '';
  config.mistral.apiKey = 'test-key';
  config.mistral.apiUrl = API_URL;
  config.mistral.model = 'test-model';
});

test.after(() => {
  globalThis.fetch = realFetch;
  Object.assign(config.mistral, {
    apiKey: ORIGINAL.apiKey,
    apiUrl: ORIGINAL.apiUrl,
    model: ORIGINAL.model,
    timeoutMs: ORIGINAL.timeoutMs,
  });
  config.promptFile = ORIGINAL.promptFile;
  config.proxy.url = ORIGINAL.proxyUrl;
});

test('系统提示词从本地文件读取', async () => {
  const prompt = await loadSystemPrompt();
  assert.match(prompt, /形式化题面/);
  assert.match(prompt, /输出结构/);
});

test('请求体包含系统提示词与题面，返回内容可用', async () => {
  let request;
  globalThis.fetch = async (url, init) => {
    request = { url: String(url), init };
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify(okBody('```markdown\n# 形式化题面\n\n正文\n```')),
    };
  };

  const result = await formalizeStatement('# P1002\n\n原题面');
  assert.equal(result.content, '# 形式化题面\n\n正文');
  assert.equal(result.model, 'test-model');
  assert.equal(result.usage.total_tokens, 42);

  const body = JSON.parse(request.init.body);
  assert.equal(request.url, API_URL);
  assert.equal(request.init.method, 'POST');
  assert.equal(request.init.headers.authorization, 'Bearer test-key');
  assert.equal(body.model, 'test-model');
  assert.equal(body.messages.length, 2);
  assert.equal(body.messages[0].role, 'system');
  assert.match(body.messages[0].content, /形式化题面/);
  assert.equal(body.messages[1].content, '# P1002\n\n原题面');
});

test('未配置 API Key 时直接报 503', async () => {
  config.mistral.apiKey = '';
  await assert.rejects(() => formalizeStatement('# x'), (err) => {
    assert.equal(err.status, 503);
    assert.equal(err.code, 'mistral_not_configured');
    assert.match(err.message, /MISTRAL_API_KEY/);
    return true;
  });
  config.mistral.apiKey = 'test-key';
});

test('上游 4xx/5xx 包装成 502', async () => {
  globalThis.fetch = async () => ({
    ok: false,
    status: 401,
    text: async () => '{"message":"Unauthorized"}',
  });

  await assert.rejects(() => formalizeStatement('# x'), (err) => {
    assert.equal(err.status, 502);
    assert.equal(err.code, 'mistral_upstream');
    assert.match(err.message, /401/);
    return true;
  });
});

test('上游返回非 JSON 时报 mistral_payload', async () => {
  globalThis.fetch = async () => ({ ok: true, status: 200, text: async () => '<html>oops</html>' });
  await assert.rejects(() => formalizeStatement('# x'), { status: 502, code: 'mistral_payload' });
});

test('上游返回空内容时报 mistral_empty', async () => {
  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    text: async () => JSON.stringify(okBody('   ')),
  });
  await assert.rejects(() => formalizeStatement('# x'), { status: 502, code: 'mistral_empty' });
});

test('超时映射为 504', async () => {
  globalThis.fetch = async () => {
    const error = new Error('aborted');
    error.name = 'AbortError';
    throw error;
  };
  await assert.rejects(() => formalizeStatement('# x'), { status: 504, code: 'mistral_timeout' });
});

test('网络异常映射为 502', async () => {
  globalThis.fetch = async () => {
    throw new TypeError('fetch failed');
  };
  await assert.rejects(() => formalizeStatement('# x'), { status: 502, code: 'mistral_unreachable' });
});

test('提示词文件缺失时报 prompt_missing', async () => {
  config.promptFile = path.join(os.tmpdir(), 'definitely-missing-prompt.md');
  await assert.rejects(() => formalizeStatement('# x'), { status: 500, code: 'prompt_missing' });
  config.promptFile = ORIGINAL.promptFile;
});
