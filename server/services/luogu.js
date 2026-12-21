import { AppError } from '../lib/errors.js';
import { fetchText } from '../lib/http.js';
import { TtlCache, dedupe } from '../lib/cache.js';
import {
  DIFFICULTY_LABELS,
  buildProblemMarkdown,
  renderMarkdownHtml,
} from '../lib/markdown.js';

export const LUOGU_ORIGIN = 'https://www.luogu.com.cn';

const PID_PATTERN = /^[A-Za-z][A-Za-z0-9_]{0,19}$/;
const LENTILLE_PATTERN = /<script id="lentille-context" type="application\/json">([\s\S]*?)<\/script>/;

const problemCache = new TtlCache(10 * 60_000);
const tagsCache = new TtlCache(12 * 60 * 60_000);

/**
 * 解析用户输入：支持裸题号、小写、完整链接、带查询串的链接。
 * 只做格式校验，真正存在的题号以洛谷返回为准。
 */
export function parsePid(input) {
  if (typeof input !== 'string') {
    throw new AppError(400, '题号格式不正确', 'invalid_pid');
  }

  let value = input.trim();
  if (!value) {
    throw new AppError(400, '请输入题号，例如 P1002', 'invalid_pid');
  }

  const fromUrl = value.match(/\/problem\/([^/?#\s]+)/i);
  if (fromUrl) {
    value = fromUrl[1];
  } else {
    value = value.split(/[?#\s]/)[0];
  }
  value = value.replace(/^\/+|\/+$/g, '');

  if (!PID_PATTERN.test(value)) {
    throw new AppError(400, `题号格式不正确：${input}`, 'invalid_pid');
  }
  if (!/\d/.test(value)) {
    throw new AppError(400, `题号里没有数字：${input}`, 'invalid_pid');
  }

  return value;
}

export function problemUrl(pid) {
  return `${LUOGU_ORIGIN}/problem/${encodeURIComponent(pid)}`;
}

/** 从 SSR 页面里取出 lentille-context 的 JSON（洛谷把题面数据放在这里）。 */
export function extractLentille(html) {
  const matched = html.match(LENTILLE_PATTERN);
  if (!matched) return null;
  try {
    return JSON.parse(matched[1]);
  } catch {
    return null;
  }
}

function pickText(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : '';
}

function normalizeSections(content) {
  const source = content ?? {};
  return {
    background: pickText(source.background),
    description: pickText(source.description),
    inputFormat: pickText(source.formatI),
    outputFormat: pickText(source.formatO),
    hint: pickText(source.hint),
  };
}

const PREFERRED_LOCALES = ['zh-CN'];

function hasContent(block) {
  if (!block) return false;
  return ['description', 'formatI', 'formatO', 'hint', 'background'].some((key) =>
    Boolean(pickText(block[key])),
  );
}

/**
 * 多语言题面：优先中文。
 * 洛谷把默认语言放在 data.problem.content，其它语言放在 data.translations[locale]。
 */
export function pickLocalizedContent(raw, translations = {}) {
  const base = raw?.content ?? raw?.contenu ?? null;

  // 原题就是中文，直接用，不必看翻译
  if (base?.locale && PREFERRED_LOCALES.includes(base.locale)) {
    return { content: base, locale: base.locale, translated: false };
  }

  for (const locale of PREFERRED_LOCALES) {
    const candidate = translations?.[locale];
    if (hasContent(candidate)) {
      return { content: candidate, locale: candidate.locale ?? locale, translated: true };
    }
  }

  return { content: base, locale: base?.locale ?? null, translated: false };
}

/** 算法标签 id → 名称。失败不应阻断题面抓取。 */
export async function getTagNames() {
  const cached = tagsCache.get('all');
  if (cached) return cached;

  const { status, text } = await fetchText(`${LUOGU_ORIGIN}/_lfe/tags`, {
    headers: { accept: 'application/json' },
    timeoutMs: 8000,
  });
  if (status !== 200) {
    throw new AppError(502, `洛谷标签接口返回 HTTP ${status}`, 'upstream_status');
  }

  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    throw new AppError(502, '洛谷标签接口返回了非 JSON 内容', 'upstream_payload');
  }

  const map = new Map((payload.tags ?? []).map((tag) => [tag.id, tag.name]));
  tagsCache.set('all', map);
  return map;
}

async function loadProblemHtml(pid) {
  const url = problemUrl(pid);

  // 洛谷对匿名请求会先 302 下发校验 Cookie，Cookie 存在后第二次即可拿到页面。
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const { status, text } = await fetchText(url);
    if (status === 404) {
      throw new AppError(404, `洛谷上找不到题目 ${pid}`, 'problem_not_found');
    }
    if (status !== 200) {
      throw new AppError(502, `洛谷返回 HTTP ${status}`, 'upstream_status');
    }
    const payload = extractLentille(text);
    if (payload) return payload;
  }

  throw new AppError(
    502,
    '洛谷页面里没有解题面数据，可能触发了风控，请稍后重试',
    'payload_missing',
  );
}

async function loadProblem(pid) {
  const payload = await loadProblemHtml(pid);
  const raw = payload?.data?.problem;

  if (!raw) {
    throw new AppError(404, `洛谷上找不到题目 ${pid}`, 'problem_not_found');
  }

  const tagNames = await getTagNames().catch(() => new Map());
  const canonicalPid = raw.pid || pid;
  const localized = pickLocalizedContent(raw, payload?.data?.translations);
  const content = localized.content;

  const problem = {
    pid: canonicalPid,
    name: pickText(content?.name) || raw.name || '',
    url: problemUrl(canonicalPid),
    locale: localized.locale,
    translated: localized.translated,
    difficulty: {
      value: raw.difficulty ?? 0,
      label: DIFFICULTY_LABELS[raw.difficulty ?? 0] ?? '未知',
    },
    limits: {
      timeMs: raw.limits?.time?.[0] ?? null,
      memoryKb: raw.limits?.memory?.[0] ?? null,
    },
    tags: (raw.tags ?? []).map((id) => tagNames.get(id)).filter(Boolean),
    stats: {
      submit: raw.totalSubmit ?? 0,
      accepted: raw.totalAccepted ?? 0,
    },
    samples: (raw.samples ?? []).map(([input, output], index) => ({
      index: index + 1,
      input: String(input ?? '').replace(/\s+$/, ''),
      output: String(output ?? '').replace(/\s+$/, ''),
    })),
    sections: normalizeSections(content),
    fetchedAt: new Date().toISOString(),
  };

  problem.markdown = buildProblemMarkdown(problem);
  problem.html = renderMarkdownHtml(problem.markdown, { baseUrl: `${LUOGU_ORIGIN}/` });
  return problem;
}

/**
 * 对外入口：命中缓存直接返回，否则抓取并按题号缓存；并发请求合并。
 */
export async function getProblem(rawPid, { force = false } = {}) {
  const pid = parsePid(rawPid);

  if (!force) {
    const hit = problemCache.get(pid);
    if (hit) return { ...hit, cached: true };
  }

  return dedupe(`luogu:problem:${pid}`, async () => {
    const fresh = await loadProblem(pid);
    problemCache.set(pid, fresh);
    return { ...fresh, cached: false };
  });
}

export function clearProblemCache() {
  problemCache.clear();
}

export function clearTagCache() {
  tagsCache.clear();
}
