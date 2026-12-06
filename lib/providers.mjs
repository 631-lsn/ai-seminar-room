import { runCli } from './cli.mjs';

const DEFAULT_TIMEOUT = 120000;

function joinUrl(base, suffix) {
  const b = String(base || '').replace(/\/+$/, '');
  if (b.endsWith(suffix)) return b;
  return `${b}${suffix}`;
}

function timeoutSignal(signal, timeoutMs = DEFAULT_TIMEOUT) {
  const t = AbortSignal.timeout(Math.max(5000, Number(timeoutMs) || DEFAULT_TIMEOUT));
  return signal ? AbortSignal.any([signal, t]) : t;
}

function textFromContent(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => (typeof part === 'string' ? part : part?.text || part?.content || ''))
      .join('');
  }
  return '';
}

async function fetchJson(url, options, timeoutMs) {
  const res = await fetch(url, { ...options, signal: timeoutSignal(options?.signal, timeoutMs) });
  const body = await res.text();
  let data;
  try {
    data = body ? JSON.parse(body) : {};
  } catch {
    data = null;
  }
  if (!res.ok) {
    const msg = data?.error?.message || data?.message || body.slice(0, 500) || `HTTP ${res.status}`;
    throw new Error(`接口返回 ${res.status}：${msg}`);
  }
  if (!data) throw new Error('接口返回的不是 JSON。');
  return data;
}

function messagesForOpenAI(messages) {
  return messages.map((m) => ({
    role: m.role === 'assistant' ? 'assistant' : m.role === 'system' ? 'system' : 'user',
    content: String(m.content || '')
  }));
}

async function chatOpenAI(provider, { model, messages, temperature, maxTokens, signal }) {
  if (!provider.apiKey) throw new Error(`「${provider.label || provider.id}」未配置 API Key。`);
  if (!provider.baseUrl) throw new Error(`「${provider.label || provider.id}」未配置 Base URL。`);
  const url = joinUrl(provider.baseUrl, '/chat/completions');
  const request = (temp) => fetchJson(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${provider.apiKey}`,
      ...(provider.baseUrl.includes('openrouter')
        ? { 'HTTP-Referer': 'http://127.0.0.1', 'X-Title': 'AI Seminar Room' }
        : {})
    },
    body: JSON.stringify({
      model,
      messages: messagesForOpenAI(messages),
      temperature: temp,
      max_tokens: maxTokens,
      stream: false
    }),
    signal
  });
  let data;
  try {
    data = await request(temperature);
  } catch (err) {
    // 部分模型（如 Kimi K 系列）只接受 temperature = 1，自动降级重试一次
    const msg = String(err?.message || '');
    if (/temperature/i.test(msg) && /(only\s*1|must\s+be\s+1)/i.test(msg)) {
      data = await request(1);
    } else {
      throw err;
    }
  }
  const choice = data?.choices?.[0] || {};
  const message = choice.message || {};
  const text = textFromContent(message.content);
  if (!text.trim()) {
    const label = provider.label || provider.id;
    const reasoning = typeof message.reasoning_content === 'string' ? message.reasoning_content.trim() : '';
    if (choice.finish_reason === 'length') {
      throw new Error(`「${label}」是推理模型：思考过程用尽了单条 token 上限（${maxTokens}），没留下正式回答。请调高「单条 token 上限」（如 1500+）或换用非推理模型。`);
    }
    if (reasoning) {
      throw new Error(`「${label}」只返回了思考过程、没有正式回答，请调高 token 上限或换模型。`);
    }
    throw new Error(`「${label}」返回空内容。`);
  }
  return {
    text: text.trim(),
    usage: {
      input: data?.usage?.prompt_tokens || 0,
      output: data?.usage?.completion_tokens || 0
    }
  };
}

async function chatAnthropic(provider, { model, messages, temperature, maxTokens, signal }) {
  if (!provider.apiKey) throw new Error(`「${provider.label || provider.id}」未配置 API Key。`);
  const base = provider.baseUrl || 'https://api.anthropic.com';
  const url = joinUrl(base, '/v1/messages');
  const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
  const rest = messages
    .filter((m) => m.role !== 'system')
    .map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content || '') }));

  const data = await fetchJson(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': provider.apiKey,
      'anthropic-version': '2023-06-01'
    },
    body: JSON.stringify({
      model,
      max_tokens: maxTokens,
      temperature,
      ...(system ? { system } : {}),
      messages: rest
    }),
    signal
  });
  const text = (data?.content || []).map((p) => p?.text || '').join('');
  if (!text.trim()) throw new Error(`「${provider.label || provider.id}」返回空内容。`);
  return {
    text: text.trim(),
    usage: {
      input: data?.usage?.input_tokens || 0,
      output: data?.usage?.output_tokens || 0
    }
  };
}

async function chatGemini(provider, { model, messages, temperature, maxTokens, signal }) {
  if (!provider.apiKey) throw new Error(`「${provider.label || provider.id}」未配置 API Key。`);
  const base = provider.baseUrl || 'https://generativelanguage.googleapis.com/v1beta';
  const url = `${base.replace(/\/+$/, '')}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(provider.apiKey)}`;
  const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
  const contents = messages
    .filter((m) => m.role !== 'system')
    .map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: String(m.content || '') }]
    }));

  const data = await fetchJson(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents,
      ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
      generationConfig: { temperature, maxOutputTokens: maxTokens }
    }),
    signal
  });
  const text = (data?.candidates?.[0]?.content?.parts || []).map((p) => p?.text || '').join('');
  if (!text.trim()) throw new Error(`「${provider.label || provider.id}」返回空内容。`);
  return {
    text: text.trim(),
    usage: {
      input: data?.usageMetadata?.promptTokenCount || 0,
      output: data?.usageMetadata?.candidatesTokenCount || 0
    }
  };
}

function flattenForCli(messages) {
  const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
  const dialog = messages
    .filter((m) => m.role !== 'system')
    .map((m) => `[${m.role === 'assistant' ? '已有发言' : '用户'}]\n${m.content}`)
    .join('\n\n');
  return `${system ? system + '\n\n' : ''}${dialog}\n\n请直接给出你的发言正文；不要输出工具调用、命令、文件路径或“我将调用…”之类的元信息。`;
}

async function chatCli(provider, { model, messages, signal }) {
  const prompt = flattenForCli(messages);
  const text = await runCli(provider, prompt, { signal, model });
  return { text, usage: { input: 0, output: 0 } };
}

function hashString(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h >>> 0);
}

function extractTopic(messages) {
  const user = messages.filter((m) => m.role === 'user').map((m) => m.content).join('\n');
  const m = user.match(/议题[：:]\s*([^\n]+)/);
  if (m) return m[1].trim().slice(0, 120);
  const first = user.split('\n').map((x) => x.trim()).filter(Boolean)[0] || '这个问题';
  return first.slice(0, 80);
}

function isModeratorPrompt(messages) {
  const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n');
  const user = messages.filter((m) => m.role === 'user').map((m) => m.content).join('\n');
  return /主持人/.test(system) || /请作为主持人/.test(user);
}

function demoResponse(messages, provider, model) {
  const topic = extractTopic(messages);
  const all = messages.map((m) => m.content).join('\n');
  const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join(' ');
  const roundMatch = all.match(/第\s*(\d+)\s*轮/);
  const round = roundMatch ? Number(roundMatch[1]) : 1;
  const seed = hashString(topic + system + round + model);
  const angles = [
    '把问题拆成“目标—约束—验证”三层，先确认目标是否值得做，再看约束是否允许，最后给出可验证的最小步骤。',
    '先找反例：如果方案在两个边界条件下失效，说明它还没有被真正想清楚；建议先把边界写出来。',
    '从工程落地看，优先做一个可运行的最小闭环，再逐步替换其中的假设，避免一次性投入过大。'
  ];
  const pick = angles[seed % angles.length];

  if (isModeratorPrompt(messages)) {
    return `## 共识\n- 大家一致认为「${topic}」需要先明确目标与边界，再谈具体方案。\n- 都强调小步验证，避免一次性投入。\n\n## 主要分歧\n- 分析师更看重结构化拆解，批评者更担心边界条件，工程师更关注落地成本。\n\n## 最终结论\n针对「${topic}」，建议采用“先定义成功标准 → 列出关键约束 → 做一个最小可行验证”的路径；在验证通过前，不扩大投入。\n\n## 可执行建议\n1. 用一句话写清目标与不做什么。\n2. 列出 3 个最重要的约束和 3 个可能失效的边界。\n3. 设计一个 1–2 天可完成的最小验证，并预先定义通过标准。\n\n## 不确定性\n- 以上结论基于当前信息；若数据/资源约束变化，需要重新评估。`;
  }

  if (round <= 1) {
    return `【独立观点】关于「${topic}」，我的初步判断是：${pick}\n\n**理由**\n1. 先明确成功标准，否则讨论容易发散。\n2. 先验证最危险的假设，成本最低。\n\n**风险**\n- 如果目标本身定义不清，后续所有优化都可能无效。`;
  }

  return `【第 ${round} 轮回应】我基本同意前面的方向，但想补充两点：\n\n1. 对「${topic}」而言，${pick}\n2. 建议把“通过标准”提前写死，否则讨论结束后仍无法判断是否成功。\n\n**我修正后的立场**：先做最小验证，再决定是否扩大投入。`;
}

async function chatDemo(provider, { model, messages, signal }) {
  const delay = 350 + (hashString(model + messages.length) % 500);
  await new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, delay);
    if (!signal) return;
    if (signal.aborted) {
      clearTimeout(timer);
      reject(new Error('已取消'));
      return;
    }
    signal.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(new Error('已取消'));
    }, { once: true });
  });
  return { text: demoResponse(messages, provider, model), usage: { input: 0, output: 0 } };
}

export async function chat({ provider, model, messages, temperature = 0.7, maxTokens = 900, signal }) {
  if (!provider) throw new Error('找不到模型服务配置。');
  switch (provider.type) {
    case 'openai':
      return chatOpenAI(provider, { model, messages, temperature, maxTokens, signal });
    case 'anthropic':
      return chatAnthropic(provider, { model, messages, temperature, maxTokens, signal });
    case 'gemini':
      return chatGemini(provider, { model, messages, temperature, maxTokens, signal });
    case 'cli':
      return chatCli(provider, { model, messages, signal });
    case 'demo':
      return chatDemo(provider, { model, messages, signal });
    default:
      throw new Error(`未知的模型服务类型：${provider.type}`);
  }
}

export async function listModels(provider) {
  if (provider.type !== 'openai') {
    throw new Error('「拉取模型」目前只支持 OpenAI 兼容服务。');
  }
  if (!provider.apiKey) throw new Error('请先填写 API Key 再拉取模型。');
  if (!provider.baseUrl) throw new Error('请先填写 Base URL。');
  const url = joinUrl(provider.baseUrl, '/models');
  const data = await fetchJson(url, {
    method: 'GET',
    headers: { Authorization: `Bearer ${provider.apiKey}` }
  }, 30000);
  const arr = Array.isArray(data?.data) ? data.data : Array.isArray(data?.models) ? data.models : [];
  const goodStatus = new Set(['online', 'active', 'available', 'enabled']);
  const usable = arr.filter((x) => {
    const status = String(x?.status || '').toLowerCase();
    return !status || goodStatus.has(status);
  });
  const ids = usable.map((x) => x?.id || x?.name || x?.model).filter(Boolean);
  if (!ids.length) throw new Error('接口没有返回模型列表。');
  return [...new Set(ids)].sort();
}

export async function testProvider(provider) {
  const messages = [
    { role: 'system', content: '你是一个连通性测试助手。' },
    { role: 'user', content: '请只回复两个字：正常' }
  ];
  const result = await chat({
    provider,
    model: provider.defaultModel || (provider.models || [])[0] || 'default',
    messages,
    temperature: 0,
    maxTokens: 600
  });
  return result;
}

export function providerLabel(provider) {
  if (!provider) return '未知服务';
  const type = provider.type === 'openai' ? 'OpenAI 兼容' : provider.type === 'cli' ? 'CLI 订阅' : provider.type === 'demo' ? 'Demo' : provider.type;
  return `${provider.label || provider.id} · ${type}`;
}
