# CP Workbench

竞赛题目工作台。目前的两个能力：**洛谷题号 → 链接 → 题面 Markdown（自动存档）**，以及 **调用 Mistral 把题面改写成形式化题面**。

## 快速开始

```bash
npm install
cp .env.example .env      # Windows: copy .env.example .env，然后填 MISTRAL_API_KEY
npm start
```

打开 http://127.0.0.1:5180 。

- 只使用题面抓取：可以不配 `.env`，形式化按钮会置灰。
- 开发：`npm run dev`（`node --watch`），`npm test` 跑全部测试。

## 能做什么

**题面抓取**

- 输入 `P1002`、`p1002`，或直接粘贴 `www.luogu.com.cn/problem/P1002`，自动拼出 `https://www.luogu.com.cn/problem/P1002` 并抓取。
- 题面来自页面里的 SSR 数据（`lentille-context`），拿到的是**原始 Markdown**，公式、图片、列表都保持原样。
- 多语言题面（如 ICPC 原题）优先取中文翻译，没有中文才用原文；用了翻译会在标题下标注「中文翻译」。旧存档点「重新抓取」即可换成中文。
- 显示难度、时限/内存、通过率、算法标签；提供预览（本地 KaTeX 渲染公式）与 Markdown 源码两种视图，可复制、下载。
- 抓取结果缓存 10 分钟，同题号并发合并；「重新抓取」绕过缓存。
- 洛谷抓取失败时，如果本地有存档，自动回退显示存档并提示。

**本地存档（按题号多文件）**

每次抓取成功都会写入 `data/problems/`：

```text
data/problems/
├─ P1002.md               # 题面原文（Markdown）
├─ P1002.json             # 元数据：名称、难度、标签、样例、来源、抓取时间
└─ P1002.formalized.md    # 形式化题面（点了「形式化题面」才会生成）
```

顶栏的「关闭工作台」会先弹确认，再请求 `POST /api/shutdown`：服务端回完响应就关闭监听、断开 keep-alive 连接并退出进程，页面切换成「已关闭」提示。接口只接受 JSON 请求体并要求 `confirm: true`，避免被其它网页或误触关掉。

页面顶部的「本地已存」列表读的就是这个目录，点一下即可离线回看，不访问网络。每条记录右侧的 × 会删除该题号的全部本地文件；结果区的「删除存档」删除当前题目。两者都会先弹确认，删除后列表立即刷新，若删的正是当前题目则清空结果区。目录可用 `ARCHIVE_DIR` 改，已加入 `.gitignore`。「重新抓取」会用最新数据覆盖存档，并保留已形式化的时间标记。

**形式化题面**

题目结果区右上角的「形式化题面」按钮会 `POST /api/problems/:pid/formalize`，用 `.env` 里的 Mistral 配置把题面改写成结构化版本，结果展示为第三个视图，同时保存为 `<pid>.formalized.md`。

- 送给模型的只有题面正文：题目描述、输入/输出格式、样例、提示。标题、链接、难度、时限、标签、提交数都不会发送，模型不会据此做算法分类。
- 输出结构完全由系统提示词决定。`prompts/formalize.md` 当前定义的是：题意 / 输入格式 / 输出格式 / 输入样例 / 输出样例 / 数据范围；想加小节或换风格，直接改这个文件。
- 提示词每次请求都从磁盘读取，改完立即生效，不需要重启。
- 模型与接口地址由 `MISTRAL_MODEL`、`MISTRAL_API_URL` 决定，默认 `mistral-large-latest`。

## 配置

`.env`（参考 `.env.example`）：

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `MISTRAL_API_KEY` | 空 | 形式化功能必填 |
| `MISTRAL_MODEL` | `mistral-large-latest` | 调用的模型 |
| `MISTRAL_API_URL` | `https://api.mistral.ai/v1/chat/completions` | 兼容 OpenAI 风格的接口地址 |
| `MISTRAL_TIMEOUT_MS` | `120000` | 单次请求超时 |
| `PROXY_URL` | 取 `HTTPS_PROXY` / `HTTP_PROXY` | 出网代理，用于访问 Mistral；留空则直连 |
| `NO_PROXY` | 空（`localhost` 始终直连） | 不走代理的域名，逗号分隔，支持 `*.example.com` |
| `PORT` | `5180` | 服务端口 |
| `HOST` | `127.0.0.1` | 监听地址 |
| `ARCHIVE_DIR` | `data/problems` | 题面存档目录 |
| `FORMALIZE_PROMPT` | `prompts/formalize.md` | 系统提示词文件 |

## HTTP 接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/problems/:pid` | 抓取题面并归档；`?force=1` 绕过缓存 |
| `GET` | `/api/problems/:pid/markdown` | 纯 Markdown；`?download=1` 触发下载 |
| `POST` | `/api/problems/:pid/formalize` | 调 Mistral 生成形式化题面，写回存档 |
| `GET` | `/api/archive` | 已保存题面列表（按保存时间倒序） |
| `GET` | `/api/archive/:pid` | 读取本地存档，不访问网络 |
| `GET` | `/api/archive/:pid/markdown` | 存档 Markdown；`?variant=formalized` 取形式化版本 |
| `DELETE` | `/api/archive/:pid` | 删除该题号的所有本地文件 |
| `GET` | `/api/meta` | 服务信息：Mistral 是否已配置、模型、存档目录 |
| `GET` | `/api/health` | 健康检查 |
| `POST` | `/api/shutdown` | 停止工作台进程；需要 `application/json` 且 body 为 `{"confirm":true}` |

```bash
curl http://127.0.0.1:5180/api/problems/P1002/markdown
curl -X POST http://127.0.0.1:5180/api/problems/P1002/formalize
```

错误统一返回 `{ "error": { "code": "...", "message": "..." } }`：

- `invalid_pid`（400）、`problem_not_found` / `archive_not_found` / `formalized_not_found`（404）
- `upstream_status` / `upstream_payload` / `payload_missing`（502）、`upstream_timeout`（504）
- `mistral_not_configured`（503）、`mistral_upstream` / `mistral_payload` / `mistral_empty` / `mistral_unreachable`（502）、`mistral_timeout`（504）、`prompt_missing`（500）

## 目录结构

```text
cpwork/
├─ server/
│  ├─ index.js              # 启动入口
│  ├─ app.js                # Express 装配、静态资源、KaTeX 挂载、错误处理
│  ├─ config.js             # 加载 .env，集中管理配置
│  ├─ routes/
│  │  ├─ problems.js        # 抓取、Markdown 导出、形式化
│  │  └─ archive.js         # 本地存档列表 / 读取 / 删除
│  ├─ services/
│  │  ├─ luogu.js           # 题号解析、页面解析、标签映射、缓存
│  │  ├─ library.js         # 抓取+归档、读存档、形式化编排
│  │  └─ mistral.js         # Mistral 调用、提示词读取
│  ├─ storage/problems.js   # 按题号落盘的 .md / .json / .formalized.md
│  └─ lib/
│     ├─ http.js            # 带 Cookie 的抓取（处理洛谷 302 校验）
│     ├─ cache.js           # TTL 缓存 + 并发合并
│     ├─ markdown.js        # Markdown 组装、消毒、HTML 预览
│     └─ errors.js          # AppError
├─ prompts/formalize.md     # 形式化题面的系统提示词
├─ web/                     # 无需构建的前端
├─ data/problems/           # 题面存档（gitignored）
└─ test/                    # node:test：解析、抓取、存储、Mistral、HTTP、前端
```

## 实现要点

- **反爬校验**：洛谷对匿名请求先回 `302` 并下发 `C3VK` Cookie，直接 `fetch` 会拿到空壳页。`lib/http.js` 手动处理重定向、维护 Cookie 罐，第二次请求即能拿到完整页面。
- **出网代理**：`lib/fetch.js` 统一出网入口，按 `HTTPS_PROXY`/`PROXY_URL` 与 `NO_PROXY` 决定是否经 `undici` 的 `ProxyAgent` 转发。国内网络下 `api.mistral.ai` 常被 DNS 污染，配好代理即可；洛谷是否走代理同样由 `NO_PROXY` 控制。
- **题面来源**：`<script id="lentille-context" type="application/json">` 的 `data.problem.content` 本身就是 Markdown；标签 id 通过 `/_lfe/tags` 映射（该接口失败不影响题面）。
- **多语言**：`content` 是题目默认语言（可能是英文），其它语言在 `data.translations[locale]`；`pickLocalizedContent()` 优先中文，原题本来就是中文时不做替换。
- **存档写入**：先写临时文件再 `rename`，避免读到半截文件；题号先按 `^[A-Za-z][A-Za-z0-9_]{0,19}$` 校验，防止路径穿越。
- **提示词**：每次请求时从磁盘读取，改 `prompts/formalize.md` 不用重启；题面作为用户消息传入，系统提示词要求把它当数据而非指令。
- **模型输入**：`buildStatementMarkdown()` 只用归档里的 `sections` + `samples` 重新拼正文，元信息不参与；缺少结构化字段的旧存档会退化为从 Markdown 里裁掉标题和元信息行。
- **安全**：预览 HTML 经 `sanitize-html` 消毒，站内相对链接补成绝对地址。

## 扩展新的工具模块

1. `web/index.html` 的 `.tabs` 里加一个 `button.tab[data-tool=...]` 与对应面板；
2. `web/app.js` 按面板绑定事件，沿用现有的 `loadProblem` / `render` 模式；
3. 后端在 `server/routes/` 新增路由，在 `server/app.js` 里挂载。

## 已知限制

- 题面依赖目标题目公开可见；未登录抓取，看不到仅登录/比赛内可见的题目。
- 抓取频率过高可能触发洛谷风控，接口返回 `payload_missing`，等一会儿重试即可。
- 形式化结果由模型生成，可能漏掉原文细节；`prompts/formalize.md` 要求它把缺失信息写进「备注」，但仍建议对照原文检查。
- 预览用 KaTeX 渲染公式，导出/复制的 Markdown 保留原始 `$...$`。
