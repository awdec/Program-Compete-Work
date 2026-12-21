import { createApp } from './app.js';
import { config } from './config.js';

let closing = false;
let server;

/** 关掉监听、断开 keep-alive 连接，然后退出进程。 */
function shutdown() {
  if (closing) return;
  closing = true;
  console.log('\n正在停止工作台…');
  server.closeAllConnections?.();
  server.close(() => process.exit(0));
  // 兜底：2 秒内没退干净就强杀
  setTimeout(() => process.exit(0), 2000).unref();
}

server = createApp({ onShutdown: shutdown }).listen(config.port, config.host, () => {
  const shown = config.host === '0.0.0.0' || config.host === '::' ? 'localhost' : config.host;
  console.log(`CP Workbench 运行中 → http://${shown}:${config.port}`);
  console.log(`题面归档目录 → ${config.archiveDir}`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    console.log(`\n收到 ${signal}`);
    shutdown();
  });
}
