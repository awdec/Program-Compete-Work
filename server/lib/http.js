import { AppError } from './errors.js';
import { httpFetch } from './fetch.js';

export const DEFAULT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

const REDIRECT_STATUS = new Set([301, 302, 303, 307, 308]);

/**
 * 极简 Cookie 仓库。洛谷会对首次访问下发 C3VK 校验 Cookie 并 302 回自身，
 * 保存 Cookie 后重放请求即可拿到真正的页面，同时省掉后续请求的一次往返。
 */
const cookieJar = new Map();

function cookieHeaderFor(host) {
  const jar = cookieJar.get(host);
  if (!jar?.size) return '';
  return [...jar].map(([name, value]) => `${name}=${value}`).join('; ');
}

function storeCookies(host, setCookieHeaders) {
  if (!setCookieHeaders?.length) return;
  let jar = cookieJar.get(host);
  if (!jar) {
    jar = new Map();
    cookieJar.set(host, jar);
  }
  for (const raw of setCookieHeaders) {
    const [pair] = raw.split(';');
    const eq = pair.indexOf('=');
    if (eq <= 0) continue;
    const name = pair.slice(0, eq).trim();
    const value = pair.slice(eq + 1).trim();
    if (!name) continue;
    if (!value) jar.delete(name);
    else jar.set(name, value);
  }
}

export function resetCookieJar() {
  cookieJar.clear();
}

/**
 * 取文本响应，手动处理重定向以便在每一跳上带 Cookie。
 * @returns {Promise<{status:number,url:string,text:string}>}
 */
export async function fetchText(url, { timeoutMs = 20000, headers = {}, maxHops = 6 } = {}) {
  let current = url;

  for (let hop = 0; hop <= maxHops; hop += 1) {
    const target = new URL(current);
    const cookie = cookieHeaderFor(target.host);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const res = await httpFetch(current, {
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'user-agent': DEFAULT_UA,
          accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
          'accept-language': 'zh-CN,zh;q=0.9,en;q=0.8',
          ...(cookie ? { cookie } : {}),
          ...headers,
        },
      });

      storeCookies(target.host, res.headers.getSetCookie?.() ?? []);

      if (REDIRECT_STATUS.has(res.status)) {
        const location = res.headers.get('location');
        if (!location) {
          throw new AppError(502, `上游返回 ${res.status} 但没有 Location 头`, 'upstream_redirect');
        }
        current = new URL(location, current).toString();
        continue;
      }

      const text = await res.text();
      return { status: res.status, url: current, text };
    } catch (err) {
      if (err instanceof AppError) throw err;
      if (err?.name === 'AbortError') {
        throw new AppError(504, `请求 ${target.host} 超时（${timeoutMs}ms）`, 'upstream_timeout');
      }
      throw new AppError(
        502,
        `请求 ${target.host} 失败：${err?.message || err}`,
        'upstream_unreachable',
      );
    } finally {
      clearTimeout(timer);
    }
  }

  throw new AppError(502, `重定向次数超过 ${maxHops} 次`, 'too_many_redirects');
}
