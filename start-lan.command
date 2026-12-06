#!/bin/zsh
cd "$(dirname "$0")" || exit 1

if ! command -v node >/dev/null 2>&1; then
  echo "需要 Node.js（建议 20+）：https://nodejs.org/"
  echo "安装后再双击本文件。"
  read -r "?按回车退出…"
  exit 1
fi

echo "启动 AI 研讨室（局域网模式，供手机访问）…"
echo "⚠️ 同一 Wi-Fi 下的其他设备也能访问本应用，请只在可信网络使用。"
export HOST=0.0.0.0
exec node server.mjs
