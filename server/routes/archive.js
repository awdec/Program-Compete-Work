import { Router } from 'express';
import { loadArchived, listArchive } from '../services/library.js';
import { deleteArchivedProblem } from '../storage/problems.js';
import { parsePid } from '../services/luogu.js';
import { AppError } from '../lib/errors.js';

const router = Router();

/** GET /api/archive —— 本地已保存的题面列表（按保存时间倒序）。 */
router.get('/', async (req, res, next) => {
  try {
    res.json({ items: await listArchive() });
  } catch (err) {
    next(err);
  }
});

/** GET /api/archive/:pid —— 读取本地归档题面，不走网络。 */
router.get('/:pid', async (req, res, next) => {
  try {
    res.json(await loadArchived(parsePid(req.params.pid)));
  } catch (err) {
    next(err);
  }
});

/** GET /api/archive/:pid/markdown —— 原文；?variant=formalized 取形式化版本。 */
router.get('/:pid/markdown', async (req, res, next) => {
  try {
    const pid = parsePid(req.params.pid);
    const problem = await loadArchived(pid);
    const formalized = req.query.variant === 'formalized';

    if (formalized && !problem.formalized) {
      throw new AppError(404, `题号 ${problem.pid} 还没有形式化版本`, 'formalized_not_found');
    }

    res.type('text/markdown; charset=utf-8');
    if (req.query.download === '1') {
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${problem.pid}${formalized ? '.formalized' : ''}.md"`,
      );
    }
    res.send(formalized ? problem.formalized : problem.markdown);
  } catch (err) {
    next(err);
  }
});

/** DELETE /api/archive/:pid —— 删除该题号的本地文件。 */
router.delete('/:pid', async (req, res, next) => {
  try {
    const pid = parsePid(req.params.pid);
    const removed = await deleteArchivedProblem(pid);
    if (!removed.length) {
      throw new AppError(404, `本地没有题号 ${pid} 的存档`, 'archive_not_found');
    }
    res.json({ ok: true, pid, removed });
  } catch (err) {
    next(err);
  }
});

export default router;
