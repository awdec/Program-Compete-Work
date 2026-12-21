import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parsePid,
  problemUrl,
  extractLentille,
  pickLocalizedContent,
} from '../server/services/luogu.js';
import { formatMemoryLimit, formatTimeLimit, DIFFICULTY_LABELS } from '../server/lib/markdown.js';

test('parsePid 接受裸题号', () => {
  assert.equal(parsePid('P1002'), 'P1002');
  assert.equal(parsePid('  P1002  '), 'P1002');
  assert.equal(parsePid('p1002'), 'p1002');
  assert.equal(parsePid('B2001'), 'B2001');
  assert.equal(parsePid('AT_abc001_a'), 'AT_abc001_a');
});

test('parsePid 能从各种链接里取出题号', () => {
  assert.equal(parsePid('https://www.luogu.com.cn/problem/P1002'), 'P1002');
  assert.equal(parsePid('www.luogu.com.cn/problem/P1002'), 'P1002');
  assert.equal(parsePid('https://www.luogu.com.cn/problem/P1002?contestId=1'), 'P1002');
  assert.equal(parsePid('https://www.luogu.com.cn/problem/P1002#anchor'), 'P1002');
  assert.equal(parsePid('luogu.com.cn/problem/cf1a/'), 'cf1a');
  assert.equal(parsePid('P1002 过河卒'), 'P1002');
});

test('parsePid 拒绝非法输入', () => {
  assert.throws(() => parsePid(''), { status: 400 });
  assert.throws(() => parsePid('   '), { status: 400 });
  assert.throws(() => parsePid('hello'), { status: 400 });
  assert.throws(() => parsePid('1P002'), { status: 400 });
  assert.throws(() => parsePid('P-1002'), { status: 400 });
  assert.throws(() => parsePid('../../etc/passwd'), { status: 400 });
  assert.throws(() => parsePid('P1002/../../x'), { status: 400 });
  assert.throws(() => parsePid(null), { status: 400 });
});

test('problemUrl 拼接洛谷链接', () => {
  assert.equal(problemUrl('P1002'), 'https://www.luogu.com.cn/problem/P1002');
});

test('extractLentille 解析页面内嵌 JSON', () => {
  const html = `<script id="lentille-context" type="application/json">{"data":{"problem":{"pid":"P1"}}}</script>`;
  assert.deepEqual(extractLentille(html), { data: { problem: { pid: 'P1' } } });
  assert.equal(extractLentille('<html></html>'), null);
  assert.equal(extractLentille('<script id="lentille-context" type="application/json">{oops}</script>'), null);
});

test('限制格式化', () => {
  assert.equal(formatTimeLimit(1000), '1 s');
  assert.equal(formatTimeLimit(1500), '1500 ms');
  assert.equal(formatTimeLimit(null), null);
  assert.equal(formatMemoryLimit(131072), '128 MB');
  assert.equal(formatMemoryLimit(128000), '125 MB');
  assert.equal(formatMemoryLimit(0), null);
});

test('难度标签覆盖 0..7', () => {
  for (const level of [0, 1, 2, 3, 4, 5, 6, 7]) {
    assert.ok(DIFFICULTY_LABELS[level], `缺少难度 ${level}`);
  }
});

test('多语言题面优先中文翻译', () => {
  const raw = { content: { locale: 'en', name: 'Potion Shop', description: 'Two apprentices.' } };
  const translations = {
    en: { locale: 'en', name: 'Potion Shop', description: 'Two apprentices.' },
    'zh-CN': { locale: 'zh-CN', name: '魔药店', description: '药水店里的两名学徒。' },
  };

  const picked = pickLocalizedContent(raw, translations);
  assert.equal(picked.locale, 'zh-CN');
  assert.equal(picked.translated, true);
  assert.match(picked.content.description, /学徒/);
});

test('中文原题不会被翻译覆盖', () => {
  const raw = { content: { locale: 'zh-CN', description: '棋盘上有一个过河卒。' } };
  const translations = { 'zh-CN': { locale: 'zh-CN', description: '另一份中文。' } };

  const picked = pickLocalizedContent(raw, translations);
  assert.equal(picked.translated, false);
  assert.equal(picked.content.description, '棋盘上有一个过河卒。');
});

test('没有中文翻译时保留原文', () => {
  const raw = { content: { locale: 'en', description: 'story' } };

  assert.equal(pickLocalizedContent(raw, { en: raw.content }).locale, 'en');
  assert.equal(pickLocalizedContent(raw, {}).translated, false);

  const blank = pickLocalizedContent(raw, { 'zh-CN': { description: '   ' } });
  assert.equal(blank.content.description, 'story');
  assert.equal(blank.translated, false);
});

test('缺少 locale 字段时只要中文有正文就优先中文', () => {
  const raw = { content: { description: 'english body' } };
  const picked = pickLocalizedContent(raw, { 'zh-CN': { description: '中文正文' } });

  assert.equal(picked.content.description, '中文正文');
  assert.equal(picked.translated, true);
});
