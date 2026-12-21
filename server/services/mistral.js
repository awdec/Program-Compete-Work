import fs from 'node:fs/promises';
import { config } from '../config.js';
import { AppError } from '../lib/errors.js';
import { httpFetch } from '../lib/fetch.js';

const shorten = (text) => (text.length > 300 ? `${text.slice(0, 300)}…` : text);

/** 去掉模型偶尔加上的整段代码围栏。 */
function stripOuterFence(text) {
  const trimmed = text.trim();
  const fenced = trimmed.match(/^```[A-Za-z]*\n([\s\S]*?)\n```$/);
  return fenced ? fenced[1].trim() : trimmed;
}

export function isMistralConfigured() {
  return Boolean(config.mistral.apiKey);
}

export async function loadSystemPrompt() {
  try {
    return await fs.readFile(config.promptFile, 'utf8');
  } catch (err) {
    if (err?.code === 'ENOENT') {
      throw new AppError(500, `找不到系统提示词文件：${config.promptFile}`, 'prompt_missing');
    }
    throw err;
  }
}

/**
 * 调用 Mistral Chat Completions 把题面改写成形式化版本。
 * @returns {Promise<{content: string, model: string, usage: object|null}>}
 */
export async function formalizeStatement(markdown) {
  if (!config.mistral.apiKey) {
    throw new AppError(
      503,
      '未配置 MISTRAL_API_KEY：请在项目根目录的 .env 里填写后重启服务',
      'mistral_not_configured',
    );
  }

  const systemPrompt = await loadSystemPrompt();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.mistral.timeoutMs);

  try {
    const response = await httpFetch(config.mistral.apiUrl, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        authorization: `Bearer ${config.mistral.apiKey}`,
      },
      body: JSON.stringify({
        model: config.mistral.model,
        temperature: 0.2,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: markdown },
        ],
      }),
    });

    const text = await response.text();
    if (!response.ok) {
      throw new AppError(
        502,
        `Mistral 返回 ${response.status}：${shorten(text)}`,
        'mistral_upstream',
      );
    }

    let payload;
    try {
      payload = JSON.parse(text);
    } catch {
      throw new AppError(502, 'Mistral 返回了非 JSON 内容', 'mistral_payload');
    }

    const content = payload?.choices?.[0]?.message?.content;
    if (typeof content !== 'string' || !content.trim()) {
      throw new AppError(502, 'Mistral 没有返回正文内容', 'mistral_empty');
    }

    return {
      content: stripOuterFence(content),
      model: payload.model ?? config.mistral.model,
      usage: payload.usage ?? null,
    };
  } catch (err) {
    if (err instanceof AppError) throw err;
    if (err?.name === 'AbortError') {
      throw new AppError(504, `Mistral 请求超时（${config.mistral.timeoutMs}ms）`, 'mistral_timeout');
    }
    throw new AppError(502, `调用 Mistral 失败：${err?.message || err}`, 'mistral_unreachable');
  } finally {
    clearTimeout(timer);
  }
}
