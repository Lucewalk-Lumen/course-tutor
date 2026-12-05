#!/bin/bash
# 数字教材 · macOS 启动器（双击即在终端运行；关闭浏览器标签后服务自动退出释放端口）
cd "$(dirname "$0")"
NODE=""
for c in /opt/homebrew/bin/node /usr/local/bin/node "$HOME/.nvm/versions/node"/*/bin/node /usr/bin/node "$(command -v node)"; do
  if [ -x "$c" ]; then NODE="$c"; break; fi
done
if [ -z "$NODE" ]; then
  echo "未找到 Node.js。请先安装：https://nodejs.org/ 或 brew install node"
  echo "安装后重新双击本文件。"
  read -n 1 -s -r -p "按任意键退出…" 
  exit 1
fi
export ZHSW_AUTOEXIT=1
echo "正在启动数字教材…（服务地址会在下方打印，并自动打开浏览器）"
"$NODE" serve.js
exit 0
