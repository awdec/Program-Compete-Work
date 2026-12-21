import { marked } from 'marked';
import sanitizeHtml from 'sanitize-html';

export const DIFFICULTY_LABELS = {
  0: '暂无评定',
  1: '入门',
  2: '普及−',
  3: '普及/提高−',
  4: '普及+/提高',
  5: '提高+/省选−',
  6: '省选/NOI−',
  7: 'NOI/NOI+/CTSC',
};

/** 把题面里的站内相对链接补成绝对地址，避免预览时跳到本服务。 */
function absolutize(rawHref, baseUrl) {
  if (!rawHref || !baseUrl) return rawHref;
  try {
    return new URL(rawHref, baseUrl).toString();
  } catch {
    return rawHref;
  }
}

function buildSanitizeOptions(baseUrl) {
  const rewriteLink = (name, attribs) => {
    const next = { ...attribs };
    if (name === 'a') {
      next.href = absolutize(next.href, baseUrl);
      next.target = '_blank';
      next.rel = 'noopener noreferrer';
    } else if (name === 'img') {
      next.src = absolutize(next.src, baseUrl);
    }
    return { tagName: name, attribs: next };
  };

  return {
    allowedTags: [...sanitizeHtml.defaults.allowedTags, 'img', 'details', 'summary'],
    allowedAttributes: {
      a: ['href', 'name', 'target', 'rel'],
      img: ['src', 'alt', 'title', 'width', 'height', 'align'],
      code: ['class'],
      div: ['class'],
      span: ['class', 'style'],
      th: ['align'],
      td: ['align'],
    },
    allowedSchemes: ['http', 'https', 'mailto', 'data'],
    transformTags: { a: rewriteLink, img: rewriteLink },
  };
}

function fence(code, lang = 'text') {
  const body = String(code ?? '').replace(/\s+$/, '');
  const ticks = body.includes('```') ? '````' : '```';
  return `${ticks}${lang}\n${body}\n${ticks}`;
}

export function formatTimeLimit(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return null;
  if (ms % 1000 === 0) return `${ms / 1000} s`;
  return `${ms} ms`;
}

export function formatMemoryLimit(kb) {
  if (!Number.isFinite(kb) || kb <= 0) return null;
  const mb = kb / 1024;
  const rounded = Number.isInteger(mb) ? mb : Math.round(mb * 100) / 100;
  return `${rounded} MB`;
}

const num = (n) => (Number.isFinite(n) ? n.toLocaleString('en-US') : '0');

function formatSection(title, body) {
  return body ? `## ${title}\n\n${body.trim()}` : null;
}

function formatSample(sample, index) {
  const n = sample.index ?? index + 1;
  return `## 样例 #${n}\n\n### 输入 #${n}\n\n${fence(sample.input)}\n\n### 输出 #${n}\n\n${fence(sample.output)}`;
}

/**
 * 题面正文：背景/描述、输入输出格式、样例、提示。
 * 不含标题，也不含链接/难度/时限/标签/提交数这些元信息。
 * @param {{sections?: object, samples?: Array}} problem
 * @param {{includeBackground?: boolean}} [options]
 */
export function buildStatementMarkdown(problem, { includeBackground = true } = {}) {
  const blocks = [
    includeBackground ? formatSection('题目背景', problem.sections?.background) : null,
    formatSection('题目描述', problem.sections?.description),
    formatSection('输入格式', problem.sections?.inputFormat),
    formatSection('输出格式', problem.sections?.outputFormat),
    ...(problem.samples ?? []).map(formatSample),
    formatSection('提示', problem.sections?.hint),
  ].filter(Boolean);

  return blocks.join('\n\n');
}

/**
 * 完整存档：标题 → 元信息列表 → 题面正文。
 */
export function buildProblemMarkdown(problem) {
  const lines = [];
  const heading = [problem.pid, problem.name].filter(Boolean).join(' ');
  lines.push(`# ${heading}`.trimEnd(), '');
  lines.push(`- 链接：${problem.url}`);

  const difficulty = problem.difficulty;
  if (difficulty?.label) {
    lines.push(`- 难度：${difficulty.label}（${difficulty.value}/7）`);
  }

  const time = formatTimeLimit(problem.limits?.timeMs);
  const memory = formatMemoryLimit(problem.limits?.memoryKb);
  if (time || memory) {
    const parts = [];
    if (time) parts.push(`时间限制 ${time}`);
    if (memory) parts.push(`内存限制 ${memory}`);
    lines.push(`- 限制：${parts.join(' ｜ ')}`);
  }

  if (problem.tags?.length) {
    lines.push(`- 标签：${problem.tags.join('、')}`);
  }

  if (problem.stats) {
    lines.push(`- 数据：提交 ${num(problem.stats.submit)} ｜ 通过 ${num(problem.stats.accepted)}`);
  }

  const statement = buildStatementMarkdown(problem);
  const body = [lines.join('\n'), statement].filter(Boolean).join('\n\n');
  return `${body.replace(/\n{3,}/g, '\n\n').trim()}\n`;
}

/**
 * 预览用：Markdown → 安全 HTML（第三方题面内容，必须消毒）。
 * @param {string} markdown
 * @param {{baseUrl?: string}} [options] 提供 baseUrl 时把相对链接/图片补成绝对地址
 */
export function renderMarkdownHtml(markdown, { baseUrl } = {}) {
  const raw = marked.parse(markdown, { async: false, gfm: true, breaks: false });
  return sanitizeHtml(raw, buildSanitizeOptions(baseUrl));
}
