import { ProxyAgent, fetch as undiciFetch } from 'undici';
import { config } from '../config.js';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

/**
 * 判断 host 是否命中 NO_PROXY。支持 `*`、`example.com`、`.example.com`、`*.example.com`、`host:port`。
 */
export function isNoProxy(hostname, noProxy) {
  if (!hostname) return true;
  if (LOCAL_HOSTS.has(hostname)) return true;

  const host = hostname.toLowerCase();
  const rules = String(noProxy ?? '')
    .split(/[\s,]+/)
    .filter(Boolean);

  return rules.some((raw) => {
    if (raw === '*') return true;
    const rule = raw
      .replace(/^\*?\./, '')
      .replace(/:\d+$/, '')
      .toLowerCase();
    return host === rule || host.endsWith(`.${rule}`);
  });
}

export function shouldProxy(target) {
  if (!config.proxy.url) return false;
  let hostname;
  try {
    hostname = new URL(String(target)).hostname;
  } catch {
    return false;
  }
  return !isNoProxy(hostname, config.proxy.noProxy);
}

let agent = null;
let agentUrl = '';

function proxyAgent() {
  if (!agent || agentUrl !== config.proxy.url) {
    agent = new ProxyAgent(config.proxy.url);
    agentUrl = config.proxy.url;
  }
  return agent;
}

/**
 * 统一的出网 fetch：
 * - 没配代理，或目标命中 NO_PROXY：用内置 fetch（也便于测试替换 globalThis.fetch）
 * - 否则通过 undici 的 ProxyAgent 走代理
 */
export function httpFetch(target, init) {
  if (!shouldProxy(target)) return globalThis.fetch(target, init);
  return undiciFetch(target, { ...init, dispatcher: proxyAgent() });
}
