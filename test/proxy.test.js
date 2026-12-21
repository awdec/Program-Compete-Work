import test from 'node:test';
import assert from 'node:assert/strict';
import { config } from '../server/config.js';
import { isNoProxy, shouldProxy } from '../server/lib/fetch.js';

test('isNoProxy 支持常见写法', () => {
  assert.equal(isNoProxy('localhost', ''), true);
  assert.equal(isNoProxy('127.0.0.1', ''), true);
  assert.equal(isNoProxy('api.mistral.ai', ''), false);

  assert.equal(isNoProxy('example.com', 'example.com'), true);
  assert.equal(isNoProxy('api.example.com', '.example.com'), true);
  assert.equal(isNoProxy('api.example.com', '*.example.com'), true);
  assert.equal(isNoProxy('api.example.com', 'example.com:8080'), true);
  assert.equal(isNoProxy('api.example.com', 'other.com, example.com'), true);
  assert.equal(isNoProxy('anything.dev', '*'), true);

  assert.equal(isNoProxy('notexample.com', 'example.com'), false);
  assert.equal(isNoProxy('api.mistral.ai', 'example.com'), false);
});

test('shouldProxy 按配置与 NO_PROXY 决策', () => {
  const original = { ...config.proxy };
  try {
    config.proxy.url = 'http://127.0.0.1:7897';
    config.proxy.noProxy = 'localhost,internal.example';

    assert.equal(shouldProxy('https://api.mistral.ai/v1/chat/completions'), true);
    assert.equal(shouldProxy('https://sub.internal.example/x'), false);
    assert.equal(shouldProxy('http://127.0.0.1:5180/api/meta'), false);
    assert.equal(shouldProxy('not a url'), false);

    config.proxy.url = '';
    assert.equal(shouldProxy('https://api.mistral.ai/'), false);
  } finally {
    Object.assign(config.proxy, original);
  }
});
