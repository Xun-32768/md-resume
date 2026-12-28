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

const DEFAULT_STYLE = {
  template: 'modern',
  fontFamily: 'noto-sans',
  fontSize: 14,
  lineHeight: 1.65,
  accentColor: '#1e40af',
  textColor: '#1f2937',
  pagePadding: 40,
}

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
app.use(express.json({ limit: '5mb' }))
app.use(cookieParser())

function mapResumeRow(row) {
  let style = DEFAULT_STYLE
  let photo = undefined
  try {
    style = { ...DEFAULT_STYLE, ...JSON.parse(row.style_json) }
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
// Auth Routes
// =========================================================
app.get('/api/auth/me', (req, res) => {
  const token = extractTokenFromRequest(req)
  const payload = token ? verifyAuthToken(token) : null
  if (!payload) {
    return res.json({ user: null, inviteRequired: Boolean(INVITE_CODE) })
  }
  const userRow = db
    .prepare('SELECT id, username, created_at FROM users WHERE id = ?')
    .get(payload.id)
  if (!userRow) {
    clearAuthCookie(res)
    return res.json({ user: null, inviteRequired: Boolean(INVITE_CODE) })
  }
  return res.json({
    user: { id: userRow.id, username: userRow.username },
    inviteRequired: Boolean(INVITE_CODE),
  })
})

app.post('/api/auth/register', async (req, res) => {
  try {
    const rawUsername = String(req.body?.username || '').trim()
    const password = String(req.body?.password || '')
    const inviteCode = String(req.body?.inviteCode || '').trim()

    if (INVITE_CODE && inviteCode !== INVITE_CODE) {
      return res.status(403).json({ error: '邀请码不正确，请联系管理员获取' })
    }
    if (rawUsername.length < 2 || rawUsername.length > 24) {
      return res.status(400).json({ error: '用户名长度需在 2～24 个字符之间' })
    }
    if (password.length < 6 || password.length > 64) {
      return res.status(400).json({ error: '密码长度需在 6～64 个字符之间' })
    }

    const existing = db
      .prepare('SELECT id FROM users WHERE lower(username) = lower(?)')
      .get(rawUsername)
    if (existing) {
      return res.status(409).json({ error: '该用户名已被注册，请换一个或直接登录' })
    }

    const userId = crypto.randomUUID()
    const passwordHash = await bcrypt.hash(password, 10)
    const now = Date.now()

    db.prepare(
      'INSERT INTO users (id, username, password_hash, created_at) VALUES (?, ?, ?, ?)'
    ).run(userId, rawUsername, passwordHash, now)

    // Seed one starter resume for the new user
    const starterId = crypto.randomUUID()
    db.prepare(
      `INSERT INTO resumes (id, user_id, title, markdown, style_json, photo_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, NULL, ?, ?)`
    ).run(
      starterId,
      userId,
      `${rawUsername} 的第一份简历`,
      STARTER_MARKDOWN,
      JSON.stringify(DEFAULT_STYLE),
      now,
      now
    )

    const user = { id: userId, username: rawUsername }
    const token = signAuthToken(user)
    setAuthCookie(res, token)
    return res.status(201).json({ user })
  } catch (err) {
    console.error('[register error]', err)
    return res.status(500).json({ error: '注册失败，请稍后重试' })
  }
})

app.post('/api/auth/login', async (req, res) => {
  try {
    const rawUsername = String(req.body?.username || '').trim()
    const password = String(req.body?.password || '')

    if (!rawUsername || !password) {
      return res.status(400).json({ error: '请输入用户名和密码' })
    }

    const userRow = db
      .prepare('SELECT id, username, password_hash FROM users WHERE lower(username) = lower(?)')
      .get(rawUsername)
    if (!userRow) {
      return res.status(401).json({ error: '用户名或密码错误' })
    }

    const valid = await bcrypt.compare(password, userRow.password_hash)
    if (!valid) {
      return res.status(401).json({ error: '用户名或密码错误' })
    }

    const user = { id: userRow.id, username: userRow.username }
    const token = signAuthToken(user)
    setAuthCookie(res, token)
    return res.json({ user })
  } catch (err) {
    console.error('[login error]', err)
    return res.status(500).json({ error: '登录失败，请稍后重试' })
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
  const now = Date.now()
  const id = crypto.randomUUID()
  const title = String(req.body?.title || '未命名简历').trim() || '未命名简历'
  const markdown = typeof req.body?.markdown === 'string' ? req.body.markdown : STARTER_MARKDOWN
  const style = { ...DEFAULT_STYLE, ...(req.body?.style || {}) }
  const photo = req.body?.photo ?? null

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
})

app.put('/api/resumes/:id', requireAuth, (req, res) => {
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
      ? req.body.title.trim()
      : current.title
  const markdown =
    typeof req.body?.markdown === 'string' ? req.body.markdown : current.markdown
  const style =
    req.body?.style && typeof req.body.style === 'object'
      ? { ...DEFAULT_STYLE, ...req.body.style }
      : current.style
  const hasPhotoField = Object.prototype.hasOwnProperty.call(req.body || {}, 'photo')
  const photo = hasPhotoField ? req.body.photo ?? null : current.photo ?? null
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

// =========================================================
// Serve Production Frontend (dist/)
// =========================================================
const distDir = path.resolve(process.cwd(), 'dist')
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir))
  app.get('/{*splat}', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next()
    return res.sendFile(path.join(distDir, 'index.html'))
  })
}

app.listen(PORT, () => {
  console.log(`[md-resume] Server running at http://localhost:${PORT}`)
  if (INVITE_CODE) {
    console.log('[md-resume] Registration invite code protection: ENABLED')
  }
})
