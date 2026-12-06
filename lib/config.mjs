import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

export const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const CONFIG_DIR = path.join(os.homedir(), '.ai-seminar');
export const CONFIG_PATH = path.join(CONFIG_DIR, 'config.json');
export const SESSIONS_DIR = path.join(CONFIG_DIR, 'sessions');
export const WORKDIR = path.join(CONFIG_DIR, 'workdir');

const PARENT_DIR = path.resolve(APP_DIR, '..');
const DETECTED_VAULT = fs.existsSync(path.join(PARENT_DIR, '.obsidian')) ? PARENT_DIR : APP_DIR;

const VERSION = '1.0.0';

const cli = (id, label, command, opts = {}) => ({
  id,
  type: 'cli',
  label,
  preset: opts.preset || id,
  command,
  stdinPrompt: !!opts.stdinPrompt,
  cwd: 'workdir',
  timeoutSec: opts.timeoutSec || 240,
  models: ['default'],
  defaultModel: 'default',
  enabled: opts.enabled !== false,
  note: opts.note || ''
});

export function defaultConfig() {
  return {
    version: VERSION,
    vaultRoot: DETECTED_VAULT,
    port: 8787,
    lastExportFolder: '',
    providers: [
      {
        id: 'deepseek',
        type: 'openai',
        label: 'DeepSeek',
        baseUrl: 'https://api.deepseek.com/v1',
        apiKey: '',
        models: ['deepseek-chat', 'deepseek-reasoner'],
        defaultModel: 'deepseek-chat',
        enabled: true
      },
      {
        id: 'openai',
        type: 'openai',
        label: 'OpenAI',
        baseUrl: 'https://api.openai.com/v1',
        apiKey: '',
        models: ['gpt-4o-mini', 'gpt-4o'],
        defaultModel: 'gpt-4o-mini',
        enabled: false
      },
      {
        id: 'openrouter',
        type: 'openai',
        label: 'OpenRouter',
        baseUrl: 'https://openrouter.ai/api/v1',
        apiKey: '',
        models: ['openai/gpt-4o-mini'],
        defaultModel: 'openai/gpt-4o-mini',
        enabled: false
      },
      {
        id: 'anthropic',
        type: 'anthropic',
        label: 'Anthropic API',
        baseUrl: 'https://api.anthropic.com',
        apiKey: '',
        models: ['claude-sonnet-4-5', 'claude-opus-4-6'],
        defaultModel: 'claude-sonnet-4-5',
        enabled: false
      },
      {
        id: 'gemini',
        type: 'gemini',
        label: 'Gemini API',
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
        apiKey: '',
        models: ['gemini-2.5-flash', 'gemini-2.5-pro'],
        defaultModel: 'gemini-2.5-flash',
        enabled: false
      },
      cli('claude-cli', 'Claude Code CLI（跟随本机配置）', ['claude', '-p', '--permission-mode', 'plan', '--model', '{model}', '{prompt}'], {
        preset: 'claude',
        models: ['default', 'opus', 'sonnet', 'haiku']
      }),
      cli('codex-cli', 'Codex（订阅）', ['codex', 'exec', '--skip-git-repo-check', '--sandbox', 'read-only', '-o', '{lastMessageFile}', '--model', '{model}', '-'], {
        preset: 'codex',
        stdinPrompt: true,
        timeoutSec: 300,
        models: ['default', 'gpt-5-codex']
      }),
      cli('gemini-cli', 'Gemini CLI（订阅，需安装）', ['gemini', '-m', '{model}', '-p', '{prompt}'], {
        preset: 'gemini',
        enabled: false,
        models: ['default', 'gemini-2.5-pro', 'gemini-2.5-flash'],
        note: '本机尚未安装 gemini CLI；安装并登录后启用即可。'
      }),
      {
        id: 'demo',
        type: 'demo',
        label: 'Demo 模型',
        baseUrl: '',
        apiKey: '',
        models: ['demo-fast', 'demo-deep'],
        defaultModel: 'demo-fast',
        enabled: true
      }
    ],
    panelists: [
      {
        id: 'p1',
        name: '分析师',
        providerId: 'demo',
        model: 'demo-fast',
        role: '你是一位严谨、结构化的分析师，擅长把问题拆成关键判断、理由、风险三部分。',
        color: '#5eead4',
        enabled: true
      },
      {
        id: 'p2',
        name: '批评者',
        providerId: 'demo',
        model: 'demo-deep',
        role: '你是一位善于从反例、边界条件和风险角度思考的审稿人，敢于指出别人方案里的漏洞。',
        color: '#a78bfa',
        enabled: true
      },
      {
        id: 'p3',
        name: '工程师',
        providerId: 'demo',
        model: 'demo-fast',
        role: '你是一位工程实现导向的顾问，关注可落地性、成本、维护和验证方式。',
        color: '#fbbf24',
        enabled: true
      }
    ],
    moderator: {
      id: 'moderator',
      name: '主持人',
      providerId: 'demo',
      model: 'demo-deep',
      role: '你是研讨会主持人，保持中立，负责归纳共识、分歧和最终结论。',
      color: '#f472b6',
      enabled: true
    },
    defaults: {
      rounds: 3,
      temperature: 0.7,
      maxTokens: 900,
      contextLimit: 24000,
      language: '中文'
    }
  };
}

function ensureDir(dir, mode) {
  fs.mkdirSync(dir, { recursive: true, mode });
}

export function ensureRuntimeDirs() {
  ensureDir(CONFIG_DIR, 0o700);
  ensureDir(SESSIONS_DIR, 0o700);
  ensureDir(WORKDIR, 0o700);
}

export function loadConfig() {
  ensureRuntimeDirs();
  let cfg;
  if (fs.existsSync(CONFIG_PATH)) {
    try {
      cfg = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
    } catch (err) {
      throw new Error(`配置文件损坏：${CONFIG_PATH}\n${err.message}`);
    }
  } else {
    cfg = defaultConfig();
    saveConfig(cfg);
    return cfg;
  }

  const fallback = defaultConfig();
  cfg.version = VERSION;
  cfg.vaultRoot = cfg.vaultRoot || fallback.vaultRoot;
  cfg.port = Number(cfg.port) || fallback.port;
  cfg.providers = Array.isArray(cfg.providers) ? cfg.providers : fallback.providers;
  cfg.panelists = Array.isArray(cfg.panelists) ? cfg.panelists : fallback.panelists;
  cfg.moderator = cfg.moderator || fallback.moderator;
  cfg.defaults = { ...fallback.defaults, ...(cfg.defaults || {}) };
  cfg.lastExportFolder = cfg.lastExportFolder || '';
  return cfg;
}

export function saveConfig(cfg) {
  ensureRuntimeDirs();
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2), { mode: 0o600 });
  try {
    fs.chmodSync(CONFIG_PATH, 0o600);
  } catch {
    /* ignore chmod failures */
  }
}

function maskKey(key) {
  if (!key) return '';
  if (key.length <= 8) return '••••';
  return `••••${key.slice(-4)}`;
}

export function maskConfig(cfg) {
  return {
    version: VERSION,
    vaultRoot: cfg.vaultRoot || DETECTED_VAULT,
    vaultName: path.basename(cfg.vaultRoot || DETECTED_VAULT),
    providers: (cfg.providers || []).map((p) => {
      const { apiKey, ...rest } = p;
      return {
        ...rest,
        hasKey: Boolean(apiKey),
        apiKeyHint: maskKey(apiKey)
      };
    }),
    panelists: cfg.panelists,
    moderator: cfg.moderator,
    defaults: cfg.defaults,
    lastExportFolder: cfg.lastExportFolder,
    port: cfg.port
  };
}

export function normalizeVaultRoot(input) {
  let p = String(input || '').trim();
  if (!p) throw new Error('Vault 路径不能为空。');
  if (p === '~' || p.startsWith('~/')) p = path.join(os.homedir(), p.slice(1));
  p = path.resolve(p);
  if (!fs.existsSync(p)) throw new Error(`目录不存在：${p}`);
  if (!fs.existsSync(path.join(p, '.obsidian'))) {
    throw new Error(`这个目录不是 Obsidian Vault（找不到 .obsidian）：${p}`);
  }
  return p;
}

export function updateConfig(cfg, patch) {
  if (Array.isArray(patch.providers)) {
    cfg.providers = patch.providers.map((incoming) => {
      const old = (cfg.providers || []).find((p) => p.id === incoming.id) || {};
      const merged = { ...old, ...incoming };
      if (incoming.clearKey) {
        merged.apiKey = '';
      } else if (!incoming.apiKey) {
        merged.apiKey = old.apiKey || '';
      }
      delete merged.clearKey;
      delete merged.hasKey;
      delete merged.apiKeyHint;
      return merged;
    });
  }
  if (Array.isArray(patch.panelists)) cfg.panelists = patch.panelists;
  if (patch.moderator && typeof patch.moderator === 'object') cfg.moderator = patch.moderator;
  if (patch.defaults && typeof patch.defaults === 'object') {
    cfg.defaults = { ...cfg.defaults, ...patch.defaults };
  }
  if (typeof patch.lastExportFolder === 'string') cfg.lastExportFolder = patch.lastExportFolder;
  if (typeof patch.vaultRoot === 'string' && patch.vaultRoot.trim()) {
    cfg.vaultRoot = normalizeVaultRoot(patch.vaultRoot);
  }
  saveConfig(cfg);
  return cfg;
}

export function getProvider(cfg, providerId) {
  return (cfg.providers || []).find((p) => p.id === providerId);
}

export function getVaultRoot(cfg) {
  const root = cfg.vaultRoot || DETECTED_VAULT;
  const resolved = path.resolve(root);
  if (!fs.existsSync(path.join(resolved, '.obsidian'))) {
    throw new Error(`Vault 根目录无效（缺少 .obsidian）：${resolved}`);
  }
  return resolved;
}

export { VERSION, DETECTED_VAULT };
