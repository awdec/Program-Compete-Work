import { AppError } from '../lib/errors.js';
import { LUOGU_ORIGIN, getProblem } from './luogu.js';
import { buildStatementMarkdown, renderMarkdownHtml } from '../lib/markdown.js';
import { formalizeStatement } from './mistral.js';
import {
  listArchivedProblems,
  readArchivedProblem,
  saveFormalized,
  saveProblem,
} from '../storage/problems.js';

function withHtml(problem) {
  return {
    ...problem,
    html: problem.html ?? renderMarkdownHtml(problem.markdown, { baseUrl: `${LUOGU_ORIGIN}/` }),
    formalizedHtml: problem.formalized
      ? renderMarkdownHtml(problem.formalized, { baseUrl: `${LUOGU_ORIGIN}/` })
      : null,
  };
}

/** 抓取题面并确保本地有存档（每份题面按题号存成本地文件）。 */
export async function fetchAndArchive(rawPid, options) {
  const problem = await getProblem(rawPid, options);
  // 存档被删过要补写；force 抓取拿到的是新数据，也要覆盖旧存档
  const existing = await readArchivedProblem(problem.pid).catch(() => null);
  if (!problem.cached || !existing) await saveProblem(problem);
  return { ...problem, archived: true };
}

/** 读本地归档的题面，不访问网络。 */
export async function loadArchived(rawPid) {
  const archived = await readArchivedProblem(rawPid);
  if (!archived) {
    throw new AppError(404, `本地没有保存题号 ${rawPid} 的题面`, 'archive_not_found');
  }
  return withHtml(archived);
}

export function listArchive() {
  return listArchivedProblems();
}

/**
 * 送进模型的输入：只保留题面正文（描述、输入/输出格式、样例、提示），
 * 去掉标题以及链接、难度、时限、标签、提交数这些元信息，避免模型据此做分类或复述。
 */
function statementForModel(problem) {
  const structured = buildStatementMarkdown(problem, { includeBackground: false });
  if (structured) return structured;

  // 兼容缺少结构化字段的旧存档：裁掉标题与元信息列表
  return String(problem.markdown ?? '')
    .replace(/^#\s.*\n+/, '')
    .replace(/^-\s*(?:链接|难度|限制|标签|数据)：.*(?:\n|$)/gm, '')
    .trim();
}

/**
 * 形式化题面：优先用本地归档的原文，没有就先抓取并归档；
 * 结果同时落盘为 <pid>.formalized.md。
 */
export async function formalizeProblem(rawPid) {
  const archived = await readArchivedProblem(rawPid);
  const source = archived ?? (await fetchAndArchive(rawPid));

  const statement = statementForModel(source);
  if (!statement) {
    throw new AppError(422, `题号 ${source.pid} 的题面正文为空，无法形式化`, 'empty_statement');
  }

  const result = await formalizeStatement(statement);
  await saveFormalized(source.pid, result.content);

  return {
    pid: source.pid,
    markdown: result.content,
    html: renderMarkdownHtml(result.content, { baseUrl: `${LUOGU_ORIGIN}/` }),
    model: result.model,
    usage: result.usage,
  };
}
