const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const PALETTE = ['#5eead4', '#a78bfa', '#fbbf24', '#f472b6', '#60a5fa', '#34d399', '#fb923c', '#c084fc'];

const state = {
  config: null,
  providers: [],
  panelists: [],
  moderator: null,
  folders: [],
  lastFolder: '',
  running: false,
  sessionId: null,
  es: null,
  lastSeq: 0,
  currentRound: 0,
  messages: [],
  conclusion: '',
  exportInfo: null
};

function escapeHtml(s) {
  return String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function initials(name) {
  const s = String(name || '?').trim();
  return s ? [...s][0] : '?';
}

function toast(message, isError = false) {
  const el = $('#toast');
  el.textContent = message;
  el.classList.toggle('err', !!isError);
  el.classList.add('show');
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => el.classList.remove('show'), 3200);
}

async function api(path, options = {}) {
  const res = await fetch(path, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) }
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || `请求失败（${res.status}）`);
  }
  return data;
}

/* ---------------- Markdown ---------------- */

function inlineMd(text) {
  return text
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer">$1</a>');
}

function renderMarkdown(text) {
  const lines = escapeHtml(text).split(/\r?\n/);
  const html = [];
  let inCode = false;
  let code = [];
  let list = null;

  const closeList = () => {
    if (list) {
      html.push(`</${list}>`);
      list = null;
    }
  };

  for (const raw of lines) {
    const line = raw.replace(/\s+$/, '');
    if (line.startsWith('```')) {
      if (inCode) {
        html.push(`<pre><code>${code.join('\n')}</code></pre>`);
        code = [];
        inCode = false;
      } else {
        closeList();
        inCode = true;
      }
      continue;
    }
    if (inCode) {
      code.push(line);
      continue;
    }
    if (!line.trim()) {
      closeList();
      continue;
    }
    const h = line.match(/^(#{1,3})\s+(.*)$/);
    if (h) {
      closeList();
      const level = h[1].length;
      html.push(`<h${level}>${inlineMd(h[2])}</h${level}>`);
      continue;
    }
    const ul = line.match(/^\s*[-*]\s+(.*)$/);
    if (ul) {
      if (list !== 'ul') {
        closeList();
        html.push('<ul>');
        list = 'ul';
      }
      html.push(`<li>${inlineMd(ul[1])}</li>`);
      continue;
    }
    const ol = line.match(/^\s*\d+\.\s+(.*)$/);
    if (ol) {
      if (list !== 'ol') {
        closeList();
        html.push('<ol>');
        list = 'ol';
      }
      html.push(`<li>${inlineMd(ol[1])}</li>`);
      continue;
    }
    if (line.startsWith('&gt; ')) {
      closeList();
      html.push(`<blockquote>${inlineMd(line.slice(5))}</blockquote>`);
      continue;
    }
    closeList();
    html.push(`<p>${inlineMd(line)}</p>`);
  }
  if (inCode) html.push(`<pre><code>${code.join('\n')}</code></pre>`);
  closeList();
  return html.join('\n');
}

function typeset(el) {
  if (window.MathJax?.typesetPromise && el) {
    window.MathJax.typesetPromise([el]).catch(() => {});
  }
}

/* ---------------- Config / setup ---------------- */

async function loadConfig() {
  const data = await api('/api/config');
  state.config = data;
  state.providers = data.providers || [];
  state.panelists = (data.panelists || []).map((p) => ({ ...p }));
  state.moderator = { ...(data.moderator || {}) };
  state.lastFolder = data.lastExportFolder || '';
  $('#rounds').value = data.defaults?.rounds ?? 3;
  $('#temperature').value = data.defaults?.temperature ?? 0.7;
  $('#maxTokens').value = data.defaults?.maxTokens ?? 900;
  updateRangeLabels();
  renderGuests();
  renderModerator();
}

function updateRangeLabels() {
  $('#roundsVal').textContent = $('#rounds').value;
  $('#tempVal').textContent = Number($('#temperature').value).toFixed(1);
}

function providerOptions(selectedId) {
  const list = state.providers.filter((p) => p.enabled !== false || p.id === selectedId);
  const opts = list.map((p) => `<option value="${escapeHtml(p.id)}" ${p.id === selectedId ? 'selected' : ''}>${escapeHtml(p.label || p.id)}</option>`);
  if (selectedId && !list.some((p) => p.id === selectedId)) {
    opts.push(`<option value="${escapeHtml(selectedId)}" selected>${escapeHtml(selectedId)}（未配置）</option>`);
  }
  return opts.join('');
}

function defaultModelFor(providerId) {
  const p = state.providers.find((x) => x.id === providerId);
  return p?.defaultModel || p?.models?.[0] || 'default';
}

let autoSaveTimer = null;
function scheduleAutoSave() {
  if (!state.config) return;
  clearTimeout(autoSaveTimer);
  autoSaveTimer = setTimeout(async () => {
    try {
      const data = await api('/api/config', {
        method: 'POST',
        body: JSON.stringify({
          panelists: state.panelists,
          moderator: state.moderator,
          defaults: {
            rounds: Number($('#rounds').value) || 3,
            temperature: Number($('#temperature').value) || 0,
            maxTokens: Math.min(4000, Math.max(100, Number($('#maxTokens').value) || 900))
          }
        })
      });
      state.config = { ...state.config, ...data };
    } catch (err) {
      toast(`配置自动保存失败：${err.message}`, true);
    }
  }, 500);
}

function modelOptions(providerId, selected) {
  const p = state.providers.find((x) => x.id === providerId);
  const list = [...new Set([...(p?.models || []), p?.defaultModel].filter(Boolean))];
  if (!list.length) list.push('default');
  const opts = list.map(
    (m) => `<option value="${escapeHtml(m)}" ${m === selected ? 'selected' : ''}>${escapeHtml(m)}</option>`
  );
  if (selected && !list.includes(selected)) {
    opts.push(`<option value="${escapeHtml(selected)}" selected>${escapeHtml(selected)}（不在设置列表）</option>`);
  }
  return opts.join('');
}

function renderGuests() {
  const list = $('#guestList');
  list.innerHTML = '';
  const tpl = $('#guestCardTemplate');
  if (!state.panelists.length) {
    list.innerHTML = '<p class="tiny-note">还没有嘉宾，点右上角「＋ 添加」。</p>';
    return;
  }
  state.panelists.forEach((p, index) => {
    const node = tpl.content.firstElementChild.cloneNode(true);
    node.dataset.id = p.id;
    node.style.setProperty('--c', p.color || PALETTE[index % PALETTE.length]);
    $('.avatar', node).textContent = initials(p.name);
    $('.g-name', node).value = p.name || '';
    $('.g-provider', node).innerHTML = providerOptions(p.providerId);
    const modelSel = $('.g-model', node);
    const currentModel = p.model || defaultModelFor(p.providerId);
    modelSel.innerHTML = modelOptions(p.providerId, currentModel);
    modelSel.value = currentModel;
    if (!p.model) p.model = currentModel;
    $('.g-role', node).value = p.role || '';
    $('.g-enabled', node).checked = p.enabled !== false;
    $('.g-color', node).value = p.color || PALETTE[index % PALETTE.length];

    $('.g-name', node).addEventListener('input', (e) => {
      p.name = e.target.value;
      $('.avatar', node).textContent = initials(p.name);
      scheduleAutoSave();
    });
    $('.g-provider', node).addEventListener('change', (e) => {
      p.providerId = e.target.value;
      p.model = defaultModelFor(p.providerId);
      modelSel.innerHTML = modelOptions(p.providerId, p.model);
      modelSel.value = p.model;
      scheduleAutoSave();
    });
    modelSel.addEventListener('change', (e) => {
      p.model = e.target.value;
      scheduleAutoSave();
    });
    $('.g-role', node).addEventListener('input', (e) => {
      p.role = e.target.value;
      scheduleAutoSave();
    });
    $('.g-enabled', node).addEventListener('change', (e) => {
      p.enabled = e.target.checked;
      scheduleAutoSave();
    });
    $('.g-color', node).addEventListener('input', (e) => {
      p.color = e.target.value;
      node.style.setProperty('--c', p.color);
      scheduleAutoSave();
    });
    $('.g-remove', node).addEventListener('click', () => {
      state.panelists = state.panelists.filter((x) => x.id !== p.id);
      renderGuests();
      scheduleAutoSave();
    });
    list.appendChild(node);
  });
}

function renderModerator() {
  const p = state.moderator || {};
  $('#modProvider').innerHTML = providerOptions(p.providerId);
  const currentModel = p.model || defaultModelFor(p.providerId);
  $('#modModel').innerHTML = modelOptions(p.providerId, currentModel);
  $('#modModel').value = currentModel;
  if (!p.model) state.moderator.model = currentModel;
  $('#modRole').value = p.role || '';
  $('#moderatorSummary').textContent = `主持人：${p.name || '主持人'}`;
}

function bindModerator() {
  $('#modProvider').addEventListener('change', (e) => {
    state.moderator.providerId = e.target.value;
    state.moderator.model = defaultModelFor(e.target.value);
    $('#modModel').innerHTML = modelOptions(e.target.value, state.moderator.model);
    $('#modModel').value = state.moderator.model;
    scheduleAutoSave();
  });
  $('#modModel').addEventListener('change', (e) => {
    state.moderator.model = e.target.value;
    scheduleAutoSave();
  });
  $('#modRole').addEventListener('input', (e) => {
    state.moderator.role = e.target.value;
    scheduleAutoSave();
  });
}

function addGuest() {
  const provider = state.providers.find((p) => p.enabled !== false) || state.providers[0];
  const n = state.panelists.length + 1;
  state.panelists.push({
    id: `guest-${Date.now()}-${n}`,
    name: `嘉宾 ${n}`,
    providerId: provider?.id || 'demo',
    model: defaultModelFor(provider?.id),
    role: '',
    color: PALETTE[state.panelists.length % PALETTE.length],
    enabled: true
  });
  renderGuests();
  scheduleAutoSave();
}

/* ---------------- Folders / export ---------------- */

async function loadFolders() {
  const data = await api('/api/folders');
  state.folders = data.folders || [];
  renderFolders();
}

function renderFolders() {
  const sel = $('#folderSelect');
  const current = state.lastFolder;
  const opts = ['<option value="">（Vault 根目录）</option>'];
  for (const f of state.folders) {
    const indent = '　'.repeat(Math.min(f.depth, 3));
    opts.push(`<option value="${escapeHtml(f.path)}">${indent}${escapeHtml(f.name)}</option>`);
  }
  sel.innerHTML = opts.join('');
  const preferred = [current, 'AI研讨室/研讨结果', 'AI研讨室'].find((x) => x && state.folders.some((f) => f.path === x));
  sel.value = preferred || current || '';
  state.lastFolder = sel.value;
}

/* ---------------- Provider settings ---------------- */

function updateModelSummary(node) {
  const all = node._allModels || [];
  const selected = node._selectedModels || new Set();
  const search = ($('.p-model-search', node)?.value || '').trim().toLowerCase();
  const filtered = all.filter((m) => !search || m.toLowerCase().includes(search));
  $('.p-models-summary', node).textContent = `已选 ${selected.size} 个 · 共 ${all.length} 个${search ? `（匹配 ${filtered.length} 个）` : ''}`;
}

function renderModelRows(node) {
  const all = node._allModels || [];
  const selected = node._selectedModels || new Set();
  const search = ($('.p-model-search', node)?.value || '').trim().toLowerCase();
  const filtered = all.filter((m) => !search || m.toLowerCase().includes(search));
  const list = $('.p-models-list', node);
  list.innerHTML = filtered.length
    ? filtered
        .map((m) => `<label class="model-row ${selected.has(m) ? 'selected' : ''}"><input type="checkbox" value="${escapeHtml(m)}" ${selected.has(m) ? 'checked' : ''} /><span>${escapeHtml(m)}</span></label>`)
        .join('')
    : '<div class="model-empty">没有匹配的模型</div>';
  updateModelSummary(node);
}

function setModelOptions(node, models, selectedModels, defaultModel) {
  const list = [...new Set((models || []).filter(Boolean))];
  if (defaultModel && !list.includes(defaultModel)) list.unshift(defaultModel);
  node._allModels = list;
  const selected = new Set((selectedModels || []).filter((m) => list.includes(m)));
  if (!selected.size && defaultModel && list.includes(defaultModel)) selected.add(defaultModel);
  node._selectedModels = selected;
  renderModelRows(node);
  syncDefaultSelect(node, defaultModel);
}

function syncDefaultSelect(node, preferred) {
  const models = [...(node._selectedModels || [])];
  const def = $('.p-default-select', node);
  const current = preferred ?? def.value;
  if (!models.length) {
    def.innerHTML = '';
    return;
  }
  def.innerHTML = models
    .map((m) => `<option value="${escapeHtml(m)}" ${m === current ? 'selected' : ''}>${escapeHtml(m)}</option>`)
    .join('');
  if (!models.includes(current)) def.value = models[0];
}

function addModelToCard(node) {
  const input = $('.p-model-input', node);
  const value = input.value.trim();
  if (!value) return;
  if (!node._allModels.includes(value)) node._allModels.push(value);
  node._selectedModels.add(value);
  renderModelRows(node);
  syncDefaultSelect(node, value);
  input.value = '';
  toast(`已添加模型：${value}`);
}

function renderProviders() {
  const list = $('#providerList');
  list.innerHTML = '';
  const tpl = $('#providerCardTemplate');
  for (const p of state.providers) {
    const node = tpl.content.firstElementChild.cloneNode(true);
    node.dataset.id = p.id;
    node.dataset.type = p.type;
    node.dataset.preset = p.preset || '';
    const typeName = p.type === 'openai' ? 'OpenAI 兼容' : p.type === 'cli' ? 'CLI 订阅' : p.type === 'demo' ? 'Demo' : p.type;
    $('.type-badge', node).textContent = typeName;
    $('.p-label', node).value = p.label || p.id;
    $('.p-enabled', node).checked = p.enabled !== false;
    $('.p-base', node).value = p.baseUrl || '';
    $('.p-key', node).placeholder = p.hasKey ? `已配置 ${p.apiKeyHint || ''}` : '未配置';
    const modelList = p.models || [];
    setModelOptions(node, modelList, modelList, p.defaultModel || modelList[0] || '');
    $('.p-model-search', node).addEventListener('input', () => renderModelRows(node));
    $('.p-model-clear', node).addEventListener('click', () => {
      node._selectedModels.clear();
      renderModelRows(node);
      syncDefaultSelect(node);
    });
    $('.p-models-list', node).addEventListener('change', (e) => {
      if (!e.target.matches('input[type="checkbox"]')) return;
      const value = e.target.value;
      if (e.target.checked) node._selectedModels.add(value);
      else node._selectedModels.delete(value);
      e.target.closest('.model-row')?.classList.toggle('selected', e.target.checked);
      updateModelSummary(node);
      syncDefaultSelect(node);
    });
    $('.p-model-add', node).addEventListener('click', () => addModelToCard(node));
    $('.p-model-input', node).addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        addModelToCard(node);
      }
    });
    $('.p-command', node).value = Array.isArray(p.command) ? JSON.stringify(p.command) : '';
    $('.p-timeout', node).value = p.timeoutSec || 240;
    $('.p-stdin-input', node).checked = !!p.stdinPrompt;
    $('.p-cwd', node).value = p.cwd || 'workdir';
    if (p.type === 'demo') {
      $('.p-base-wrap', node).style.display = 'none';
      $('.p-key-wrap', node).style.display = 'none';
    }
    if (p.type !== 'cli') {
      $('.provider-advanced', node).style.display = 'none';
    }
    if (p.type !== 'openai') {
      $('.p-models-btn', node).style.display = 'none';
    }
    $('.p-models-btn', node).addEventListener('click', () => fetchModelsCard(node));
    $('.p-clear', node).addEventListener('click', () => {
      node.dataset.clearKey = '1';
      $('.p-key', node).value = '';
      $('.p-key', node).placeholder = '保存后清除 Key';
    });
    $('.p-test', node).addEventListener('click', () => testProviderCard(node));
    $('.p-remove', node).addEventListener('click', () => removeProvider(p.id));
    list.appendChild(node);
  }
}

function removeProvider(providerId) {
  if (state.providers.length <= 1) {
    toast('至少保留一个模型服务', true);
    return;
  }
  const affected = [...state.panelists, state.moderator].filter(
    (p) => p && p.providerId === providerId && p.enabled !== false
  );
  if (affected.length && !confirm(`有 ${affected.length} 个角色正在使用这个服务。删除后会自动改派到其他可用服务，确定删除吗？`)) {
    return;
  }
  state.providers = state.providers.filter((p) => p.id !== providerId);
  const fallback = state.providers.find((p) => p.type === 'demo') || state.providers.find((p) => p.enabled !== false) || state.providers[0];
  if (fallback) {
    for (const p of [...state.panelists, state.moderator]) {
      if (p && p.providerId === providerId) {
        p.providerId = fallback.id;
        p.model = fallback.defaultModel || fallback.models?.[0] || 'default';
      }
    }
  }
  renderProviders();
  renderGuests();
  renderModerator();
  toast('已移除；点「保存设置」后生效');
}

function collectProvider(node) {
  const id = node.dataset.id;
  const type = node.dataset.type;
  const preset = node.dataset.preset || '';
  const selectedModels = [...(node._selectedModels || [])];
  let command = [];
  if (type === 'cli') {
    try {
      const parsed = JSON.parse($('.p-command', node).value || '[]');
      if (Array.isArray(parsed)) command = parsed.map(String);
    } catch {
      throw new Error(`「${$('.p-label', node).value}」的命令不是合法 JSON 数组。`);
    }
  }
  const defaultModel = $('.p-default-select', node).value.trim();
  const models = selectedModels.length ? selectedModels : defaultModel ? [defaultModel] : [];
  if (defaultModel && !models.includes(defaultModel)) models.push(defaultModel);
  const out = {
    id,
    type,
    preset,
    label: $('.p-label', node).value.trim() || id,
    baseUrl: $('.p-base', node).value.trim(),
    models,
    defaultModel: defaultModel || models[0] || 'default',
    enabled: $('.p-enabled', node).checked
  };
  if (type === 'cli') {
    out.command = command;
    out.stdinPrompt = $('.p-stdin-input', node).checked;
    out.cwd = $('.p-cwd', node).value.trim() || 'workdir';
    out.timeoutSec = Number($('.p-timeout', node).value) || 240;
  }
  const key = $('.p-key', node).value.trim();
  if (key) out.apiKey = key;
  if (node.dataset.clearKey === '1') out.clearKey = true;
  return out;
}

async function fetchModelsCard(node) {
  const resultEl = $('.test-result', node);
  const btn = $('.p-models-btn', node);
  resultEl.textContent = '拉取中…';
  resultEl.className = 'test-result';
  btn.disabled = true;
  try {
    const provider = collectProvider(node);
    const data = await api('/api/provider/models', {
      method: 'POST',
      body: JSON.stringify({
        providerId: provider.id,
        provider,
        apiKey: provider.apiKey || undefined,
        baseUrl: provider.baseUrl || undefined
      })
    });
    const models = data.models || [];
    const currentDefault = $('.p-default-select', node).value.trim();
    const preferred = models.includes(currentDefault) ? currentDefault : models[0] || '';
    const kept = [...(node._selectedModels || [])].filter((m) => models.includes(m));
    if (!kept.length && preferred) kept.push(preferred);
    setModelOptions(node, models, kept, preferred);
    resultEl.textContent = `✓ 获取 ${models.length} 个模型；保留 ${kept.length} 个已选；搜索/勾选后保存`;
    resultEl.className = 'test-result ok';
  } catch (err) {
    resultEl.textContent = `✗ ${err.message}`;
    resultEl.className = 'test-result err';
  } finally {
    btn.disabled = false;
  }
}

async function testProviderCard(node) {
  const resultEl = $('.test-result', node);
  resultEl.textContent = '测试中…';
  resultEl.className = 'test-result';
  const btn = $('.p-test', node);
  btn.disabled = true;
  try {
    const provider = collectProvider(node);
    const data = await api('/api/provider/test', {
      method: 'POST',
      body: JSON.stringify({
        providerId: provider.id,
        provider,
        apiKey: provider.apiKey || undefined,
        baseUrl: provider.baseUrl || undefined,
        defaultModel: provider.defaultModel || undefined
      })
    });
    resultEl.textContent = `✓ ${String(data.text || '').slice(0, 60)}`;
    resultEl.className = 'test-result ok';
  } catch (err) {
    resultEl.textContent = `✗ ${err.message}`;
    resultEl.className = 'test-result err';
  } finally {
    btn.disabled = false;
  }
}

async function saveSettings() {
  try {
    const providers = $$('.provider-card', $('#providerList')).map(collectProvider);
    const prevVault = state.config?.vaultRoot || '';
    const data = await api('/api/config', {
      method: 'POST',
      body: JSON.stringify({
        providers,
        panelists: state.panelists,
        moderator: state.moderator,
        defaults: {
          rounds: Number($('#rounds').value),
          temperature: Number($('#temperature').value),
          maxTokens: Number($('#maxTokens').value)
        },
        lastExportFolder: $('#folderSelect').value || '',
        vaultRoot: $('#vaultRootInput').value.trim()
      })
    });
    const vaultChanged = (data.vaultRoot || '') !== prevVault;
    state.config = data;
    state.providers = data.providers || [];
    state.panelists = (data.panelists || state.panelists).map((p) => ({ ...p }));
    state.moderator = { ...(data.moderator || state.moderator) };
    renderProviders();
    renderGuests();
    renderModerator();
    if (vaultChanged) {
      state.lastFolder = '';
      await loadFolders().catch(() => {});
    }
    toast('设置已保存');
    closeSettings();
  } catch (err) {
    toast(err.message, true);
  }
}

function addProvider(presetKey) {
  const presets = {
    openai: { type: 'openai', label: '自定义 OpenAI', baseUrl: 'https://api.openai.com/v1', models: ['model-name'] },
    dashscope: { type: 'openai', label: '阿里百炼', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', models: ['qwen-plus', 'qwen-max'] },
    moonshot: { type: 'openai', label: 'Kimi（Moonshot）', baseUrl: 'https://api.moonshot.cn/v1', models: ['kimi-k2.6', 'kimi-k3', 'kimi-k2.7-code'] },
    hunyuan: { type: 'openai', label: '腾讯混元', baseUrl: 'https://api.hunyuan.cloud.tencent.com/v1', models: ['hunyuan-turbos-latest'] },
    tokenhub: { type: 'openai', label: '腾讯 TokenHub（国际站）', baseUrl: 'https://tokenhub-intl.tencentmaas.com/v1', models: ['hy4-flash', 'hy4', 'deepseek-v4-pro', 'glm-5.4', 'kimi-k3.1-pro'] },
    zhipu: { type: 'openai', label: '智谱 GLM', baseUrl: 'https://open.bigmodel.cn/api/paas/v4', models: ['glm-4-plus'] },
    anthropic: { type: 'anthropic', label: '自定义 Anthropic', baseUrl: 'https://api.anthropic.com', models: ['claude-sonnet-4-5'] },
    gemini: { type: 'gemini', label: '自定义 Gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta', models: ['gemini-2.5-flash'] },
    cli: { type: 'cli', label: '自定义 CLI', baseUrl: '', models: ['default'] },
    demo: { type: 'demo', label: '自定义 Demo', baseUrl: '', models: ['demo-fast'] }
  };
  const preset = presets[presetKey] || presets.openai;
  const type = preset.type;
  const models = [...preset.models];
  state.providers.push({
    id: `custom-${presetKey}-${Date.now()}`,
    type,
    label: preset.label,
    baseUrl: preset.baseUrl,
    models,
    defaultModel: models[0],
    enabled: true,
    apiKey: '',
    ...(type === 'cli' ? { command: ['your-command', '{prompt}'], stdinPrompt: false, cwd: 'workdir', timeoutSec: 240 } : {})
  });
  renderProviders();
}

/* ---------------- Discussion ---------------- */

function resetStage() {
  state.messages = [];
  state.conclusion = '';
  state.currentRound = 0;
  state.exportInfo = null;
  $('#timeline').innerHTML = '<div class="empty-timeline"><div class="empty-icon">⌁</div><p>讨论记录会出现在这里</p><span>每个嘉宾的发言、轮次和最终结论都会完整保留。</span></div>';
  $('#conclusion').classList.add('hidden');
  $('#conclusionBody').innerHTML = '';
  $('#exportResult').classList.add('hidden');
  $('#roundPill').classList.add('hidden');
  $('#stageSub').textContent = '正在召集嘉宾…';
}

function renderTable(panelists) {
  const table = $('#table');
  table.innerHTML = '';
  if (!panelists?.length) {
    table.innerHTML = '<div class="empty-seat"><div class="empty-icon">◎</div><p>还没有嘉宾入席</p><span>在左侧添加嘉宾，或先用默认的 Demo 阵容试跑一场。</span></div>';
    return;
  }
  for (const p of panelists) {
    const seat = document.createElement('div');
    seat.className = 'seat';
    seat.dataset.id = p.id;
    seat.style.setProperty('--c', p.color || '#5eead4');
    seat.innerHTML = `
      <div class="seat-head">
        <span class="seat-avatar">${escapeHtml(initials(p.name))}</span>
        <div>
          <div class="seat-name">${escapeHtml(p.name || '嘉宾')}</div>
          <div class="seat-meta">${escapeHtml(providerLabel(p.providerId))}</div>
        </div>
        <span class="seat-status"><i class="status-dot"></i><span>等待中</span></span>
      </div>`;
    table.appendChild(seat);
  }
}

function providerLabel(providerId) {
  const p = state.providers.find((x) => x.id === providerId);
  if (!p) return providerId || '未配置';
  return `${p.label || p.id} · ${p.type === 'cli' ? 'CLI' : p.type === 'demo' ? 'Demo' : p.type}`;
}

function setSeatStatus(speakerId, status) {
  const seat = $(`.seat[data-id="${CSS.escape(String(speakerId))}"]`);
  if (!seat) return;
  seat.classList.remove('thinking', 'done', 'error');
  if (status) seat.classList.add(status);
  const label = status === 'thinking' ? '思考中' : status === 'done' ? '已发言' : status === 'error' ? '出错' : '等待中';
  $('.seat-status span:last-child', seat).textContent = label;
}

function addRoundDivider(round, label) {
  const div = document.createElement('div');
  div.className = 'round-divider';
  div.innerHTML = `<span>第 ${round} 轮 · ${escapeHtml(label || '')}</span>`;
  $('#timeline').appendChild(div);
}

function thinkingCard(key, name, color, text = '正在组织观点') {
  const el = document.createElement('div');
  el.className = 'msg thinking';
  el.dataset.thinking = key;
  el.style.setProperty('--c', color || '#5eead4');
  el.innerHTML = `
    <div class="msg-head">
      <span class="msg-avatar">${escapeHtml(initials(name))}</span>
      <span class="msg-name">${escapeHtml(name)}</span>
      <span class="msg-meta">${escapeHtml(text)}</span>
    </div>
    <div class="msg-body"><span class="typing-dots"><i></i><i></i><i></i></span></div>`;
  $('#timeline').appendChild(el);
  scrollTimeline();
  return el;
}

function removeThinking(key) {
  const el = $(`[data-thinking="${CSS.escape(key)}"]`);
  if (el) el.remove();
}

function addMessage(record) {
  const el = document.createElement('div');
  el.className = `msg${record.error ? ' error' : ''}`;
  el.style.setProperty('--c', record.color || '#5eead4');
  const meta = record.error
    ? '调用失败'
    : `${escapeHtml(record.providerLabel || '')}${record.model ? ' · ' + escapeHtml(record.model) : ''}${record.elapsedMs ? ' · ' + (record.elapsedMs / 1000).toFixed(1) + 's' : ''}`;
  el.innerHTML = `
    <div class="msg-head">
      <span class="msg-avatar">${escapeHtml(initials(record.speakerName))}</span>
      <span class="msg-name">${escapeHtml(record.speakerName || '嘉宾')}</span>
      <span class="msg-meta">${meta}</span>
      ${record.round ? `<span class="round-chip">第 ${record.round} 轮</span>` : ''}
    </div>
    <div class="msg-body md">${record.error ? escapeHtml(record.error) : renderMarkdown(record.text || '')}</div>`;
  $('#timeline').appendChild(el);
  typeset(el);
  scrollTimeline();
}

function showConclusion(text) {
  state.conclusion = text || '';
  const body = $('#conclusionBody');
  body.innerHTML = renderMarkdown(state.conclusion);
  typeset(body);
  $('#conclusion').classList.remove('hidden');
  scrollTimeline();
}

function scrollTimeline(force = false) {
  const el = $('#timeline');
  const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 140;
  if (force || nearBottom) {
    requestAnimationFrame(() => { el.scrollTop = el.scrollHeight; });
  }
}

function handleEvent(ev) {
  const p = ev.payload || {};
  switch (ev.type) {
    case 'session_started':
      renderTable(p.panelists || state.panelists);
      $('#stageSub').textContent = `研讨中 · ${p.rounds || '?'} 轮 · ${(p.panelists || []).length} 位嘉宾`;
      break;
    case 'round_started':
      state.currentRound = p.round;
      $('#roundPill').textContent = `第 ${p.round} 轮 · ${p.label || ''}`;
      $('#roundPill').classList.remove('hidden');
      addRoundDivider(p.round, p.label);
      for (const guest of (state.panelists || [])) setSeatStatus(guest.id, null);
      break;
    case 'speaker_started':
      setSeatStatus(p.speakerId, 'thinking');
      thinkingCard(`t-${p.round}-${p.speakerId}`, p.name, p.color, p.moderator ? '主持人正在总结' : '正在组织观点');
      break;
    case 'speaker_done':
      removeThinking(`t-${p.round}-${p.speakerId}`);
      addMessage(p);
      setSeatStatus(p.speakerId, 'done');
      state.messages.push(p);
      break;
    case 'speaker_error':
      removeThinking(`t-${p.round}-${p.speakerId}`);
      addMessage(p);
      setSeatStatus(p.speakerId, 'error');
      break;
    case 'moderator_started':
      thinkingCard('t-moderator', p.name || '主持人', p.color || '#f472b6', '正在归纳共识与结论');
      break;
    case 'moderator_done':
      removeThinking('t-moderator');
      showConclusion(p.text || p.conclusion || '');
      break;
    case 'session_done':
      state.running = false;
      state.conclusion = p.conclusion || state.conclusion;
      if (p.conclusion) showConclusion(p.conclusion);
      if (p.messages) state.messages = p.messages;
      setRunning(false);
      $('#stageSub').textContent = `研讨完成 · ${state.messages.filter((m) => !m.moderator).length} 条发言 · ${p.durationMs ? (p.durationMs / 1000).toFixed(1) + 's' : ''}`;
      toast('研讨完成，可以导出到 Obsidian 了');
      break;
    case 'session_aborted':
      state.running = false;
      setRunning(false);
      $('#stageSub').textContent = '已停止研讨';
      toast('已停止');
      break;
    case 'session_error':
      state.running = false;
      setRunning(false);
      toast(p.error || '研讨出错', true);
      break;
    case 'stream_closed':
      closeEvents();
      if (state.running) {
        state.running = false;
        setRunning(false);
      }
      break;
    default:
      break;
  }
}

function setRunning(running) {
  state.running = running;
  $('#startBtn').classList.toggle('hidden', running);
  $('#stopBtn').classList.toggle('hidden', !running);
  $('#stopBtn').disabled = false;
  $('#startBtn').disabled = running;
  $('#settingsBtn').disabled = running;
  $('#addGuestBtn').disabled = running;
}

function closeEvents() {
  if (state.es) {
    state.es.close();
    state.es = null;
  }
}

async function startDiscussion() {
  if (state.running) return;
  const topic = $('#topic').value.trim();
  if (!topic) {
    toast('先写一个议题吧', true);
    $('#topic').focus();
    return;
  }
  const active = state.panelists.filter((p) => p.enabled !== false && p.name && p.providerId);
  if (!active.length) {
    toast('至少需要一位启用的嘉宾', true);
    return;
  }
  try {
    await api('/api/config', {
      method: 'POST',
      body: JSON.stringify({
        panelists: state.panelists,
        moderator: state.moderator,
        defaults: {
          rounds: Number($('#rounds').value),
          temperature: Number($('#temperature').value),
          maxTokens: Number($('#maxTokens').value)
        },
        lastExportFolder: $('#folderSelect').value || ''
      })
    });
    state.lastFolder = $('#folderSelect').value || '';
    resetStage();
    state.running = true;
    setRunning(true);
    renderTable(active);
    const data = await api('/api/discuss', {
      method: 'POST',
      body: JSON.stringify({
        topic,
        context: $('#context').value.trim(),
        rounds: Number($('#rounds').value),
        temperature: Number($('#temperature').value),
        maxTokens: Number($('#maxTokens').value),
        panelists: active,
        moderator: state.moderator
      })
    });
    state.sessionId = data.sessionId;
    closeEvents();
    state.lastSeq = 0;
    const es = new EventSource(`/api/sessions/${encodeURIComponent(data.sessionId)}/events`);
    state.es = es;
    es.onmessage = (e) => {
      try {
        const ev = JSON.parse(e.data);
        if (ev.seq && ev.seq <= state.lastSeq) return; // 重连回放去重
        state.lastSeq = ev.seq || state.lastSeq;
        handleEvent(ev);
      } catch (err) {
        console.error('事件解析失败', err);
      }
    };
    es.onerror = () => {
      if (state.running) $('#stageSub').textContent = '连接中断，正在尝试恢复…';
    };
  } catch (err) {
    state.running = false;
    setRunning(false);
    toast(err.message, true);
  }
}

async function stopDiscussion() {
  if (!state.sessionId || !state.running) return;
  try {
    await api(`/api/sessions/${encodeURIComponent(state.sessionId)}/stop`, { method: 'POST', body: '{}' });
    $('#stopBtn').disabled = true;
    $('#stageSub').textContent = '正在停止…';
  } catch (err) {
    $('#stopBtn').disabled = false;
    toast(err.message, true);
  }
}

async function exportToVault() {
  if (!state.sessionId) {
    toast('先完成一场研讨再导出', true);
    return;
  }
  if (!state.conclusion) {
    toast('还没有最终结论，暂时不能导出', true);
    return;
  }
  const btn = $('#exportBtn');
  btn.disabled = true;
  try {
    const folder = $('#folderSelect').value || '';
    const data = await api(`/api/sessions/${encodeURIComponent(state.sessionId)}/export`, {
      method: 'POST',
      body: JSON.stringify({ folder })
    });
    state.exportInfo = data;
    state.lastFolder = folder;
    const box = $('#exportResult');
    box.innerHTML = `已写入 <code>${escapeHtml(data.relPath)}</code> · <a href="${escapeHtml(data.obsidianUri)}">在 Obsidian 中打开 ↗</a>`;
    box.classList.remove('hidden');
    toast('已导出到 Vault');
  } catch (err) {
    toast(err.message, true);
  } finally {
    btn.disabled = false;
  }
}

function newDiscussion() {
  if (state.running && !confirm('当前研讨还在进行，确定要新建吗？')) return;
  closeEvents();
  state.sessionId = null;
  state.running = false;
  state.conclusion = '';
  state.messages = [];
  setRunning(false);
  $('#topic').value = '';
  $('#context').value = '';
  localStorage.removeItem('ai-seminar-topic');
  localStorage.removeItem('ai-seminar-context');
  $('#timeline').innerHTML = '<div class="empty-timeline"><div class="empty-icon">⌁</div><p>讨论记录会出现在这里</p><span>每个嘉宾的发言、轮次和最终结论都会完整保留。</span></div>';
  $('#conclusion').classList.add('hidden');
  $('#conclusionBody').innerHTML = '';
  $('#exportResult').classList.add('hidden');
  $('#roundPill').classList.add('hidden');
  $('#table').innerHTML = '';
  renderTable(state.panelists.filter((p) => p.enabled !== false));
  $('#stageSub').textContent = '配置嘉宾后，开始一场多模型研讨';
  $('#stopBtn').disabled = false;
  $('#topic').focus();
}

/* ---------------- Settings modal ---------------- */

function openSettings() {
  renderProviders();
  $('#vaultRootInput').value = state.config?.vaultRoot || '';
  $('#settingsModal').classList.remove('hidden');
}

function closeSettings() {
  $('#settingsModal').classList.add('hidden');
}

/* ---------------- Init ---------------- */

function bindUI() {
  $('#settingsBtn').addEventListener('click', openSettings);
  $('#closeSettingsBtn').addEventListener('click', closeSettings);
  $('[data-close="settings"]').addEventListener('click', closeSettings);
  $('#saveSettingsBtn').addEventListener('click', saveSettings);
  $('#newBtn').addEventListener('click', newDiscussion);
  $('#addGuestBtn').addEventListener('click', addGuest);
  $('#startBtn').addEventListener('click', startDiscussion);
  $('#stopBtn').addEventListener('click', stopDiscussion);
  $('#exportBtn').addEventListener('click', exportToVault);
  $('#copyConclusionBtn').addEventListener('click', async () => {
    if (!state.conclusion) return;
    try {
      await navigator.clipboard.writeText(state.conclusion);
      toast('结论已复制');
    } catch {
      toast('复制失败，请手动选择文本', true);
    }
  });
  $('#refreshFoldersBtn').addEventListener('click', () => loadFolders().then(() => toast('文件夹已刷新')).catch((e) => toast(e.message, true)));
  $('#folderSelect').addEventListener('change', (e) => { state.lastFolder = e.target.value; });
  $('#rounds').addEventListener('input', () => {
    updateRangeLabels();
    scheduleAutoSave();
  });
  $('#temperature').addEventListener('input', () => {
    updateRangeLabels();
    scheduleAutoSave();
  });
  $('#maxTokens').addEventListener('input', scheduleAutoSave);
  $$('.info-btn[data-help]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      const help = document.getElementById(btn.dataset.help);
      if (!help) return;
      const willOpen = help.classList.contains('hidden');
      $$('.param-help').forEach((el) => el.classList.add('hidden'));
      help.classList.toggle('hidden', !willOpen);
    });
  });
  $('#topic').addEventListener('input', (e) => localStorage.setItem('ai-seminar-topic', e.target.value));
  $('#context').addEventListener('input', (e) => localStorage.setItem('ai-seminar-context', e.target.value));
  $$('.toolbar-actions [data-add-provider]').forEach((btn) => {
    btn.addEventListener('click', () => addProvider(btn.dataset.addProvider));
  });
  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      startDiscussion();
    }
  });
  bindModerator();
}

async function init() {
  bindUI();
  try {
    await loadConfig();
    await loadFolders();
    const savedTopic = localStorage.getItem('ai-seminar-topic');
    const savedContext = localStorage.getItem('ai-seminar-context');
    if (savedTopic) $('#topic').value = savedTopic;
    if (savedContext) $('#context').value = savedContext;
    renderTable(state.panelists.filter((p) => p.enabled !== false));
    const health = await api('/api/health').catch(() => null);
    if (!health) throw new Error('后端未响应');
  } catch (err) {
    toast(`初始化失败：${err.message}`, true);
    $('#serverStatus').innerHTML = '<i style="background:#fb7185"></i> 连接失败';
  }
}

init();
