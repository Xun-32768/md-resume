# MD 简历工坊

一款轻量、支持多用户隔离存储的 Markdown 在线简历编辑器，适合个人或部署在 2G 内存小服务器上与朋友共享使用。

## 核心功能

- **双模式 Markdown 编辑**：支持「预览模式编辑（所见即所得）」与「代码模式编辑（Markdown 源码）」实时双向同步，支持 `Ctrl+Z` / `Ctrl+Y` 撤回重做与 `Ctrl+S` 立即保存。
- **实时 A4 简历预览**：3 套内置简历风格（现代简约 / 经典商务 / 极简留白），支持单行三栏居中对齐（`左 | 中 | 右`）与两栏左右对齐（`左 | 右`）。
- **精细排版调节**：自由调整字体、字号、主题色、正文字色、行间距、页边距。
- **个人照片支持**：支持上传 JPG/PNG/WebP（限制 ≤ 2MB，自动等比优化），支持调整照片大小、矩形/圆角/圆形与居左/居右布局。
- **导入与导出**：支持导出矢量高清 PDF、导出/导入 `.md` 文件，以及浏览器本地智能解析导入 `.pdf` 简历。
- **多简历管理与用户隔离**：内置 Node.js + SQLite 后端，支持账号注册/登录、修改密码、邀请码开关、多份简历云端隔离存储与跨设备同步。

## 本地开发

需要 Node.js 22+（使用内置 `node:sqlite`）。

```bash
npm install

# 终端 1：启动后端 API（默认 3001 端口）
npm run server

# 终端 2：启动前端开发服务器（默认 5173 端口，自动代理 /api）
npm run dev
```

## 服务器部署（Ubuntu 24 / 2G 内存友好）

### 方式一：Ubuntu 一键部署脚本（最推荐，常驻仅 ~40MB 内存）

在 Ubuntu 服务器上直接运行（把 `friend2026` 换成你想设置的注册邀请码）：

```bash
curl -fsSL https://raw.githubusercontent.com/Xun-32768/md-resume/master/deploy-ubuntu.sh | sudo INVITE_CODE=friend2026 bash
```

脚本会自动完成：2G 内存自动配 Swap → 安装 Node.js 22 → 拉取代码并打包 → 配置邀请码与 `systemd` 开机自启 → 放行 `ufw` 3001 端口并验证健康检查。

### 方式二：Docker Compose

```bash
docker compose up -d --build
```

默认监听 `3001` 端口，数据库自动持久化在 `./data/md-resume.db`。如需限制仅朋友可注册，可在 `docker-compose.yml` 中配置 `INVITE_CODE`。

### 方式三：Node.js 22+ 手动运行

```bash
npm ci
npm run build
PORT=3001 INVITE_CODE=可选邀请码 node server/index.mjs
```
