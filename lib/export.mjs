import fs from 'node:fs';
import path from 'node:path';

const SKIP_DIRS = new Set([
  '.obsidian',
  '.trash',
  '.git',
  '.claude',
  '.playwright-mcp',
  'node_modules',
  '.DS_Store'
]);

const ROUND_LABELS = ['独立观点', '交叉回应', '深入研讨', '收敛分歧', '补充验证', '最终交锋'];
function roundLabel(round) {
  return ROUND_LABELS[Math.min(Math.max(0, Number(round) - 1), ROUND_LABELS.length - 1)];
}

export function listFolders(vaultRoot, rel = '', depth = 0, out = []) {
  if (depth > 5 || out.length > 600) return out;
  const dir = path.resolve(vaultRoot, rel);
  let entries = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name, 'zh'))) {
    if (!entry.isDirectory()) continue;
    if (entry.name.startsWith('.') || SKIP_DIRS.has(entry.name)) continue;
    const childRel = rel ? `${rel}/${entry.name}` : entry.name;
    out.push({ path: childRel, name: entry.name, depth });
    listFolders(vaultRoot, childRel, depth + 1, out);
  }
  return out;
}

function safeResolve(root, rel) {
  const target = path.resolve(root, rel || '');
  const normalizedRoot = path.resolve(root);
  if (target !== normalizedRoot && !target.startsWith(normalizedRoot + path.sep)) {
    throw new Error('导出路径越界，已拒绝。');
  }
  return target;
}

function slugify(text) {
  return String(text || '研讨')
    .replace(/[\\/:*?"<>|#^[\]{}]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40) || '研讨';
}

function stamp(date = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}`;
}

function yamlString(s) {
  return JSON.stringify(String(s ?? ''));
}

function buildMarkdown(session) {
  const date = new Date();
  const models = [...new Set(
    (session.messages || [])
      .filter((m) => m.providerLabel)
      .map((m) => `${m.providerLabel} / ${m.model}`)
  )];
  const lines = [];
  lines.push('---');
  lines.push(`title: ${yamlString('AI 研讨：' + session.topic)}`);
  lines.push(`date: ${date.toISOString()}`);
  lines.push('tags:');
  lines.push('  - AI研讨');
  lines.push(`rounds: ${session.rounds}`);
  lines.push('models:');
  for (const m of models) lines.push(`  - ${yamlString(m)}`);
  lines.push('---');
  lines.push('');
  lines.push(`# AI 研讨室：${session.topic}`);
  lines.push('');
  lines.push('## 议题');
  lines.push('');
  lines.push(session.topic);
  lines.push('');
  if (session.context) {
    lines.push('## 上下文');
    lines.push('');
    lines.push(session.context);
    lines.push('');
  }
  lines.push('## 最终结论');
  lines.push('');
  lines.push(session.conclusion || '（无）');
  lines.push('');
  lines.push('## 讨论记录');
  lines.push('');

  const discussion = (session.messages || []).filter((m) => !m.moderator && m.text);
  let currentRound = null;
  for (const m of discussion) {
    if (m.round !== currentRound) {
      currentRound = m.round;
      lines.push(`### 第 ${m.round} 轮 · ${roundLabel(m.round)}`);
      lines.push('');
    }
    lines.push(`#### ${m.speakerName}（${m.providerLabel} · ${m.model}）`);
    lines.push('');
    lines.push(m.text);
    lines.push('');
  }

  lines.push('## 元数据');
  lines.push('');
  lines.push(`- 生成时间：${date.toLocaleString('zh-CN')}`);
  lines.push(`- 研讨轮数：${session.rounds}`);
  lines.push(`- 参会模型：${models.length ? models.join('；') : '（Demo）'}`);
  if (session.usage) {
    lines.push(`- Token 用量：输入 ${session.usage.input || 0} / 输出 ${session.usage.output || 0}`);
  }
  lines.push('');
  return lines.join('\n');
}

export function exportSession({ vaultRoot, folder, session }) {
  if (!session?.conclusion) throw new Error('这场研讨还没有最终结论，暂时不能导出。');
  const targetDir = safeResolve(vaultRoot, folder || '');
  fs.mkdirSync(targetDir, { recursive: true });

  const base = `AI研讨-${stamp()}-${slugify(session.topic)}`;
  let filename = `${base}.md`;
  let absPath = path.join(targetDir, filename);
  let n = 2;
  while (fs.existsSync(absPath)) {
    filename = `${base}-${n}.md`;
    absPath = path.join(targetDir, filename);
    n += 1;
  }

  const md = buildMarkdown(session);
  fs.writeFileSync(absPath, md, 'utf8');

  const relPath = path.relative(vaultRoot, absPath).split(path.sep).join('/');
  const vaultName = path.basename(vaultRoot);
  const obsidianUri = `obsidian://open?vault=${encodeURIComponent(vaultName)}&file=${encodeURIComponent(relPath)}`;
  return { filename, absPath, relPath, obsidianUri, bytes: Buffer.byteLength(md, 'utf8') };
}
