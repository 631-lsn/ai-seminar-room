# AI 研讨室 · AI Seminar Room

> 让多个模型围坐一桌，围绕你的问题分轮讨论，最后把结论整理成 Markdown 写进 Obsidian。

![AI 研讨室](docs/discussion.png)

一个**本地运行、零依赖**的多模型研讨应用：Node.js 单进程 + 原生前端。不用安装 npm 包，不用把 API Key 写进 Vault；订阅制的 Claude Code / Codex 也能通过本机 CLI 直接入席。

---

## ✨ 功能

- **多模型圆桌**：自定义嘉宾数量、名字、角色、颜色；默认 3 位嘉宾 + 主持人、3 轮研讨。
- **自动保存**：嘉宾与主持人（名字 / 服务 / 模型 / 角色 / 颜色 / 启用状态 / 增删）以及**研讨参数（轮数 / 温度 / 单条上限）改完即自动保存**，不用点任何按钮，下次打开照旧（存于 `~/.ai-seminar/config.json`）。
- **真正分轮讨论**：第 1 轮独立观点（互不影响）→ 后续轮次交叉回应 → 主持人归纳共识、分歧、结论与建议。
- **两类模型入口**：
  - **API Key**：OpenAI 兼容（DeepSeek / OpenAI / OpenRouter…）、Anthropic、Gemini；
  - **订阅 CLI**：本机已登录的 `claude`、`codex`；未来 Gemini CLI 通过通用 CLI 适配器接入。
- **Obsidian 联动**：每次导出可选 Vault 内任意文件夹；生成带 frontmatter 的 Markdown；一键用 `obsidian://` 打开；**Vault 路径可在设置里修改**（默认自动检测）。
- **好看的可视化**：深色「圆桌」界面、嘉宾状态灯、轮次时间线、发言卡片、结论高亮卡片；支持窄屏。
- **安全**：只监听 `127.0.0.1`；API Key 存在 `~/.ai-seminar/config.json`（0600），不进 Vault、不进日志、界面只显示掩码。
- **零依赖**：只用 Node 内置模块，不需要 `npm install`。
- **手机可用**：`start-lan.command` 开启局域网模式，同一 Wi-Fi 下手机浏览器直接使用（API 调用仍在电脑端，配置与桌面一致）。

## 🚀 快速开始

要求：macOS / Windows / Linux，Node.js **20+**（开发用 Node 26）。

```bash
cd AI研讨室
node server.mjs
```

或 macOS 直接双击 **`start.command`**（首次可能需要右键 → 打开）。

浏览器会自动打开 `http://127.0.0.1:8787`。首次打开可以用默认的 **Demo 阵容**直接跑一场，不需要任何 Key。

### 第一次建议

1. 在左侧写一个议题，点「开始研讨」——先用 Demo 看完整流程；
2. 点右上角「设置」→ 给 DeepSeek / Claude Code 等配置真实模型；
3. 在左侧嘉宾卡片里把服务从「Demo」换成真实模型；
4. 跑完后在右下结论卡片点「导出到 Obsidian」，选择目标文件夹。

### 📱 手机端使用（同一 Wi-Fi）

应用本体跑在电脑上，手机用**浏览器**访问同一个服务即可——**API Key、模型、CLI 与电脑端完全一致**，因为所有模型调用都由电脑端完成，手机只是操作界面：

1. 电脑和手机连**同一个 Wi-Fi**；
2. 双击 **`start-lan.command`**（或终端 `HOST=0.0.0.0 node server.mjs`）；
3. 启动后终端会打印手机可用地址（形如 `http://192.168.x.x:8787（en0）`），在手机浏览器打开即可；
4. 电脑保持开机（可配合自动模式防休眠）；导出仍写入电脑上的 Vault，经 iCloud 同步到手机 Obsidian。

> ⚠️ **安全提醒**：局域网模式下，同一网络里的其他设备也能打开界面、发起研讨（消耗你的 API 额度）并写入 Vault。请只在**可信网络**（家里/私人 Wi-Fi）使用，**不要在公共 Wi-Fi 开启**。默认 `node server.mjs` 仍只监听 `127.0.0.1`，最安全。

> 说明：CLI 订阅（Claude Code / Codex）只在电脑上可用，手机驱动它没问题；若要**脱离电脑**在手机上独立运行，目前不支持（本应用是本地 Node 服务），需要部署到云服务器（Key 会放到服务器，注意安全）或等 Obsidian 插件版。

## 🧠 接入模型

### OpenAI 兼容 API

在「设置 → 模型服务」里选择对应服务，填 Base URL、API Key、模型名：

| 服务 | Base URL 示例 | 模型示例 |
|------|---------------|----------|
| DeepSeek | `https://api.deepseek.com/v1` | `deepseek-chat`、`deepseek-reasoner` |
| OpenAI | `https://api.openai.com/v1` | `gpt-4o-mini`、`gpt-4o` |
| OpenRouter | `https://openrouter.ai/api/v1` | `openai/gpt-4o-mini` 等 |
| 任意兼容服务 | 你的 `/v1` 地址 | 你的模型名 |

保存后可以把任意嘉宾的服务切换成它。

### 国内模型（同样走 OpenAI 兼容）

设置 → 模型服务 → 点「＋ 百炼 / ＋ Kimi / ＋ 混元 / ＋ TokenHub / ＋ 智谱」可一键添加，Base URL 和默认模型已填好；具体模型名以各家控制台当前文档为准。

| 服务 | Base URL | 模型示例 |
|------|----------|----------|
| 阿里云百炼（DashScope） | `https://dashscope.aliyuncs.com/compatible-mode/v1` | `qwen-plus`、`qwen-max` |
| Kimi（Moonshot） | `https://api.moonshot.cn/v1`（国际版 `.ai`） | `kimi-k2.6`、`kimi-k3`、`kimi-k2.7-code`（以 `/v1/models` 为准） |
| 腾讯混元 | `https://api.hunyuan.cloud.tencent.com/v1` | `hunyuan-turbos-latest` |
| 腾讯 TokenHub（国际站） | `https://tokenhub-intl.tencentmaas.com/v1` | `hy4-flash`、`hy4`、`deepseek-v4-pro`、`glm-5.4`、`kimi-k3.1-pro`（点「拉取模型」看全量） |
| 智谱 GLM | `https://open.bigmodel.cn/api/paas/v4` | `glm-4-plus` |

> 📌 **TokenHub 说明**：腾讯云的模型聚合网关，一个 Key 可调混元 Hy4、DeepSeek、GLM、Kimi、MiniMax 等几十个模型。分为**广州站**（`https://tokenhub.tencentmaas.com/v1`）和**国际站**（`https://tokenhub-intl.tencentmaas.com/v1`），**两站的 API Key 不互通**，报 `401 invalid_api_key` 时先核对 Key 与站点是否匹配；Key 只能配 TokenHub 地址，不能配普通混元地址 `api.hunyuan.cloud.tencent.com`。
>
> 其中 `hy4`、`hy4-flash`、`glm-5.4`、`kimi-k3.1-pro` 等是**推理模型**（先思考再回答），思考过程也占 token：单条上限太小会「只思考不回答」（界面提示「思考过程用尽了单条 token 上限」），建议把**单条 token 上限**调到 1500+；「测试」按钮已按 600 tokens 兼容推理模型。

> 这些服务都提供 OpenAI 兼容接口，所以不需要改代码；填 API Key、选模型即可。如果某家接口路径或模型名变了，直接在设置里改 Base URL/模型名。

**模型名怎么改？** 在「设置 → 模型服务 → 模型列表」里用**搜索框过滤**、勾选（可点「清空已选」）；默认模型用旁边的**下拉框**选择。点 **「拉取模型」** 会调用该服务的 `GET /v1/models`（带你的 Key）拉回实时列表——**不会自动全选**，只保留你已勾选的（没有就选第一个）。百炼这种上百个模型的列表也能用搜索快速定位；列表里没有的模型可以用「手动添加模型」补一个 ID。

> Kimi 的 model ID 换代很快（旧的 `moonshot-v1-8k/32k` 可能已下线；Kimi App 的「v3.1」也不等于 API model ID）。以「拉取模型」或 [platform.moonshot.cn](https://platform.moonshot.cn) 控制台显示为准。Kimi 国内版 `.cn` 与国际版 `.ai` 的 Key 是区域锁定的，Base URL 要和 Key 匹配。
>
> **Kimi K 系列（k3 / k3.1 等）只接受 `temperature = 1`**：传其他值会返回 400 `invalid temperature: only 1 is allowed for this model`。应用已自动处理——遇到该错误会用 temperature=1 重试一次，测试与研讨都不用你手动改温度。

![模型服务设置](docs/settings.png)

### Claude Code / Codex（CLI 订阅，无需 API Key）

应用通过本机 CLI 调用，使用你已经登录的订阅：

- **Claude Code**：确保终端里 `claude` 可用并已登录；预设命令为
  `claude -p --permission-mode plan "{prompt}"`。
- **Codex**：确保 `codex` 可用并已登录；预设命令为
  `codex exec --skip-git-repo-check --sandbox read-only -o {lastMessageFile} -`（prompt 走 stdin）。
  如果报 `refresh token` 失效，先在终端执行 `codex login` 重新登录。
- **Gemini CLI（预留）**：当前预设为 `gemini -p "{prompt}"`；安装并登录 Gemini CLI 后在设置里启用即可。

CLI 在 `~/.ai-seminar/workdir` 这个中性目录运行，不会加载 Vault 的 `CLAUDE.md`/hooks；命令参数可在设置里编辑。**自定义 CLI 命令具有本机执行能力，只添加你信任的命令。**

> 📌 **「Claude Code CLI」到底用哪个模型？** 它调用的是你本机的 `claude` 命令，**跟随即时配置**：本机实测 `~/.claude/settings.json` 把 `ANTHROPIC_BASE_URL` 指向 `https://api.deepseek.com/anthropic`、模型为 `deepseek-flash`，所以这里入席的「Claude Code CLI」实际由 **DeepSeek** 发言，而不是 Anthropic API。如果 cc-switch 切换了 Claude Code 的配置，它会跟着变。想要真正的 Anthropic Claude，请用 Anthropic API Key。

#### CLI 模型怎么选？

应用会把嘉宾的「模型」字段作为 `--model` 传给 CLI；留空或填 `default` 时**不传** `--model`，沿用 CLI 自己的默认配置。

- **Claude Code**：`--model` 支持 `opus` / `sonnet` / `haiku` 或完整模型名。注意本机的别名映射（来自 `~/.claude/settings.json`）：

| 在应用里填 | 本机 Claude Code 实际使用 |
|------------|---------------------------|
| `default` | `ANTHROPIC_MODEL` → `deepseek-flash` |
| `opus` | `deepseek-v4-pro[1M]` |
| `sonnet` | `deepseek-flash[1m]` |
| `haiku` | `deepseek-flash` |

> 所以在**当前这台机器**上，选 Opus/Sonnet 只是切换 DeepSeek 的两个变体，并不是 Anthropic 的 Opus/Sonnet。要使用真正的 Anthropic 模型，需要把 Claude Code 的供应商切回 Anthropic（cc-switch），或者直接用 Anthropic API Key；`--model` 里写完整模型名时，必须与当前 Base URL 支持的模型匹配。

- **Codex**：模型跟随 `~/.codex/config.toml`；应用传 `--model` 可覆盖。填 `default` 表示继承。可用模型名以你的 Codex 订阅/配置为准（如 `gpt-5-codex`）。
- **Gemini CLI**：使用 `-m {model}`；安装后按 Gemini CLI 支持的模型名填写。

模型的候选列表可以在「设置 → 模型服务 → 模型列表」里维护（可多选）；默认模型用下拉框选。嘉宾卡片与主持人的**模型字段是下拉框**，直接列出该服务在设置里配置的全部模型，切换服务时自动切换到新服务的默认模型；若旧配置的模型已不在列表里，会以「（不在设置列表）」标注保留。

> 自定义 CLI 想使用模型选择，请在命令参数里加 `--model {model}`（或该 CLI 对应的 flag）；没有 `{model}` 占位符时，模型字段不会生效。填 `default` 或留空时会自动省略该参数。

实测：本机 `claude-cli` 用 `default` 与 `sonnet` 都返回正常（二者都映射到 DeepSeek 变体）。

### 删除服务

每个模型服务卡片有「删除服务」；如果有嘉宾/主持人正在使用它，会先确认，并自动把受影响角色改派到其他可用服务。删除后点「保存设置」生效。

### API Key 存储

- 位置：`~/.ai-seminar/config.json`，文件权限 `600`；
- Vault 内**不保存任何 Key**；
- 设置界面只显示「已配置 ••••后四位」，保存时留空表示保持原 Key 不变。

## 🗣️ 研讨协议

1. **第 1 轮 · 独立观点**：所有嘉宾并行回答，彼此看不到，避免从众。
2. **第 2..R 轮 · 交叉回应**：每轮把上一轮记录给所有嘉宾，要求指出同意/分歧、修正立场、不要重复。
3. **主持人总结**：读取完整记录，输出 `共识 / 主要分歧 / 最终结论 / 可执行建议 / 不确定性`，显示为高亮结论卡片。

- 轮数 1–5、温度、单条 token 上限可在左侧调，**改动自动保存**；
- 每项参数旁有 **「?」按钮**：点开展开人话说明与推荐值（轮数怎么选 / 温度档位 / token 上限与推理模型），再点收起，展开一项会自动收起其他项；
- 单个嘉宾调用失败会显示错误卡片，不影响其他人；
- 「停止」会中断正在进行的 API 请求并 kill CLI 子进程；
- 上下文超长时自动截断较早记录；
- 推理模型（Hy4 / GLM-5.4 / Kimi K3.1 Pro 等）思考过程也占 token：单条上限太小会「只思考不回答」，界面会明确提示调高上限。

## 📁 导出到 Obsidian

- 左侧「导出到 Vault」选择任意文件夹（含根目录），记住上次选择；
- 导出文件名：`AI研讨-YYYYMMDD-HHmm-<议题>.md`；
- 结构：

```markdown
---
title: "AI 研讨：<议题>"
date: 2026-…
tags:
  - AI研讨
rounds: 3
models:
  - "DeepSeek / deepseek-chat"
---

# AI 研讨室：<议题>

## 议题
## 上下文
## 最终结论
## 讨论记录
### 第 1 轮 · 独立观点
#### 分析师（DeepSeek · deepseek-chat）
…
## 元数据
```

- 导出成功后可直接点「在 Obsidian 中打开」；
- 服务端只允许写入当前 Vault 根目录内，拒绝 `../` 越界。

### Vault 路径（可配置）

导出目标 Vault 的根目录就是「Vault 路径」，存在 `~/.ai-seminar/config.json` 的 `vaultRoot` 字段：

- **自动检测**：如果 `AI研讨室/` 的上一级目录包含 `.obsidian`，就自动把这个目录当作 Vault 根目录；否则退回应用自身目录。所以别人把 `AI研讨室/` 放进自己的 Vault 后，看到的是**他自己**的 Vault 文件夹树，不会带上你的路径。
- **手动修改**：设置 → **Obsidian Vault** → 「Vault 路径」，填目录（支持 `~` 开头的路径），点「保存设置」。
- **校验规则**：目录必须已存在，且里面要有 `.obsidian` 文件夹；不满足会直接报错，不会写入配置。
- 保存成功后，左侧「导出到 Vault」的文件夹列表会**自动刷新**为新 Vault 的目录树；导出时也按新 Vault 做越界检查。

## ⚙️ 配置与数据

| 位置 | 内容 |
|------|------|
| `~/.ai-seminar/config.json` | API Key、模型服务、嘉宾、默认参数（0600） |
| `~/.ai-seminar/sessions/` | 每次研讨的完整 JSON 记录 |
| `~/.ai-seminar/workdir/` | CLI 中性工作目录 |
| Vault 内 `AI研讨室/` | 应用代码与前端 |
| 你选择的 Vault 文件夹 | 导出的 Markdown 笔记 |

`config.example.json` 是不含 Key 的配置样例；应用首次启动会自动生成真实配置。`vaultRoot`（导出目标 Vault）推荐在**设置 → Obsidian Vault → Vault 路径**里修改（带校验与自动刷新），也可以直接编辑配置文件。

## 🧱 目录结构

```
AI研讨室/
├─ server.mjs            HTTP / SSE / 静态文件 / 启动
├─ lib/
│  ├─ config.mjs         配置与密钥（掩码）
│  ├─ cli.mjs            CLI 子进程、并发限制、输出清洗
│  ├─ providers.mjs      OpenAI / Anthropic / Gemini / CLI / Demo
│  ├─ engine.mjs         多轮研讨协议
│  └─ export.mjs         Vault 目录与 Markdown 导出
├─ public/
│  ├─ index.html         单页 UI
│  ├─ style.css          深色圆桌主题
│  └─ app.js             SSE、设置、Markdown 渲染
├─ start.command         macOS 双击启动（仅本机）
├─ start-lan.command     macOS 双击启动（局域网/手机访问）
├─ config.example.json
└─ README.md
```

技术栈：Node.js 原生 `http/fs/child_process` + 浏览器原生 JS/CSS；无构建步骤、无 npm 依赖。

## 🧪 已验证

- Demo 阵容 3 嘉宾 × 3 轮 + 主持人：正常完成，结论正确；
- 导出到 `AI研讨室/研讨结果/`：Markdown frontmatter、轮次、结论、元数据完整；
- Claude Code CLI 测试：返回「正常」（约 3.5 秒）；
- Codex CLI 预设可调用，但如果本机 token 过期会提示重新 `codex login`；
- 设置面板、文件夹选择、`obsidian://` 链接均已验证；
- **自动保存**：嘉宾启用/模型改动、轮数/温度/单条上限改动，均约 1 秒内写入 `~/.ai-seminar/config.json`，刷新页面后完整恢复；
- **模型下拉框**：嘉宾/主持人模型字段随服务联动（DeepSeek ↔ Kimi 切换实测），旧模型不在列表时以「（不在设置列表）」保留；
- **参数「?」说明**：展开/收起、互斥切换实测通过；
- **TokenHub**：国际站 Key「拉取模型」返回 76 个模型，过滤 `discontinued`/`pre-offline` 后剩 54 个在线；`hy4` / `glm-5.4` / `kimi-k3.1-pro` 等推理模型「测试」在 600 tokens 下返回「正常」；
- **Vault 路径**：非法路径返回 400（目录不存在 / 无 `.obsidian`），合法切换后导出文件夹树自动刷新，`~` 路径正确展开为绝对路径；
- **推理模型空正文**：40 tokens 时可复现「只思考不回答」，界面给出「调高单条 token 上限」的明确提示；
- **局域网/手机模式**：`HOST=0.0.0.0` 时监听 `*:8787`，启动打印局域网地址，用局域网 IP 访问 `/api/health` 与首页均返回 200；
- **Kimi K 系列温度兼容**：`kimi-k3.1-pro-highspeed` 联通测试由失败（400 invalid temperature）转为自动降级 temperature=1 后返回「正常」；
- **停止研讨**：连续两轮「开始 → 停止」均即时复位（停止按钮每轮可用、状态显示「已停止研讨」），不再需要刷新页面。

## ❓ 常见问题

**端口被占用？** 服务会自动尝试 8788、8789…；也可以 `PORT=9000 node server.mjs`。

**Codex 报 refresh token 失效？** 终端执行 `codex login` 重新登录，再点「测试连接」。

**CLI 返回很奇怪/带日志？** 在设置里编辑该服务的命令参数；Codex 预设使用 `-o` 把最终消息写入临时文件，Claude 用 `-p` 纯文本输出。仍可查看错误卡片里的原始信息。

**数学公式没在网页里渲染？** 网页通过 CDN 加载 MathJax；离线时公式保留为 LaTeX 原文，导出到 Obsidian 后由 Obsidian 渲染。

**双击 start.command 没反应？** 在终端执行 `chmod +x start.command`，或右键 → 打开（macOS Gatekeeper）。

**Key 会不会泄露？** 服务只绑定 `127.0.0.1`；Key 只存在库外配置文件，前端只拿掩码；不要把 `~/.ai-seminar/` 提交到任何仓库。

## 🗺️ Roadmap

- Token 流式输出（当前为状态 + 完成呈现）
- 会话历史列表、成本统计
- Obsidian 插件壳（侧边栏入口）
- Gemini CLI 真机适配与更多 CLI preset

## 📄 License

MIT © 2026 刘珊妮

GitHub: <https://github.com/631-lsn/ai-seminar-room>
