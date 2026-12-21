const API_BASE = '/api/problems';
const ARCHIVE_BASE = '/api/archive';
const LUOGU_PREFIX = 'www.luogu.com.cn/problem/';

const $ = (id) => document.getElementById(id);

const els = {
  form: $('fetch-form'),
  input: $('pid-input'),
  fetchBtn: $('fetch-btn'),
  urlPreview: $('url-preview'),
  notice: $('notice'),
  history: $('history'),
  historyList: $('history-list'),
  historyCount: $('history-count'),
  empty: $('empty'),
  result: $('result'),
  resultTitle: $('result-title'),
  resultMeta: $('result-meta'),
  formalizeBtn: $('formalize-btn'),
  openLink: $('open-link'),
  copyBtn: $('copy-btn'),
  downloadLink: $('download-link'),
  refreshBtn: $('refresh-btn'),
  deleteBtn: $('delete-btn'),
  shutdownBtn: $('shutdown-btn'),
  tool: $('tool-problem'),
  closed: $('closed'),
  viewMeta: $('view-meta'),
  viewPreview: $('view-preview'),
  viewSource: $('view-source'),
  sourceCode: $('source-code'),
  viewFormalized: $('view-formalized'),
};

let current = null;
let activeView = 'preview';
let loading = false;
let formalizing = false;
let archiveItems = [];
let mistralReady = true;
let mistralModel = '';

/* ---------- helpers ---------- */

/** 与服务端 parsePid 保持一致的轻量校验，仅用于即时反馈。 */
function normalizePid(raw) {
  let value = String(raw ?? '').trim();
  if (!value) return '';
  const fromUrl = value.match(/\/problem\/([^/?#\s]+)/i);
  value = fromUrl ? fromUrl[1] : value.split(/[?#\s]/)[0];
  value = value.replace(/^\/+|\/+$/g, '');
  return /^[A-Za-z][A-Za-z0-9_]{0,19}$/.test(value) && /\d/.test(value) ? value : '';
}

function problemUrl(pid) {
  return `https://www.luogu.com.cn/problem/${encodeURIComponent(pid)}`;
}

const num = (n) => (Number.isFinite(n) ? n.toLocaleString('en-US') : '0');

function formatTime(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return '';
  return ms % 1000 === 0 ? `${ms / 1000} s` : `${ms} ms`;
}

function formatMemory(kb) {
  if (!Number.isFinite(kb) || kb <= 0) return '';
  const mb = kb / 1024;
  return `${Number.isInteger(mb) ? mb : Math.round(mb * 100) / 100} MB`;
}

const timeText = (iso) => {
  if (!iso) return '';
  const date = new Date(iso);
  return Number.isNaN(date.valueOf())
    ? ''
    : date.toLocaleTimeString('zh-CN', { hour12: false });
};

const dateTimeText = (iso) => {
  if (!iso) return '';
  const date = new Date(iso);
  return Number.isNaN(date.valueOf()) ? '' : date.toLocaleString('zh-CN', { hour12: false });
};

function flash(button, text) {
  if (button.dataset.timer) clearTimeout(Number(button.dataset.timer));
  if (!button.dataset.original) button.dataset.original = button.textContent;
  button.textContent = text;
  button.dataset.timer = String(
    setTimeout(() => {
      button.textContent = button.dataset.original;
    }, 1400),
  );
}

/* ---------- url preview ---------- */

function updateUrlPreview() {
  const pid = normalizePid(els.input.value);
  if (!pid) {
    els.urlPreview.textContent = '填入题号后自动拼接链接';
    els.urlPreview.classList.add('is-empty');
    els.urlPreview.removeAttribute('href');
    return;
  }
  els.urlPreview.textContent = `${LUOGU_PREFIX}${pid}`;
  els.urlPreview.href = problemUrl(pid);
  els.urlPreview.target = '_blank';
  els.urlPreview.rel = 'noopener';
  els.urlPreview.classList.remove('is-empty');
}

/* ---------- notices ---------- */

function showNotice(message, kind = 'error') {
  els.notice.textContent = message;
  els.notice.classList.toggle('is-info', kind === 'info');
  els.notice.hidden = false;
}

function hideNotice() {
  els.notice.hidden = true;
  els.notice.textContent = '';
}

/* ---------- archive list ---------- */

async function loadArchive() {
  try {
    const response = await fetch(ARCHIVE_BASE, { headers: { accept: 'application/json' } });
    const payload = await response.json();
    archiveItems = Array.isArray(payload?.items) ? payload.items : [];
  } catch {
    archiveItems = [];
  }
  renderHistory();
}

/** 确认框：正常返回 true/false；环境不支持时按“确认”处理。 */
function askConfirm(message) {
  try {
    return window.confirm(message) !== false;
  } catch {
    return true;
  }
}

/** 删除某题号的本地存档；若正在查看该题，则清空结果区。 */
async function removeArchived(pid) {
  const confirmed = askConfirm(
    `删除 ${pid} 的本地存档？\n会移除 ${pid}.md、${pid}.json 与形式化版本，无法撤销。`,
  );
  if (!confirmed) return;

  try {
    const response = await fetch(`${ARCHIVE_BASE}/${encodeURIComponent(pid)}`, {
      method: 'DELETE',
      headers: { accept: 'application/json' },
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok && response.status !== 404) {
      throw new Error(payload?.error?.message ?? `删除失败（HTTP ${response.status}）`);
    }

    if (current?.pid === pid) {
      current = null;
      els.result.hidden = true;
      els.empty.hidden = false;
      els.viewPreview.textContent = '';
      els.sourceCode.textContent = '';
      els.viewFormalized.textContent = '';
      updateFormalizeButton(null);
      updateDeleteButton(null);
    }

    showNotice(`已删除 ${pid} 的本地存档`, 'info');
    await loadArchive();
  } catch (error) {
    showNotice(error?.message || '删除失败，请稍后重试');
  }
}

function renderHistory() {
  els.history.hidden = archiveItems.length === 0;
  els.historyList.textContent = '';
  els.historyCount.textContent = archiveItems.length ? `${archiveItems.length} 份` : '';

  for (const item of archiveItems) {
    const group = document.createElement('span');
    group.className = 'chip-group';

    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'chip chip-archive';
    chip.textContent = [item.pid, item.name].filter(Boolean).join(' ');
    chip.title = [
      item.name,
      item.savedAt ? `保存于 ${dateTimeText(item.savedAt)}` : '',
      item.formalizedAt ? '已生成形式化题面' : '',
    ]
      .filter(Boolean)
      .join(' · ');
    chip.addEventListener('click', () => openArchived(item.pid));

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'chip-delete';
    remove.textContent = '×';
    remove.title = `删除 ${item.pid} 的本地存档`;
    remove.setAttribute('aria-label', `删除 ${item.pid} 的本地存档`);
    remove.addEventListener('click', (event) => {
      event.stopPropagation();
      removeArchived(item.pid);
    });

    group.append(chip, remove);
    els.historyList.append(group);
  }
}

/* ---------- rendering ---------- */

function metaTag(text, extraClass) {
  const tag = document.createElement('span');
  tag.className = extraClass ? `tag ${extraClass}` : 'tag';
  tag.textContent = text;
  return tag;
}

function renderMeta(problem) {
  els.resultMeta.textContent = '';
  const tags = [];

  const difficulty = problem.difficulty ?? {};
  tags.push(metaTag(`难度 ${difficulty.label ?? '未知'}`, `is-difficulty d${difficulty.value ?? 0}`));

  if (problem.translated) tags.push(metaTag('中文翻译'));

  const time = formatTime(problem.limits?.timeMs);
  const memory = formatMemory(problem.limits?.memoryKb);
  if (time || memory) {
    tags.push(metaTag([time, memory].filter(Boolean).join(' / ')));
  }

  const submit = problem.stats?.submit ?? 0;
  const accepted = problem.stats?.accepted ?? 0;
  if (submit > 0) {
    const rate = ((accepted / submit) * 100).toFixed(1);
    tags.push(metaTag(`通过 ${num(accepted)} / ${num(submit)}（${rate}%）`));
  }

  for (const name of problem.tags ?? []) tags.push(metaTag(name));
  els.resultMeta.append(...tags);
}

const MATH_DELIMITERS = [
  { left: '$$', right: '$$', display: true },
  { left: '$', right: '$', display: false },
  { left: '\\(', right: '\\)', display: false },
  { left: '\\[', right: '\\]', display: true },
];

/** KaTeX 由本地 /vendor 提供；未加载成功时保留原始 LaTeX，不影响其余内容。 */
function typesetMath(container) {
  if (typeof window.renderMathInElement !== 'function') return;
  window.renderMathInElement(container, {
    delimiters: MATH_DELIMITERS,
    throwOnError: false,
    ignoredTags: ['script', 'noscript', 'style', 'textarea', 'pre', 'code', 'option'],
  });
}

function setView(view) {
  if (view === 'formalized' && !current?.formalized) return;
  activeView = view;
  for (const tab of document.querySelectorAll('.view-tab')) {
    tab.classList.toggle('is-active', tab.dataset.view === view);
  }
  els.viewPreview.hidden = view !== 'preview';
  els.viewSource.hidden = view !== 'source';
  els.viewFormalized.hidden = view !== 'formalized';
  updateDownloadLink();
}

function updateDownloadLink() {
  if (!current) return;
  const formalized = activeView === 'formalized' && Boolean(current.formalized);
  const variant = formalized ? '&variant=formalized' : '';
  els.downloadLink.href = `${ARCHIVE_BASE}/${encodeURIComponent(current.pid)}/markdown?download=1${variant}`;
  els.downloadLink.setAttribute('download', `${current.pid}${formalized ? '.formalized' : ''}.md`);
}

function updateViewMeta(problem, origin) {
  const when = timeText(problem.fetchedAt);
  if (origin === 'archive') {
    els.viewMeta.textContent = ['本地存档', timeText(problem.savedAt)].filter(Boolean).join(' · ');
    return;
  }
  els.viewMeta.textContent = [problem.cached ? '缓存' : '已抓取', when].filter(Boolean).join(' · ');
}

function updateFormalizeButton(problem = current) {
  const button = els.formalizeBtn;
  if (formalizing) {
    button.disabled = true;
    button.textContent = '形式化中…';
    return;
  }
  if (!mistralReady) {
    button.disabled = true;
    button.textContent = '形式化题面';
    button.title = '未配置 MISTRAL_API_KEY：在项目根目录 .env 中填写后重启服务';
    return;
  }
  button.disabled = !problem;
  button.textContent = problem?.formalized ? '重新形式化' : '形式化题面';
  button.title = problem
    ? `用 ${mistralModel || 'Mistral'} 把题面改写成形式化版本，结果保存为 ${problem.pid}.formalized.md`
    : '';
}

function updateDeleteButton(problem = current) {
  els.deleteBtn.disabled = !problem;
  els.deleteBtn.title = problem ? `删除 ${problem.pid} 的本地存档` : '';
}

function renderFormalizedView() {
  els.viewFormalized.innerHTML = current?.formalizedHtml ?? '';
  typesetMath(els.viewFormalized);
  const tab = document.querySelector('.view-tab[data-view="formalized"]');
  if (tab) tab.hidden = !current?.formalized;
}

function render(problem, { origin = 'live' } = {}) {
  current = problem;

  els.empty.hidden = true;
  els.result.hidden = false;

  const link = document.createElement('a');
  link.href = problem.url;
  link.target = '_blank';
  link.rel = 'noopener';
  link.textContent = `${problem.pid} ${problem.name}`.trim();
  els.resultTitle.textContent = '';
  els.resultTitle.append(link);

  renderMeta(problem);

  els.openLink.href = problem.url;
  els.viewPreview.innerHTML = problem.html ?? '';
  els.sourceCode.textContent = problem.markdown ?? '';
  typesetMath(els.viewPreview);

  renderFormalizedView();
  setView('preview');
  updateViewMeta(problem, origin);
  updateFormalizeButton(problem);
  updateDeleteButton(problem);
}

/* ---------- data flow ---------- */

async function tryArchived(pid) {
  try {
    const response = await fetch(`${ARCHIVE_BASE}/${encodeURIComponent(pid)}`);
    if (!response.ok) return null;
    const payload = await response.json();
    return payload?.error ? null : payload;
  } catch {
    return null;
  }
}

async function loadProblem(rawPid, { force = false } = {}) {
  const pid = normalizePid(rawPid);
  if (!pid) {
    showNotice('请输入有效题号，例如 P1002');
    els.input.focus();
    return;
  }
  if (loading) return;

  loading = true;
  els.fetchBtn.disabled = true;
  els.fetchBtn.textContent = '获取中…';
  hideNotice();

  try {
    const query = force ? '?force=1' : '';
    const response = await fetch(`${API_BASE}/${encodeURIComponent(pid)}${query}`, {
      headers: { accept: 'application/json' },
    });
    const payload = await response.json().catch(() => null);

    if (!response.ok || !payload || payload.error) {
      throw new Error(payload?.error?.message ?? `请求失败（HTTP ${response.status}）`);
    }

    els.input.value = payload.pid;
    updateUrlPreview();
    render(payload);
    history.replaceState(null, '', `?pid=${encodeURIComponent(payload.pid)}`);
    loadArchive();
  } catch (error) {
    const archived = await tryArchived(pid);
    if (archived) {
      els.input.value = archived.pid;
      updateUrlPreview();
      render(archived, { origin: 'archive' });
      showNotice(`洛谷抓取失败（${error?.message || error}），已显示本地存档`, 'info');
      return;
    }

    showNotice(error?.message || '抓取失败，请稍后重试');
    current = null;
    els.result.hidden = true;
    els.empty.hidden = false;
  } finally {
    loading = false;
    els.fetchBtn.disabled = false;
    els.fetchBtn.textContent = '获取题面';
  }
}

async function openArchived(pid) {
  if (loading) return;
  loading = true;
  els.fetchBtn.disabled = true;
  hideNotice();

  try {
    const response = await fetch(`${ARCHIVE_BASE}/${encodeURIComponent(pid)}`);
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload || payload.error) {
      throw new Error(payload?.error?.message ?? `读取存档失败（HTTP ${response.status}）`);
    }
    els.input.value = payload.pid;
    updateUrlPreview();
    render(payload, { origin: 'archive' });
    history.replaceState(null, '', `?pid=${encodeURIComponent(payload.pid)}`);
  } catch (error) {
    showNotice(error?.message || '读取本地存档失败');
  } finally {
    loading = false;
    els.fetchBtn.disabled = false;
    els.fetchBtn.textContent = '获取题面';
  }
}

async function formalize() {
  if (!current || formalizing) return;

  const pid = current.pid;
  formalizing = true;
  updateFormalizeButton();
  hideNotice();

  try {
    const response = await fetch(`${API_BASE}/${encodeURIComponent(pid)}/formalize`, {
      method: 'POST',
      headers: { accept: 'application/json' },
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload || payload.error) {
      throw new Error(payload?.error?.message ?? `形式化失败（HTTP ${response.status}）`);
    }

    // 生成期间可能已经切到别的题目，此时只保留服务端存档，不改当前视图
    if (!current || current.pid !== pid) return;

    current.formalized = payload.markdown;
    current.formalizedHtml = payload.html;
    renderFormalizedView();
    setView('formalized');

    const tokens = payload.usage?.total_tokens;
    showNotice(
      `已用 ${payload.model ?? 'Mistral'} 生成形式化题面${tokens ? `（${tokens} tokens）` : ''}，保存为 ${pid}.formalized.md`,
      'info',
    );
    loadArchive();
  } catch (error) {
    showNotice(error?.message || '形式化失败，请稍后重试');
  } finally {
    formalizing = false;
    updateFormalizeButton();
    updateDownloadLink();
  }
}

async function copyActive() {
  const text = activeView === 'formalized' ? current?.formalized : current?.markdown;
  if (!text) return;

  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const holder = document.createElement('textarea');
    holder.value = text;
    holder.style.position = 'fixed';
    holder.style.opacity = '0';
    document.body.append(holder);
    holder.select();
    document.execCommand('copy');
    holder.remove();
  }
  flash(els.copyBtn, '已复制');
}

/** 关闭工作台：请求服务端停止进程，然后把界面切成“已关闭”。 */
async function shutdownWorkbench() {
  if (!askConfirm('关闭工作台？后台服务会停止，需要重新 npm start 才能继续使用。')) return;

  els.shutdownBtn.disabled = true;
  try {
    const response = await fetch('/api/shutdown', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ confirm: true }),
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload || payload.error) {
      throw new Error(payload?.error?.message ?? `关闭失败（HTTP ${response.status}）`);
    }
    showClosedState();
  } catch (error) {
    els.shutdownBtn.disabled = false;
    showNotice(error?.message || '关闭失败，请稍后重试');
  }
}

function showClosedState() {
  current = null;
  els.tool.hidden = true;
  els.closed.hidden = false;
  els.shutdownBtn.disabled = true;
  els.shutdownBtn.textContent = '已关闭';
}

async function loadMeta() {
  try {
    const response = await fetch('/api/meta');
    const payload = await response.json();
    mistralReady = Boolean(payload?.mistral?.configured);
    mistralModel = payload?.mistral?.model ?? '';
  } catch {
    mistralReady = false;
  }
  updateFormalizeButton();
}

/* ---------- wiring ---------- */

els.input.addEventListener('input', updateUrlPreview);

els.form.addEventListener('submit', (event) => {
  event.preventDefault();
  loadProblem(els.input.value);
});

for (const button of document.querySelectorAll('[data-pid]')) {
  button.addEventListener('click', () => {
    els.input.value = button.dataset.pid;
    updateUrlPreview();
    loadProblem(button.dataset.pid);
  });
}

for (const tab of document.querySelectorAll('.view-tab')) {
  tab.addEventListener('click', () => setView(tab.dataset.view));
}

els.copyBtn.addEventListener('click', copyActive);
els.formalizeBtn.addEventListener('click', formalize);

els.refreshBtn.addEventListener('click', () => {
  if (current) loadProblem(current.pid, { force: true });
});

els.deleteBtn.addEventListener('click', () => {
  if (current) removeArchived(current.pid);
});

els.shutdownBtn.addEventListener('click', shutdownWorkbench);

document.addEventListener('keydown', (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key === 'Enter' && current) {
    event.preventDefault();
    loadProblem(current.pid, { force: true });
  }
});

renderHistory();
updateUrlPreview();
loadMeta();
loadArchive();

window.addEventListener('load', () => {
  if (current?.html) typesetMath(els.viewPreview);
  if (current?.formalizedHtml) typesetMath(els.viewFormalized);
});

const deepLink = new URLSearchParams(location.search).get('pid');
if (deepLink) {
  els.input.value = deepLink;
  updateUrlPreview();
  loadProblem(deepLink);
}
