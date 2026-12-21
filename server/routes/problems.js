import { Router } from 'express';
import { parsePid } from '../services/luogu.js';
import { fetchAndArchive, formalizeProblem } from '../services/library.js';

const router = Router();

const isTruthy = (value) => value === '1' || value === 'true' || value === 'yes';

/** GET /api/problems/:pid —— 拼接链接、抓取页面、返回题面数据，并归档到本地。 */
router.get('/:pid', async (req, res, next) => {
  try {
    const problem = await fetchAndArchive(req.params.pid, {
      force: isTruthy(req.query.force),
    });
    res.json(problem);
  } catch (err) {
    next(err);
  }
});

/** GET /api/problems/:pid/markdown —— 直接拿纯 Markdown，方便 curl / 脚本。 */
router.get('/:pid/markdown', async (req, res, next) => {
  try {
    const pid = parsePid(req.params.pid);
    const problem = await fetchAndArchive(pid, { force: isTruthy(req.query.force) });
    res.type('text/markdown; charset=utf-8');
    if (isTruthy(req.query.download)) {
      res.setHeader('Content-Disposition', `attachment; filename="${problem.pid}.md"`);
    }
    res.send(problem.markdown);
  } catch (err) {
    next(err);
  }
});

/** POST /api/problems/:pid/formalize —— 调 Mistral 把题面改写成形式化版本。 */
router.post('/:pid/formalize', async (req, res, next) => {
  try {
    const pid = parsePid(req.params.pid);
    res.json(await formalizeProblem(pid));
  } catch (err) {
    next(err);
  }
});

export default router;
