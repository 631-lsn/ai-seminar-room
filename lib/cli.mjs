import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { WORKDIR } from './config.mjs';

const MAX_OUTPUT = 2 * 1024 * 1024;
const MAX_CONCURRENT_CLI = 2;

let active = 0;
const waiting = [];

function acquire() {
  if (active < MAX_CONCURRENT_CLI) {
    active += 1;
    return Promise.resolve();
  }
  return new Promise((resolve) => waiting.push(resolve));
}

function release() {
  active = Math.max(0, active - 1);
  const next = waiting.shift();
  if (next) {
    active += 1;
    next();
  }
}

export function stripAnsi(text) {
  return String(text || '')
    .replace(/\[[0-?]*[ -/]*[@-~]/g, '')
    .replace(/\][^]*(|\\)/g, '');
}

function resolveCwd(provider) {
  if (!provider.cwd || provider.cwd === 'workdir') return WORKDIR;
  return path.resolve(provider.cwd);
}

export async function runCli(provider, prompt, { signal, timeoutSec, model } = {}) {
  if (!Array.isArray(provider.command) || provider.command.length === 0) {
    throw new Error(`CLI provider「${provider.label || provider.id}」没有配置命令。`);
  }

  await acquire();
  try {
    if (signal?.aborted) throw new Error('已取消');

    const cwd = resolveCwd(provider);
    fs.mkdirSync(cwd, { recursive: true });

    let command = [...provider.command];
    const modelIndex = command.indexOf('{model}');
    if (modelIndex !== -1) {
      if (model && model !== 'default') {
        command[modelIndex] = String(model);
      } else {
        command.splice(modelIndex, 1);
        if (modelIndex > 0 && ['--model', '-m'].includes(command[modelIndex - 1])) {
          command.splice(modelIndex - 1, 1);
        }
      }
    }

    const lastFile = path.join(WORKDIR, `.last-message-${randomUUID()}.txt`);
    command = command.map((arg) => String(arg).replaceAll('{lastMessageFile}', lastFile));

    if (!provider.stdinPrompt) {
      command = command.map((arg) => String(arg).replaceAll('{prompt}', prompt));
    }

    const child = spawn(command[0], command.slice(1), {
      cwd,
      env: { ...process.env },
      stdio: ['pipe', 'pipe', 'pipe']
    });

    let stdout = '';
    let stderr = '';
    let killed = false;
    let settled = false;

    const timeout = Math.max(10, Number(timeoutSec || provider.timeoutSec || 240)) * 1000;

    const kill = (reason) => {
      if (killed) return;
      killed = true;
      try {
        child.kill('SIGTERM');
      } catch {
        /* ignore */
      }
      setTimeout(() => {
        try {
          child.kill('SIGKILL');
        } catch {
          /* ignore */
        }
      }, 3000).unref();
      stderr += `\n[已终止：${reason}]`;
    };

    const timer = setTimeout(() => kill('超时'), timeout);

    const onAbort = () => kill('用户取消');
    signal?.addEventListener('abort', onAbort, { once: true });

    child.stdout.on('data', (chunk) => {
      if (stdout.length < MAX_OUTPUT) stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk) => {
      if (stderr.length < MAX_OUTPUT) stderr += chunk.toString('utf8');
    });

    if (provider.stdinPrompt) {
      child.stdin.write(prompt);
    }
    child.stdin.end();

    const result = await new Promise((resolve, reject) => {
      child.on('error', (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        reject(new Error(`CLI 启动失败：${err.message}`));
      });
      child.on('close', (code, sig) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        resolve({ code, signal: sig });
      });
    });

    let text = '';
    if (fs.existsSync(lastFile)) {
      text = fs.readFileSync(lastFile, 'utf8');
      try {
        fs.unlinkSync(lastFile);
      } catch {
        /* ignore */
      }
    }
    if (!text.trim()) text = stdout;
    text = stripAnsi(text).trim();

    if (result.code !== 0 || signal?.aborted) {
      const detail = stripAnsi(stderr).trim() || text || `退出码 ${result.code}`;
      throw new Error(`CLI 调用失败：${detail.slice(0, 1200)}`);
    }
    if (!text) {
      throw new Error(`CLI 返回为空。${stderr ? 'stderr: ' + stripAnsi(stderr).slice(0, 600) : ''}`);
    }
    return text;
  } finally {
    release();
  }
}

export async function listCliPresets() {
  return [
    { id: 'claude', label: 'Claude Code（订阅）', command: ['claude', '-p', '--permission-mode', 'plan', '{prompt}'], stdinPrompt: false },
    { id: 'codex', label: 'Codex（订阅）', command: ['codex', 'exec', '--skip-git-repo-check', '--sandbox', 'read-only', '-o', '{lastMessageFile}', '-'], stdinPrompt: true },
    { id: 'gemini', label: 'Gemini CLI（需安装）', command: ['gemini', '-p', '{prompt}'], stdinPrompt: false },
    { id: 'custom', label: '自定义 CLI', command: ['your-command', '--flag', '{prompt}'], stdinPrompt: false }
  ];
}
