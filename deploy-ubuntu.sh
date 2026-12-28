#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# MD 简历工坊 — Ubuntu 24.x (2G 内存友好) 一键部署 / 更新脚本
# 用法示例：
#   curl -fsSL https://raw.githubusercontent.com/Xun-32768/md-resume/master/deploy-ubuntu.sh | sudo INVITE_CODE=你的邀请码 bash
# 或克隆仓库后运行：
#   sudo bash deploy-ubuntu.sh
# ==============================================================================

REPO_URL="${REPO_URL:-https://github.com/Xun-32768/md-resume.git}"
APP_DIR="${APP_DIR:-/opt/md-resume}"
PORT="${PORT:-3001}"
SERVICE_NAME="md-resume"
SERVICE_FILE="/etc/systemd/system/${SERVICE_NAME}.service"
ENV_FILE="/etc/default/${SERVICE_NAME}"

log() { echo -e "\033[1;34m[md-resume]\033[0m $*"; }
ok()  { echo -e "\033[1;32m[   OK    ]\033[0m $*"; }
err() { echo -e "\033[1;31m[  ERROR  ]\033[0m $*" >&2; }

if [[ "${EUID}" -ne 0 ]]; then
  err "请使用 root 或 sudo 运行此脚本，例如：sudo bash $0"
  exit 1
fi

export DEBIAN_FRONTEND=noninteractive

# 1. 为 2G 及以下小内存机器自动配置 2G Swap，防止 npm build 内存不足
setup_swap_if_needed() {
  local mem_mb swap_mb
  mem_mb=$(awk '/MemTotal/ {printf "%d", $2/1024}' /proc/meminfo)
  swap_mb=$(awk '/SwapTotal/ {printf "%d", $2/1024}' /proc/meminfo)
  if (( mem_mb <= 2600 && swap_mb < 512 )); then
    log "检测到服务器内存为 ${mem_mb}MB 且无足够 Swap，正在自动创建 2G 虚拟内存 (/swapfile)..."
    if [[ ! -f /swapfile ]]; then
      fallocate -l 2G /swapfile || dd if=/dev/zero of=/swapfile bs=1M count=2048 status=none
      chmod 600 /swapfile
      mkswap /swapfile >/dev/null
    fi
    swapon /swapfile || true
    if ! grep -q '^/swapfile ' /etc/fstab; then
      echo '/swapfile none swap sw 0 0' >> /etc/fstab
    fi
    ok "2G Swap 配置完成"
  fi
}

# 2. 安装基础工具与 Node.js 22
install_deps_and_node() {
  log "检查基础依赖 (curl, git, ca-certificates)..."
  apt-get update -qq
  apt-get install -y -qq curl git ca-certificates gnupg >/dev/null

  local need_node=1
  if command -v node >/dev/null 2>&1; then
    local major
    major=$(node -v | sed -E 's/^v([0-9]+).*/\1/')
    if (( major >= 22 )); then
      need_node=0
      ok "已安装 Node.js $(node -v)"
    else
      log "当前 Node.js 版本为 $(node -v)，项目需要 Node 22+（内置 node:sqlite），准备升级..."
    fi
  fi

  if (( need_node == 1 )); then
    log "正在安装 Node.js 22.x..."
    curl -fsSL https://deb.nodesource.com/setup_22.x | bash - >/dev/null
    apt-get install -y -qq nodejs >/dev/null
    ok "Node.js 安装完成：$(node -v) / npm $(npm -v)"
  fi
}

# 3. 准备项目代码（支持本地上传目录直部署，也支持私有仓库 Token / SSH 拉取）
sync_source_code() {
  local script_dir
  script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

  # 若当前目录已有完整源码且不含 .git（例如通过 tar/scp 上传），直接使用本地源码
  if [[ -f "${APP_DIR}/package.json" && -f "${APP_DIR}/server/index.mjs" && ! -d "${APP_DIR}/.git" ]]; then
    ok "检测到本地上传的完整源码：${APP_DIR}（跳过 Git 拉取）"
    return
  fi

  # 若从其他本地源码目录直接运行脚本（不含 .git），复制到 APP_DIR
  if [[ "${script_dir}" != "${APP_DIR}" && -f "${script_dir}/package.json" && -f "${script_dir}/server/index.mjs" && ! -d "${APP_DIR}/.git" ]]; then
    log "正在同步本地源码到 ${APP_DIR}..."
    mkdir -p "${APP_DIR}"
    cp -a "${script_dir}/." "${APP_DIR}/"
    ok "源码已就绪：${APP_DIR}"
    return
  fi

  local clone_url="${REPO_URL}"
  if [[ -n "${GITHUB_TOKEN:-}" && "${clone_url}" == https://github.com/* ]]; then
    clone_url="https://${GITHUB_TOKEN}@${clone_url#https://}"
  fi

  if [[ -d "${APP_DIR}/.git" ]]; then
    log "检测到已有 Git 仓库 ${APP_DIR}，正在拉取最新代码..."
    git -C "${APP_DIR}" fetch origin
    git -C "${APP_DIR}" reset --hard origin/master
  else
    log "正在克隆仓库到 ${APP_DIR}..."
    mkdir -p "$(dirname "${APP_DIR}")"
    git clone --depth=1 "${clone_url}" "${APP_DIR}"
  fi
  ok "源码已就绪：${APP_DIR}"
}

# 4. 安装依赖并构建前端
build_app() {
  log "正在安装 npm 依赖并打包前端（首次约需 30~90 秒）..."
  cd "${APP_DIR}"
  npm ci --no-audit --no-fund
  npm run build
  mkdir -p "${APP_DIR}/data"
  ok "前端打包完成"
}

# 5. 生成或保留环境配置（含注册邀请码）
configure_env() {
  local existing_invite=""
  if [[ -f "${ENV_FILE}" ]]; then
    existing_invite=$(grep -E '^INVITE_CODE=' "${ENV_FILE}" | head -n1 | cut -d'=' -f2- || true)
  fi

  local final_invite="${INVITE_CODE:-}"
  if [[ -z "${final_invite}" ]]; then
    if [[ -n "${existing_invite}" ]]; then
      final_invite="${existing_invite}"
      log "沿用已配置的注册邀请码"
    elif [[ -t 0 ]]; then
      read -r -p "请输入注册邀请码（直接回车将自动生成随机邀请码）: " input_invite || true
      final_invite="${input_invite}"
    fi
  fi

  if [[ -z "${final_invite}" ]]; then
    final_invite="resume-$(tr -dc 'a-z0-9' </dev/urandom | head -c 6 || echo '202601')"
    log "已自动生成注册邀请码：${final_invite}"
  fi

  cat > "${ENV_FILE}" <<EOF
NODE_ENV=production
PORT=${PORT}
DATA_DIR=${APP_DIR}/data
INVITE_CODE=${final_invite}
# 若后续配置了 Nginx + HTTPS 域名，取消下面注释并重启服务：
# COOKIE_SECURE=true
EOF
  chmod 600 "${ENV_FILE}"
  ACTIVE_INVITE_CODE="${final_invite}"
  ok "环境配置已写入 ${ENV_FILE}"
}

# 6. 配置并启动 systemd 服务
setup_systemd() {
  local node_bin
  node_bin=$(command -v node)

  cat > "${SERVICE_FILE}" <<EOF
[Unit]
Description=MD Resume Studio (Markdown Resume Editor)
After=network.target

[Service]
Type=simple
WorkingDirectory=${APP_DIR}
EnvironmentFile=${ENV_FILE}
ExecStart=${node_bin} ${APP_DIR}/server/index.mjs
Restart=always
RestartSec=3
StandardOutput=journal
StandardError=journal

[Install]
WantedBy=multi-user.target
EOF

  systemctl daemon-reload
  systemctl enable "${SERVICE_NAME}" >/dev/null
  systemctl restart "${SERVICE_NAME}"

  # 等待健康检查通过
  log "正在等待服务启动..."
  local ready=0
  for _ in $(seq 1 20); do
    if curl -fsS "http://127.0.0.1:${PORT}/api/health" >/dev/null 2>&1; then
      ready=1
      break
    fi
    sleep 1
  done

  if (( ready != 1 )); then
    err "服务未能正常通过健康检查，请查看日志：journalctl -u ${SERVICE_NAME} -n 50 --no-pager"
    exit 1
  fi
  ok "systemd 服务已启动并设为开机自启"
}

# 7. 若启用了 ufw 防火墙，自动放行端口
configure_firewall() {
  if command -v ufw >/dev/null 2>&1 && ufw status | grep -q "Status: active"; then
    ufw allow "${PORT}/tcp" >/dev/null
    ok "已通过 ufw 放行 TCP ${PORT} 端口"
  fi
}

print_summary() {
  local public_ip
  public_ip=$(curl -fsS --max-time 3 https://api.ipify.org 2>/dev/null || hostname -I | awk '{print $1}')

  echo ""
  echo "=================================================================="
  echo "  MD 简历工坊 部署成功！"
  echo "=================================================================="
  echo "  访问地址   : http://${public_ip}:${PORT}"
  echo "  注册邀请码 : ${ACTIVE_INVITE_CODE}"
  echo "  数据目录   : ${APP_DIR}/data/md-resume.db"
  echo "  配置文件   : ${ENV_FILE}"
  echo "------------------------------------------------------------------"
  echo "  [重要提示] 请确认云服务器控制台「安全组」入方向已放行 TCP ${PORT} 端口！"
  echo ""
  echo "  常用维护命令："
  echo "    查看运行状态 : sudo systemctl status ${SERVICE_NAME}"
  echo "    查看实时日志 : sudo journalctl -u ${SERVICE_NAME} -f"
  echo "    修改邀请码   : sudo nano ${ENV_FILE} && sudo systemctl restart ${SERVICE_NAME}"
  echo "    后续一键更新 : sudo bash ${APP_DIR}/deploy-ubuntu.sh"
  echo "=================================================================="
}

main() {
  setup_swap_if_needed
  install_deps_and_node
  sync_source_code
  build_app
  configure_env
  setup_systemd
  configure_firewall
  print_summary
}

main "$@"
