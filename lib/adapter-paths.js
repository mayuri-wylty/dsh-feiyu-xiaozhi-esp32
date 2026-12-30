/**
 * 统一跨语言适配器路径解析（Wave 6 · T62）
 *
 * 优先级：显式配置 > 环境变量 > 仓库内 `adapters/` 归位副本 > 历史外部默认路径。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(__dirname, '..');

export const BUNDLED_DOUYIN_SCRIPT = path.join(REPO_ROOT, 'connectors', 'douyin', 'rpa_actions.py');
export const BUNDLED_WECHAT_DIR = path.join(REPO_ROOT, 'connectors', 'wechat');
export const BUNDLED_WECHAT_SCRIPT = path.join(BUNDLED_WECHAT_DIR, 'wechat_bot.py');

export const LEGACY_DOUYIN_SCRIPT = 'D:/social-auto-upload/douyin_interact.py';
export const LEGACY_WECHAT_SCRIPT = 'D:/wechat-bot/wechat_bot.py';

export function resolveDouyinScript(cfg) {
  const configured = cfg?.douyin?.script;
  if (typeof configured === 'string' && configured.trim()) return configured.trim();
  const envPath = process.env.FEIYU_DOUYIN_SCRIPT;
  if (typeof envPath === 'string' && envPath.trim()) return envPath.trim();
  if (fs.existsSync(BUNDLED_DOUYIN_SCRIPT)) return BUNDLED_DOUYIN_SCRIPT;
  return LEGACY_DOUYIN_SCRIPT;
}

export function resolveWechatScript(cfg) {
  const configured = cfg?.wechat?.script;
  if (typeof configured === 'string' && configured.trim()) return configured.trim();
  const envPath = process.env.FEIYU_WECHAT_SCRIPT;
  if (typeof envPath === 'string' && envPath.trim()) return envPath.trim();
  if (fs.existsSync(BUNDLED_WECHAT_SCRIPT)) return BUNDLED_WECHAT_SCRIPT;
  return LEGACY_WECHAT_SCRIPT;
}

export function resolveWechatDir() {
  return BUNDLED_WECHAT_DIR;
}
