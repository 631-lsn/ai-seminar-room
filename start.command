#!/bin/zsh
cd "$(dirname "$0")" || exit 1

if ! command -v node >/dev/null 2>&1; then
  echo "需要 Node.js（建议 20+）：https://nodejs.org/"
  echo "安装后再双击本文件。"
  read -r "?按回车退出…"
  exit 1
fi

echo "启动 AI 研讨室…"
exec node server.mjs
