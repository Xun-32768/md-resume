import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import bcrypt from 'bcryptjs'
import cookieParser from 'cookie-parser'
import express from 'express'
import {
  clearAuthCookie,
  extractTokenFromRequest,
  requireAuth,
  setAuthCookie,
  signAuthToken,
  verifyAuthToken,
} from './auth.mjs'
import { db } from './db.mjs'

const PORT = Number(process.env.PORT || 3001)
const INVITE_CODE = (process.env.INVITE_CODE || '').trim()
const ADMIN_RESET_KEY = (process.env.ADMIN_RESET_KEY || '').trim()
const MAX_TITLE_LENGTH = 120
const MAX_MARKDOWN_LENGTH = 300_000
const MAX_PHOTO_DATAURL_LENGTH = 3_000_000
const PHOTO_DATAURL_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/

const DEFAULT_STYLE = {
  template: 'modern',
  fontFamily: 'noto-sans',
  fontSize: 14,
  lineHeight: 1.65,
  accentColor: '#1e40af',
  textColor: '#1f2937',
  pagePadding: 40,
}

const VALID_TEMPLATES = new Set(['modern', 'classic', 'minimal'])
const VALID_FONTS = new Set(['noto-sans', 'noto-serif', 'system-sans', 'editorial', 'mono-tech'])
const VALID_SHAPES = new Set(['rect', 'rounded', 'circle'])
const VALID_POSITIONS = new Set(['left', 'right'])
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/

const STARTER_MARKDOWN = `# 你的姓名

求职意向：目标岗位 | 手机：138-0000-0000 | 邮箱：name@example.com | 城市：上海

## 个人简介

简要概括你的核心优势、工作年限与擅长方向。

## 工作经历

### 星辰科技有限公司 · 高级前端工程师 | 2023.04 - 至今

- 主导核心业务模块架构设计与开发，首屏加载时间优化 **50%**。
- 负责通用组件库与工程规范建设，提升团队整体研发效率。

## 教育背景

### 浙江大学 · 软件工程（本科） | 2017.09 - 2021.06
`

const app = express()
app.disable('x-powered-by')
app.set('trust proxy', 1)

// Security headers
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Frame-Options', 'SAMEORIGIN')
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
  next()
})

app.use(express.json({ limit: '4mb' }))
app.use(cookieParser())

// Lightweight in-memory sliding-window rate limiter (zero extra deps)
function createRateLimiter({ windowMs, maxRequests, message }) {
  const hits = new Map()

  // Periodic cleanup to keep memory tiny on 2GB server
  const timer = setInterval(() => {
    const cutoff = Date.now() - windowMs
    for (const [key, timestamps] of hits.entries()) {
      const recent = timestamps.filter((t) => t > cutoff)
      if (recent.length === 0) hits.delete(key)
      else hits.set(key, recent)
    }
  }, Math.min(windowMs, 5 * 60 * 1000))
  timer.unref?.()

  return (req, res, next) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown'
    const now = Date.now()
    const cutoff = now - windowMs
    const recent = (hits.get(ip) || []).filter((t) => t > cutoff)
    if (recent.length >= maxRequests) {
      return res.status(429).json({ error: message })
    }
    recent.push(now)
    hits.set(ip, recent)
    return next()
  }
}

const loginLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 20,
  message: '登录尝试过于频繁，请 15 分钟后再试',
})

const registerLimiter = createRateLimiter({
  windowMs: 60 * 60 * 1000,
  maxRequests: 15,
  message: '当前网络注册过于频繁，请稍后再试',
})

const resetLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 15,
  message: '重置密码尝试过于频繁，请 15 分钟后再试',
})

function clamp(value, min, max, fallback) {
  const num = Number(value)
  if (!Number.isFinite(num)) return fallback
  return Math.min(max, Math.max(min, num))
}

function sanitizeStyle(input, base = DEFAULT_STYLE) {
  const src = input && typeof input === 'object' ? input : {}
  return {
    template: VALID_TEMPLATES.has(src.template) ? src.template : base.template,
    fontFamily: VALID_FONTS.has(src.fontFamily) ? src.fontFamily : base.fontFamily,
    fontSize: clamp(src.fontSize, 12, 18, base.fontSize),
    lineHeight: clamp(src.lineHeight, 1.2, 2.2, base.lineHeight),
    accentColor:
      typeof src.accentColor === 'string' && HEX_COLOR_RE.test(src.accentColor)
        ? src.accentColor
        : base.accentColor,
    textColor:
      typeof src.textColor === 'string' && HEX_COLOR_RE.test(src.textColor)
        ? src.textColor
        : base.textColor,
    pagePadding: clamp(src.pagePadding, 24, 56, base.pagePadding),
  }
}

function sanitizePhoto(input) {
  if (!input) return null
  if (typeof input !== 'object') {
    throw new Error('照片数据格式无效')
  }
  const dataUrl = String(input.dataUrl || '')
  if (dataUrl.length > MAX_PHOTO_DATAURL_LENGTH || !PHOTO_DATAURL_RE.test(dataUrl)) {
    throw new Error('照片格式无效或大小超出限制（仅支持 JPG/PNG/WebP）')
  }
  const result = {
    dataUrl,
    width: clamp(input.width, 48, 240, 92),
    shape: VALID_SHAPES.has(input.shape) ? input.shape : 'rounded',
    position: VALID_POSITIONS.has(input.position) ? input.position : 'right',
  }
  if (input.x !== undefined && Number.isFinite(Number(input.x))) {
    result.x = clamp(input.x, 0, 794, 0)
  }
  if (input.y !== undefined && Number.isFinite(Number(input.y))) {
    result.y = clamp(input.y, 0, 4000, 0)
  }
  return result
}

function mapResumeRow(row) {
  let style = DEFAULT_STYLE
  let photo = undefined
  try {
    style = sanitizeStyle(JSON.parse(row.style_json))
  } catch {
    style = DEFAULT_STYLE
  }
  if (row.photo_json) {
    try {
      photo = JSON.parse(row.photo_json)
    } catch {
      photo = undefined
    }
  }
  return {
    id: row.id,
    title: row.title,
    markdown: row.markdown,
    style,
    photo,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

// =========================================================
// Health Check
// =========================================================
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: Date.now() })
})

// =========================================================
// Auth Routes
// =========================================================
app.get('/api/auth/me', (req, res) => {
  const token = extractTokenFromRequest(req)
  const payload = token ? verifyAuthToken(token) : null
  if (!payload) {
    return res.json({ user: null, inviteRequired: Boolean(INVITE_CODE) })
  }
  const userRow = db
    .prepare('SELECT id, username, security_question, created_at FROM users WHERE id = ?')
    .get(payload.id)
  if (!userRow) {
    clearAuthCookie(res)
    return res.json({ user: null, inviteRequired: Boolean(INVITE_CODE) })
  }
  return res.json({
    user: {
      id: userRow.id,
      username: userRow.username,
      securityQuestion: userRow.security_question || null,
    },
    inviteRequired: Boolean(INVITE_CODE),
  })
})

app.post('/api/auth/register', registerLimiter, async (req, res) => {
  try {
    const rawUsername = String(req.body?.username || '').trim()
    const password = String(req.body?.password || '')
    const inviteCode = String(req.body?.inviteCode || '').trim()
    const securityQuestion = String(req.body?.securityQuestion || '').trim().slice(0, 80)
    const securityAnswer = String(req.body?.securityAnswer || '').trim()

    if (INVITE_CODE && inviteCode !== INVITE_CODE) {
      return res.status(403).json({ error: '邀请码不正确，请联系管理员获取' })
    }
    if (rawUsername.length < 2 || rawUsername.length > 24) {
      return res.status(400).json({ error: '用户名长度需在 2～24 个字符之间' })
    }
    if (password.length < 6 || password.length > 64) {
      return res.status(400).json({ error: '密码长度需在 6～64 个字符之间' })
    }
    if ((securityQuestion && !securityAnswer) || (!securityQuestion && securityAnswer)) {
      return res.status(400).json({ error: '密保问题与密保答案需要同时填写（或同时留空）' })
    }

    const existing = db
      .prepare('SELECT id FROM users WHERE lower(username) = lower(?)')
      .get(rawUsername)
    if (existing) {
      return res.status(409).json({ error: '该用户名已被注册，请换一个或直接登录' })
    }

    const userId = crypto.randomUUID()
    const passwordHash = await bcrypt.hash(password, 10)
    const securityAnswerHash =
      securityQuestion && securityAnswer
        ? await bcrypt.hash(securityAnswer.toLowerCase(), 10)
        : null
    const now = Date.now()

    db.prepare(
      `INSERT INTO users (id, username, password_hash, security_question, security_answer_hash, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(
      userId,
      rawUsername,
      passwordHash,
      securityQuestion || null,
      securityAnswerHash,
      now
    )

    const starterId = crypto.randomUUID()
    const d = new Date(now)
    const dateStr = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`
    db.prepare(
      `INSERT INTO resumes (id, user_id, title, markdown, style_json, photo_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, NULL, ?, ?)`
    ).run(
      starterId,
      userId,
      `简历-${dateStr}-1`,
      STARTER_MARKDOWN,
      JSON.stringify(DEFAULT_STYLE),
      now,
      now
    )

    const user = {
      id: userId,
      username: rawUsername,
      securityQuestion: securityQuestion || null,
    }
    const token = signAuthToken(user)
    setAuthCookie(res, token)
    return res.status(201).json({ user })
  } catch (err) {
    console.error('[register error]', err)
    return res.status(500).json({ error: '注册失败，请稍后重试' })
  }
})

app.post('/api/auth/login', loginLimiter, async (req, res) => {
  try {
    const rawUsername = String(req.body?.username || '').trim()
    const password = String(req.body?.password || '')

    if (!rawUsername || !password) {
      return res.status(400).json({ error: '请输入用户名和密码' })
    }

    const userRow = db
      .prepare(
        'SELECT id, username, password_hash, security_question FROM users WHERE lower(username) = lower(?)'
      )
      .get(rawUsername)
    if (!userRow) {
      return res.status(401).json({ error: '用户名或密码错误' })
    }

    const valid = await bcrypt.compare(password, userRow.password_hash)
    if (!valid) {
      return res.status(401).json({ error: '用户名或密码错误' })
    }

    const user = {
      id: userRow.id,
      username: userRow.username,
      securityQuestion: userRow.security_question || null,
    }
    const token = signAuthToken(user)
    setAuthCookie(res, token)
    return res.json({ user })
  } catch (err) {
    console.error('[login error]', err)
    return res.status(500).json({ error: '登录失败，请稍后重试' })
  }
})

// Query security question for forgot-password flow
app.post('/api/auth/forgot/question', resetLimiter, (req, res) => {
  const rawUsername = String(req.body?.username || '').trim()
  if (!rawUsername) {
    return res.status(400).json({ error: '请输入用户名' })
  }
  const userRow = db
    .prepare('SELECT id, username, security_question FROM users WHERE lower(username) = lower(?)')
    .get(rawUsername)
  if (!userRow) {
    return res.status(404).json({ error: '未找到该用户名，请检查拼写' })
  }
  return res.json({
    username: userRow.username,
    hasSecurityQuestion: Boolean(userRow.security_question),
    securityQuestion: userRow.security_question || null,
    adminResetEnabled: Boolean(ADMIN_RESET_KEY),
  })
})

// Reset password using security answer OR admin reset key
app.post('/api/auth/reset-password', resetLimiter, async (req, res) => {
  try {
    const rawUsername = String(req.body?.username || '').trim()
    const securityAnswer = String(req.body?.securityAnswer || '').trim()
    const adminResetKey = String(req.body?.adminResetKey || '').trim()
    const newPassword = String(req.body?.newPassword || '')

    if (!rawUsername || !newPassword) {
      return res.status(400).json({ error: '请填写用户名和新密码' })
    }
    if (newPassword.length < 6 || newPassword.length > 64) {
      return res.status(400).json({ error: '新密码长度需在 6～64 个字符之间' })
    }

    const userRow = db
      .prepare(
        'SELECT id, username, security_question, security_answer_hash FROM users WHERE lower(username) = lower(?)'
      )
      .get(rawUsername)
    if (!userRow) {
      return res.status(404).json({ error: '未找到该用户名' })
    }

    let verified = false
    if (ADMIN_RESET_KEY && adminResetKey && adminResetKey === ADMIN_RESET_KEY) {
      verified = true
    } else if (userRow.security_answer_hash && securityAnswer) {
      verified = await bcrypt.compare(securityAnswer.toLowerCase(), userRow.security_answer_hash)
    } else if (!userRow.security_answer_hash) {
      return res.status(400).json({
        error: ADMIN_RESET_KEY
          ? '该账号未设置密保问题，请填写管理员重置口令'
          : '该账号尚未设置密保问题，请联系管理员重置密码',
      })
    }

    if (!verified) {
      return res.status(403).json({ error: '密保答案或重置口令不正确' })
    }

    const newHash = await bcrypt.hash(newPassword, 10)
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(newHash, userRow.id)
    return res.json({ ok: true })
  } catch (err) {
    console.error('[reset-password error]', err)
    return res.status(500).json({ error: '重置密码失败，请稍后重试' })
  }
})

// Set or update security question for logged-in user
app.post('/api/auth/security-question', requireAuth, async (req, res) => {
  try {
    const currentPassword = String(req.body?.currentPassword || '')
    const securityQuestion = String(req.body?.securityQuestion || '').trim().slice(0, 80)
    const securityAnswer = String(req.body?.securityAnswer || '').trim()

    if (!currentPassword || !securityQuestion || !securityAnswer) {
      return res.status(400).json({ error: '请填写当前密码、密保问题和密保答案' })
    }

    const userRow = db
      .prepare('SELECT id, password_hash FROM users WHERE id = ?')
      .get(req.user.id)
    if (!userRow) {
      return res.status(401).json({ error: '账号不存在' })
    }

    const valid = await bcrypt.compare(currentPassword, userRow.password_hash)
    if (!valid) {
      return res.status(400).json({ error: '当前密码不正确' })
    }

    const answerHash = await bcrypt.hash(securityAnswer.toLowerCase(), 10)
    db.prepare(
      'UPDATE users SET security_question = ?, security_answer_hash = ? WHERE id = ?'
    ).run(securityQuestion, answerHash, req.user.id)

    return res.json({ ok: true, securityQuestion })
  } catch (err) {
    console.error('[security-question error]', err)
    return res.status(500).json({ error: '保存密保问题失败，请稍后重试' })
  }
})

app.post('/api/auth/password', requireAuth, async (req, res) => {
  try {
    const currentPassword = String(req.body?.currentPassword || '')
    const newPassword = String(req.body?.newPassword || '')

    if (!currentPassword || !newPassword) {
      return res.status(400).json({ error: '请填写当前密码和新密码' })
    }
    if (newPassword.length < 6 || newPassword.length > 64) {
      return res.status(400).json({ error: '新密码长度需在 6～64 个字符之间' })
    }

    const userRow = db
      .prepare('SELECT id, password_hash FROM users WHERE id = ?')
      .get(req.user.id)
    if (!userRow) {
      return res.status(401).json({ error: '账号不存在' })
    }

    const valid = await bcrypt.compare(currentPassword, userRow.password_hash)
    if (!valid) {
      return res.status(400).json({ error: '当前密码不正确' })
    }

    const newHash = await bcrypt.hash(newPassword, 10)
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(newHash, req.user.id)
    return res.json({ ok: true })
  } catch (err) {
    console.error('[password update error]', err)
    return res.status(500).json({ error: '修改密码失败，请稍后重试' })
  }
})

app.post('/api/auth/logout', (_req, res) => {
  clearAuthCookie(res)
  return res.json({ ok: true })
})

// =========================================================
// Resumes CRUD Routes (Strictly scoped by req.user.id)
// =========================================================
app.get('/api/resumes', requireAuth, (req, res) => {
  const rows = db
    .prepare(
      `SELECT id, title, markdown, style_json, photo_json, created_at, updated_at
       FROM resumes
       WHERE user_id = ?
       ORDER BY updated_at DESC`
    )
    .all(req.user.id)

  return res.json({ resumes: rows.map(mapResumeRow) })
})

app.post('/api/resumes', requireAuth, (req, res) => {
  try {
    const now = Date.now()
    const id = crypto.randomUUID()
    const title = String(req.body?.title || '未命名简历').trim().slice(0, MAX_TITLE_LENGTH) || '未命名简历'
    const markdown =
      typeof req.body?.markdown === 'string' ? req.body.markdown : STARTER_MARKDOWN
    if (markdown.length > MAX_MARKDOWN_LENGTH) {
      return res.status(400).json({ error: '简历内容超出长度限制' })
    }
    const style = sanitizeStyle(req.body?.style)
    const photo = sanitizePhoto(req.body?.photo)

    db.prepare(
      `INSERT INTO resumes (id, user_id, title, markdown, style_json, photo_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      req.user.id,
      title,
      markdown,
      JSON.stringify(style),
      photo ? JSON.stringify(photo) : null,
      now,
      now
    )

    return res.status(201).json({
      resume: {
        id,
        title,
        markdown,
        style,
        photo: photo || undefined,
        createdAt: now,
        updatedAt: now,
      },
    })
  } catch (err) {
    return res.status(400).json({ error: err instanceof Error ? err.message : '创建简历失败' })
  }
})

app.put('/api/resumes/:id', requireAuth, (req, res) => {
  try {
    const resumeId = req.params.id
    const existing = db
      .prepare(
        `SELECT id, title, markdown, style_json, photo_json, created_at, updated_at
         FROM resumes
         WHERE id = ? AND user_id = ?`
      )
      .get(resumeId, req.user.id)

    if (!existing) {
      return res.status(404).json({ error: '简历不存在或无权访问' })
    }

    const current = mapResumeRow(existing)
    const title =
      typeof req.body?.title === 'string' && req.body.title.trim()
        ? req.body.title.trim().slice(0, MAX_TITLE_LENGTH)
        : current.title
    const markdown =
      typeof req.body?.markdown === 'string' ? req.body.markdown : current.markdown
    if (markdown.length > MAX_MARKDOWN_LENGTH) {
      return res.status(400).json({ error: '简历内容超出长度限制' })
    }
    const style =
      req.body?.style && typeof req.body.style === 'object'
        ? sanitizeStyle(req.body.style, current.style)
        : current.style
    const hasPhotoField = Object.prototype.hasOwnProperty.call(req.body || {}, 'photo')
    const photo = hasPhotoField ? sanitizePhoto(req.body.photo) : current.photo ?? null
    const updatedAt = Date.now()

    db.prepare(
      `UPDATE resumes
       SET title = ?, markdown = ?, style_json = ?, photo_json = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`
    ).run(
      title,
      markdown,
      JSON.stringify(style),
      photo ? JSON.stringify(photo) : null,
      updatedAt,
      resumeId,
      req.user.id
    )

    return res.json({
      resume: {
        id: resumeId,
        title,
        markdown,
        style,
        photo: photo || undefined,
        createdAt: current.createdAt,
        updatedAt,
      },
    })
  } catch (err) {
    return res.status(400).json({ error: err instanceof Error ? err.message : '保存简历失败' })
  }
})

app.delete('/api/resumes/:id', requireAuth, (req, res) => {
  const resumeId = req.params.id
  const result = db
    .prepare('DELETE FROM resumes WHERE id = ? AND user_id = ?')
    .run(resumeId, req.user.id)

  if (result.changes === 0) {
    return res.status(404).json({ error: '简历不存在或无权删除' })
  }
  return res.json({ ok: true })
})

// Return clean JSON errors for oversized payloads or invalid JSON
app.use((err, _req, res, next) => {
  if (err && err.type === 'entity.too.large') {
    return res.status(413).json({ error: '上传内容过大，请压缩图片后重试' })
  }
  if (err instanceof SyntaxError && 'body' in err) {
    return res.status(400).json({ error: '请求数据格式无效' })
  }
  return next(err)
})

// =========================================================
// Serve Production Frontend (dist/) with Smart Caching
// =========================================================
const distDir = path.resolve(process.cwd(), 'dist')
if (fs.existsSync(distDir)) {
  app.use(
    '/assets',
    express.static(path.join(distDir, 'assets'), {
      maxAge: '365d',
      immutable: true,
    })
  )
  app.use(
    express.static(distDir, {
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('index.html')) {
          res.setHeader('Cache-Control', 'no-cache')
        }
      },
    })
  )
  app.get('/{*splat}', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next()
    res.setHeader('Cache-Control', 'no-cache')
    return res.sendFile(path.join(distDir, 'index.html'))
  })
}

const server = app.listen(PORT, () => {
  console.log(`[md-resume] Server running at http://localhost:${PORT}`)
  if (INVITE_CODE) {
    console.log('[md-resume] Registration invite code protection: ENABLED')
  }
})

function shutdown() {
  server.close(() => {
    try {
      db.close()
    } catch {
      // ignore
    }
    process.exit(0)
  })
}

process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
