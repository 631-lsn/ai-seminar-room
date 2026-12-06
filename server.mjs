import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import {
  loadConfig,
  saveConfig,
  updateConfig,
  maskConfig,
  getProvider,
  getVaultRoot,
  normalizeVaultRoot,
  ensureRuntimeDirs,
  SESSIONS_DIR,
  VERSION
} from './lib/config.mjs';
import { buildSession, runSession } from './lib/engine.mjs';
import { exportSession, listFolders } from './lib/export.mjs';
import { testProvider, listModels } from './lib/providers.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');

let cfg = loadConfig();
const sessions = new Map();

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon'
};

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  });
  res.end(body);
}

function sendError(res, status, message) {
  sendJson(res, status, { ok: false, error: message });
}

function readBody(req, limit = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error('请求体过大。'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('请求体不是合法 JSON。'));
      }
    });
    req.on('error', reject);
  });
}

function pushEvent(record, type, payload = {}) {
  const event = {
    seq: record.events.length + 1,
    type,
    ts: new Date().toISOString(),
    payload
  };
  record.events.push(event);
  const data = `data: ${JSON.stringify(event)}\n\n`;
  for (const res of record.subscribers) {
    try {
      res.write(data);
    } catch {
      record.subscribers.delete(res);
    }
  }
}

function persistSession(record) {
  try {
    fs.mkdirSync(SESSIONS_DIR, { recursive: true });
    fs.writeFileSync(
      path.join(SESSIONS_DIR, `${record.session.id}.json`),
      JSON.stringify(record.session, null, 2),
      { mode: 0o600 }
    );
  } catch (err) {
    console.error('保存会话失败：', err.message);
  }
}

async function startDiscussion(body) {
  const session = buildSession(body, cfg);
  const record = {
    session,
    events: [],
    subscribers: new Set(),
    controller: new AbortController(),
    done: false
  };
  sessions.set(session.id, record);

  runSession(session, {
    config: cfg,
    signal: record.controller.signal,
    onEvent: (type, payload) => pushEvent(record, type, payload)
  })
    .then(() => {
      record.done = true;
      persistSession(record);
      pushEvent(record, 'stream_closed', { sessionId: session.id });
      for (const res of record.subscribers) {
        try {
          res.end();
        } catch {
          /* ignore */
        }
      }
      record.subscribers.clear();
    })
    .catch((err) => {
      record.done = true;
      pushEvent(record, 'session_error', { error: err?.message || String(err) });
      for (const res of record.subscribers) {
        try {
          res.end();
        } catch {
          /* ignore */
        }
      }
      record.subscribers.clear();
    });

  return session.id;
}

function serveStatic(req, res) {
  const url = new URL(req.url, 'http://127.0.0.1');
  let pathname = decodeURIComponent(url.pathname);
  if (pathname === '/') pathname = '/index.html';
  const filePath = path.resolve(PUBLIC_DIR, `.${pathname}`);
  if (!filePath.startsWith(PUBLIC_DIR + path.sep) && filePath !== PUBLIC_DIR) {
    sendError(res, 403, '禁止访问。');
    return;
  }
  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      sendError(res, 404, '文件不存在。');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff'
    });
    fs.createReadStream(filePath).pipe(res);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  const pathname = url.pathname;

  try {
    if (req.method === 'GET' && pathname === '/api/health') {
      return sendJson(res, 200, { ok: true, version: VERSION });
    }

    if (req.method === 'GET' && pathname === '/api/config') {
      return sendJson(res, 200, { ok: true, ...maskConfig(cfg) });
    }

    if (req.method === 'POST' && pathname === '/api/config') {
      const body = await readBody(req);
      try {
        if (typeof body.vaultRoot === 'string' && body.vaultRoot.trim()) {
          body.vaultRoot = normalizeVaultRoot(body.vaultRoot);
        }
        cfg = updateConfig(cfg, body);
      } catch (err) {
        return sendError(res, 400, err?.message || String(err));
      }
      return sendJson(res, 200, { ok: true, ...maskConfig(cfg) });
    }

    if (req.method === 'GET' && pathname === '/api/folders') {
      const root = getVaultRoot(cfg);
      return sendJson(res, 200, { ok: true, vaultName: path.basename(root), folders: listFolders(root) });
    }

    if (req.method === 'POST' && pathname === '/api/provider/test') {
      const body = await readBody(req);
      const saved = getProvider(cfg, body.providerId);
      const provider = saved || body.provider;
      if (!provider) return sendError(res, 404, '找不到模型服务。');
      const testTarget = {
        ...provider,
        ...(body.apiKey ? { apiKey: body.apiKey } : {}),
        ...(body.baseUrl ? { baseUrl: body.baseUrl } : {}),
        ...(body.defaultModel ? { defaultModel: body.defaultModel } : {})
      };
      try {
        const result = await testProvider(testTarget);
        return sendJson(res, 200, { ok: true, text: result.text, usage: result.usage });
      } catch (err) {
        return sendError(res, 400, err?.message || String(err));
      }
    }

    if (req.method === 'POST' && pathname === '/api/provider/models') {
      const body = await readBody(req);
      const saved = getProvider(cfg, body.providerId);
      const provider = saved || body.provider;
      if (!provider) return sendError(res, 404, '找不到模型服务。');
      const target = {
        ...provider,
        ...(body.apiKey ? { apiKey: body.apiKey } : {}),
        ...(body.baseUrl ? { baseUrl: body.baseUrl } : {})
      };
      try {
        const models = await listModels(target);
        return sendJson(res, 200, { ok: true, models });
      } catch (err) {
        return sendError(res, 400, err?.message || String(err));
      }
    }

    if (req.method === 'POST' && pathname === '/api/discuss') {
      const body = await readBody(req);
      const sessionId = await startDiscussion(body);
      return sendJson(res, 200, { ok: true, sessionId });
    }

    const eventsMatch = pathname.match(/^\/api\/sessions\/([^/]+)\/events$/);
    if (req.method === 'GET' && eventsMatch) {
      const record = sessions.get(eventsMatch[1]);
      if (!record) return sendError(res, 404, '会话不存在。');
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no'
      });
      res.write('retry: 2000\n\n');
      for (const event of record.events) {
        res.write(`data: ${JSON.stringify(event)}\n\n`);
      }
      record.subscribers.add(res);
      const heartbeat = setInterval(() => {
        try {
          res.write(`: ping ${Date.now()}\n\n`);
        } catch {
          /* ignore */
        }
      }, 15000);
      req.on('close', () => {
        clearInterval(heartbeat);
        record.subscribers.delete(res);
      });
      return;
    }

    const stopMatch = pathname.match(/^\/api\/sessions\/([^/]+)\/stop$/);
    if (req.method === 'POST' && stopMatch) {
      const record = sessions.get(stopMatch[1]);
      if (!record) return sendError(res, 404, '会话不存在。');
      record.controller.abort();
      return sendJson(res, 200, { ok: true });
    }

    const exportMatch = pathname.match(/^\/api\/sessions\/([^/]+)\/export$/);
    if (req.method === 'POST' && exportMatch) {
      const record = sessions.get(exportMatch[1]);
      if (!record) return sendError(res, 404, '会话不存在。');
      const body = await readBody(req);
      try {
        const root = getVaultRoot(cfg);
        const result = exportSession({ vaultRoot: root, folder: body.folder || '', session: record.session });
        cfg.lastExportFolder = body.folder || '';
        saveConfig(cfg);
        return sendJson(res, 200, { ok: true, ...result });
      } catch (err) {
        return sendError(res, 400, err?.message || String(err));
      }
    }

    const sessionMatch = pathname.match(/^\/api\/sessions\/([^/]+)$/);
    if (req.method === 'GET' && sessionMatch) {
      const record = sessions.get(sessionMatch[1]);
      if (!record) return sendError(res, 404, '会话不存在。');
      return sendJson(res, 200, { ok: true, session: record.session, done: record.done });
    }

    if (pathname.startsWith('/api/')) return sendError(res, 404, '接口不存在。');

    if (req.method === 'GET' || req.method === 'HEAD') {
      return serveStatic(req, res);
    }

    return sendError(res, 405, '不支持的方法。');
  } catch (err) {
    console.error('请求处理失败：', err);
    return sendError(res, 500, err?.message || String(err));
  }
});

const HOST = process.env.HOST || '127.0.0.1';
const IS_LAN = !['127.0.0.1', 'localhost', '::1'].includes(HOST);

function lanUrls(port) {
  const urls = [];
  try {
    for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
      for (const a of addrs || []) {
        if (a.family === 'IPv4' && !a.internal) urls.push(`http://${a.address}:${port}（${name}）`);
      }
    }
  } catch {
    /* ignore */
  }
  return urls;
}

function listen(port, attempt = 0) {
  server.listen(port, HOST, () => {
    const url = `http://127.0.0.1:${port}`;
    console.log(`\n  AI 研讨室已启动：${url}（本机）`);
    if (IS_LAN) {
      const urls = lanUrls(port);
      if (urls.length) {
        console.log('  手机 / 局域网访问（同一 Wi-Fi）：');
        for (const u of urls) console.log(`    ${u}`);
      } else {
        console.log('  （未检测到局域网 IPv4 地址）');
      }
      console.log('  ⚠️ 局域网模式：同一网络下的其他设备也能访问本应用（可发起研讨、写入 Vault），请只在可信网络使用。');
    }
    console.log(`  配置文件：${path.join(process.env.HOME || '', '.ai-seminar/config.json')}\n`);
    if (!process.env.NO_OPEN && attempt === 0) {
      try {
        spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
      } catch {
        /* ignore */
      }
    }
  });
  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE' && attempt < 10) {
      const next = port + 1;
      console.warn(`端口 ${port} 被占用，尝试 ${next}…`);
      server.removeAllListeners('error');
      listen(next, attempt + 1);
    } else {
      console.error('启动失败：', err);
      process.exit(1);
    }
  });
}

ensureRuntimeDirs();
const initialPort = Number(process.env.PORT || cfg.port || 8787);
listen(initialPort);

process.on('SIGINT', () => {
  for (const record of sessions.values()) {
    try {
      record.controller.abort();
    } catch {
      /* ignore */
    }
  }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500).unref();
});
