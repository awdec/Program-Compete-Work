import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildProblemMarkdown,
  buildStatementMarkdown,
  renderMarkdownHtml,
} from '../server/lib/markdown.js';

const problem = {
  pid: 'P1002',
  name: '[NOIP 2002 普及组] 过河卒',
  url: 'https://www.luogu.com.cn/problem/P1002',
  difficulty: { value: 2, label: '普及−' },
  limits: { timeMs: 1000, memoryKb: 128000 },
  tags: ['动态规划 DP', '递推'],
  stats: { submit: 1072096, accepted: 329473 },
  samples: [
    { index: 1, input: '6 6 3 3', output: '6' },
    { index: 2, input: '1 1 0 0', output: '0' },
  ],
  sections: {
    background: '背景文字',
    description: '棋盘上 $A$ 点有一个过河卒。',
    inputFormat: '一行四个正整数。',
    outputFormat: '一个整数。',
    hint: '对于 $100 \\%$ 的数据。',
  },
};

test('生成的 Markdown 包含标题与元信息', () => {
  const md = buildProblemMarkdown(problem);
  assert.match(md, /^# P1002 \[NOIP 2002 普及组\] 过河卒$/m);
  assert.match(md, /- 链接：https:\/\/www\.luogu\.com\.cn\/problem\/P1002/);
  assert.match(md, /- 难度：普及−（2\/7）/);
  assert.match(md, /- 限制：时间限制 1 s ｜ 内存限制 125 MB/);
  assert.match(md, /- 标签：动态规划 DP、递推/);
  assert.match(md, /- 数据：提交 1,072,096 ｜ 通过 329,473/);
});

test('Markdown 小节顺序与样例块正确', () => {
  const md = buildProblemMarkdown(problem);
  const order = ['## 题目背景', '## 题目描述', '## 输入格式', '## 输出格式', '## 样例 #1', '## 提示'];
  const positions = order.map((title) => md.indexOf(title));
  assert.ok(positions.every((pos) => pos >= 0), '缺少小节');
  assert.deepEqual([...positions].sort((a, b) => a - b), positions, '小节顺序错乱');

  assert.match(md, /### 输入 #1\n\n```text\n6 6 3 3\n```/);
  assert.match(md, /### 输出 #2\n\n```text\n0\n```/);
  assert.match(md, /棋盘上 \$A\$ 点有一个过河卒。/);
});

test('空小节会被省略', () => {
  const md = buildProblemMarkdown({
    ...problem,
    samples: [],
    sections: { background: '', description: '只有描述', inputFormat: '', outputFormat: '', hint: '' },
  });
  assert.match(md, /## 题目描述/);
  assert.doesNotMatch(md, /## 题目背景/);
  assert.doesNotMatch(md, /## 样例/);
  assert.doesNotMatch(md, /## 提示/);
});

test('样例内容含反引号时加大围栏', () => {
  const md = buildProblemMarkdown({
    ...problem,
    samples: [{ index: 1, input: '```', output: 'x' }],
  });
  assert.match(md, /````text\n```\n````/);
});

test('预览 HTML 会消毒脚本与事件属性', () => {
  const md = '正文 <script>alert(1)</script> <img src="x" onerror="alert(2)" /> [链接](/discuss/show/1)';
  const html = renderMarkdownHtml(md, { baseUrl: 'https://www.luogu.com.cn/' });
  assert.doesNotMatch(html, /<script/i);
  assert.doesNotMatch(html, /onerror/i);
  assert.match(html, /href="https:\/\/www\.luogu\.com\.cn\/discuss\/show\/1"/);
  assert.match(html, /target="_blank"/);
  assert.match(html, /rel="noopener noreferrer"/);
});

test('相对图片地址补成绝对地址', () => {
  const html = renderMarkdownHtml('![图](/upload/a.png)', { baseUrl: 'https://www.luogu.com.cn/' });
  assert.match(html, /src="https:\/\/www\.luogu\.com\.cn\/upload\/a\.png"/);
});

test('题面正文不含标题与元信息', () => {
  const statement = buildStatementMarkdown(problem, { includeBackground: false });

  assert.match(statement, /^## 题目描述/m);
  assert.match(statement, /## 输入格式/);
  assert.match(statement, /## 输出格式/);
  assert.match(statement, /## 样例 #1/);
  assert.match(statement, /## 提示/);

  assert.doesNotMatch(statement, /^# /m);
  assert.doesNotMatch(statement, /^- (链接|难度|限制|标签|数据)：/m);
  assert.doesNotMatch(statement, /## 题目背景/);
});

test('题面正文默认保留题目背景', () => {
  const statement = buildStatementMarkdown(problem);
  assert.match(statement, /## 题目背景/);
  assert.match(statement, /背景文字/);
});

test('题面正文与完整存档的小节顺序一致', () => {
  const statement = buildStatementMarkdown(problem);
  const full = buildProblemMarkdown(problem);
  const order = ['## 题目背景', '## 题目描述', '## 输入格式', '## 输出格式', '## 样例 #1', '## 提示'];
  const inStatement = order.map((title) => statement.indexOf(title));
  assert.ok(inStatement.every((pos) => pos >= 0));
  assert.deepEqual([...inStatement].sort((a, b) => a - b), inStatement);
  assert.ok(full.indexOf('## 题目描述') > full.indexOf('# P1002'));
});
