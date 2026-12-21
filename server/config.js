import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Node 内置的 .env 读取，缺失时不报错（CI/测试环境可以不提供）
try {
  process.loadEnvFile(path.join(ROOT, '.env'));
} catch (err) {
  if (err?.code !== 'ENOENT') {
    console.warn(`[config] 读取 .env 失败：${err?.message ?? err}`);
  }
}

const int = (value, fallback) => {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const text = (value, fallback = '') => (value ?? '').trim() || fallback;

export const config = {
  root: ROOT,
  port: int(process.env.PORT, 5180),
  host: text(process.env.HOST, '127.0.0.1'),
  archiveDir: path.resolve(ROOT, text(process.env.ARCHIVE_DIR, 'data/problems')),
  promptFile: path.resolve(ROOT, text(process.env.FORMALIZE_PROMPT, 'prompts/formalize.md')),
  proxy: {
    // 只做 HTTPS 出网代理；不配置则全部直连
    url: text(
      process.env.PROXY_URL ||
        process.env.HTTPS_PROXY ||
        process.env.https_proxy ||
        process.env.HTTP_PROXY ||
        process.env.http_proxy,
    ),
    noProxy: text(process.env.NO_PROXY || process.env.no_proxy),
  },
  mistral: {
    apiKey: text(process.env.MISTRAL_API_KEY),
    model: text(process.env.MISTRAL_MODEL, 'mistral-large-latest'),
    apiUrl: text(process.env.MISTRAL_API_URL, 'https://api.mistral.ai/v1/chat/completions'),
    timeoutMs: int(process.env.MISTRAL_TIMEOUT_MS, 120000),
  },
};
