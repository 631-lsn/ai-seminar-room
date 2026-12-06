import { randomUUID } from 'node:crypto';
import { chat, providerLabel } from './providers.mjs';

const ROUND_LABELS = ['独立观点', '交叉回应', '深入研讨', '收敛分歧', '补充验证', '最终交锋'];

function clamp(n, lo, hi, fallback) {
  const v = Number(n);
  if (!Number.isFinite(v)) return fallback;
  return Math.min(hi, Math.max(lo, Math.round(v)));
}

function roleLine(speaker) {
  return speaker.role ? `你的角色设定：${speaker.role}` : '';
}

function baseSystem(speaker) {
  return `你是「AI 研讨室」的嘉宾，名字叫 ${speaker.name}。${roleLine(speaker)}
要求：用中文发言；先给结论，再给理由和风险；控制在 350 字以内；不要自称 AI 模型，不要输出工具调用、命令或“我将调用…”之类的元信息。`;
}

function moderatorSystem(speaker) {
  return `你是「AI 研讨室」的主持人，名字叫 ${speaker.name}。${roleLine(speaker)}
要求：保持中立，用中文输出 Markdown，必须包含以下小节：
## 共识
## 主要分歧
## 最终结论
## 可执行建议
## 不确定性
不要输出工具调用或元信息。`;
}

function roundLabel(round) {
  return ROUND_LABELS[Math.min(round - 1, ROUND_LABELS.length - 1)];
}

function formatTranscript(messages, limit = 24000) {
  const lines = [];
  let currentRound = null;
  for (const m of messages) {
    if (!m?.text) continue;
    if (m.round !== currentRound) {
      currentRound = m.round;
      lines.push(`\n【第 ${m.round} 轮 · ${roundLabel(m.round)}】`);
    }
    lines.push(`- ${m.speakerName}（${m.providerLabel} · ${m.model}）：`);
    lines.push(m.text);
  }
  let text = lines.join('\n').trim();
  if (text.length > limit) {
    text = `[较早的讨论内容已截断]\n${text.slice(-limit)}`;
  }
  return text;
}

export function buildSession(input, config) {
  const topic = String(input?.topic || '').trim();
  if (!topic) throw new Error('请先填写议题。');

  const sourcePanelists = Array.isArray(input?.panelists) && input.panelists.length
    ? input.panelists
    : config.panelists;
  const panelists = (sourcePanelists || [])
    .filter((p) => p && p.enabled !== false && p.name && p.providerId)
    .map((p) => ({ ...p, id: p.id || randomUUID() }));
  if (panelists.length === 0) throw new Error('至少需要一位启用的嘉宾。');

  const defaults = config.defaults || {};
  const rawTemp = Number(input?.temperature ?? defaults.temperature);
  const temperature = Math.min(2, Math.max(0, Number.isFinite(rawTemp) ? rawTemp : 0.7));
  return {
    id: randomUUID(),
    topic,
    context: String(input?.context || '').trim(),
    rounds: clamp(input?.rounds ?? defaults.rounds, 1, 6, 3),
    temperature,
    maxTokens: clamp(input?.maxTokens ?? defaults.maxTokens, 100, 4000, 900),
    contextLimit: clamp(input?.contextLimit ?? defaults.contextLimit, 2000, 120000, 24000),
    panelists,
    moderator: input?.moderator || config.moderator,
    createdAt: new Date().toISOString(),
    messages: [],
    conclusion: '',
    usage: { input: 0, output: 0 },
    status: 'running'
  };
}

function findProvider(config, providerId) {
  const provider = (config.providers || []).find((p) => p.id === providerId);
  if (!provider) throw new Error(`找不到模型服务：${providerId}`);
  return provider;
}

export async function runSession(session, { config, onEvent, signal }) {
  const startedAt = Date.now();
  const emit = (type, payload = {}) => {
    try {
      onEvent?.(type, payload);
    } catch {
      /* ignore subscriber errors */
    }
  };

  const callSpeaker = async (speaker, round, userPrompt, { moderator = false } = {}) => {
    if (signal?.aborted) throw new Error('已取消');
    const provider = findProvider(config, speaker.providerId);
    const model = speaker.model || provider.defaultModel || (provider.models || [])[0] || 'default';
    const label = providerLabel(provider);
    const started = Date.now();
    emit('speaker_started', {
      round,
      speakerId: speaker.id,
      name: speaker.name,
      color: speaker.color,
      providerLabel: label,
      model,
      moderator
    });

    try {
      const result = await chat({
        provider,
        model,
        messages: [
          { role: 'system', content: moderator ? moderatorSystem(speaker) : baseSystem(speaker) },
          { role: 'user', content: userPrompt }
        ],
        temperature: session.temperature,
        maxTokens: session.maxTokens,
        signal
      });
      if (signal?.aborted) throw new Error('已取消');
      const record = {
        round,
        speakerId: speaker.id,
        speakerName: speaker.name,
        color: speaker.color,
        providerLabel: label,
        model,
        moderator,
        text: result.text,
        usage: result.usage || { input: 0, output: 0 },
        elapsedMs: Date.now() - started,
        ts: new Date().toISOString()
      };
      session.usage.input += record.usage.input || 0;
      session.usage.output += record.usage.output || 0;
      emit('speaker_done', record);
      return record;
    } catch (err) {
      if (signal?.aborted) throw err;
      const error = {
        round,
        speakerId: speaker.id,
        speakerName: speaker.name,
        color: speaker.color,
        providerLabel: label,
        model,
        moderator,
        error: err?.message || String(err),
        elapsedMs: Date.now() - started,
        ts: new Date().toISOString()
      };
      emit('speaker_error', error);
      return null;
    }
  };

  try {
    emit('session_started', {
      sessionId: session.id,
      topic: session.topic,
      context: session.context,
      rounds: session.rounds,
      panelists: session.panelists,
      moderator: session.moderator,
      createdAt: session.createdAt
    });

    for (let round = 1; round <= session.rounds; round += 1) {
      if (signal?.aborted) throw new Error('已取消');
      emit('round_started', { round, label: roundLabel(round) });
      const previous = formatTranscript(session.messages, session.contextLimit);
      const prompt = round === 1
        ? `议题：${session.topic}\n\n上下文：${session.context || '（无）'}\n\n这是第 1 轮「独立观点」。请给出你的独立判断，不要假设别人已经说过什么。`
        : `议题：${session.topic}\n\n上下文：${session.context || '（无）'}\n\n已有讨论记录：\n${previous}\n\n这是第 ${round} 轮「${roundLabel(round)}」。请阅读其他嘉宾的发言，指出你同意与不同意的地方，修正或强化你的立场；不要重复已经说过的内容。`;

      const results = await Promise.all(
        session.panelists.map((speaker) => callSpeaker(speaker, round, prompt))
      );
      session.messages.push(...results.filter(Boolean));
      emit('round_done', {
        round,
        label: roundLabel(round),
        messages: session.messages.filter((m) => m.round === round)
      });
    }

    if (signal?.aborted) throw new Error('已取消');

    const mod = session.moderator;
    let conclusion = '';
    if (mod && mod.enabled !== false && mod.providerId) {
      emit('moderator_started', { name: mod.name, color: mod.color });
      const transcript = formatTranscript(session.messages, session.contextLimit);
      const prompt = `议题：${session.topic}\n\n上下文：${session.context || '（无）'}\n\n研讨记录：\n${transcript}\n\n请作为主持人，综合以上讨论，输出共识、主要分歧、最终结论、可执行建议和不确定性。`;
      const record = await callSpeaker(mod, session.rounds + 1, prompt, { moderator: true });
      if (record?.text) {
        conclusion = record.text;
        session.messages.push(record);
        emit('moderator_done', record);
      }
    }

    if (!conclusion) {
      conclusion = `## 最终结论\n本次研讨已完成 ${session.rounds} 轮，共 ${session.messages.length} 条有效发言。主持人总结未能生成，请直接阅读上方讨论记录。`;
      emit('moderator_done', {
        moderator: true,
        speakerName: mod?.name || '主持人',
        text: conclusion,
        fallback: true,
        ts: new Date().toISOString()
      });
    }

    session.conclusion = conclusion;
    session.status = 'done';
    session.durationMs = Date.now() - startedAt;
    emit('session_done', {
      sessionId: session.id,
      conclusion,
      messages: session.messages,
      usage: session.usage,
      durationMs: session.durationMs
    });
    return session;
  } catch (err) {
    if (signal?.aborted) {
      session.status = 'aborted';
      emit('session_aborted', { sessionId: session.id, messages: session.messages });
      return session;
    }
    session.status = 'error';
    emit('session_error', { sessionId: session.id, error: err?.message || String(err) });
    return session;
  } finally {
    session.finishedAt = new Date().toISOString();
  }
}
