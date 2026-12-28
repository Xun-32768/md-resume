import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import jwt from 'jsonwebtoken'
import { getDataDir } from './db.mjs'

export const AUTH_COOKIE_NAME = 'md_resume_token'
const TOKEN_TTL_SECONDS = 60 * 60 * 24 * 30 // 30 days

function resolveJwtSecret() {
  if (process.env.JWT_SECRET && process.env.JWT_SECRET.trim().length >= 16) {
    return process.env.JWT_SECRET.trim()
  }
  const secretFile = path.join(getDataDir(), '.jwt_secret')
  if (fs.existsSync(secretFile)) {
    const existing = fs.readFileSync(secretFile, 'utf-8').trim()
    if (existing.length >= 16) return existing
  }
  const generated = crypto.randomBytes(32).toString('hex')
  fs.writeFileSync(secretFile, generated, { mode: 0o600 })
  return generated
}

const JWT_SECRET = resolveJwtSecret()

export function signAuthToken(user) {
  return jwt.sign(
    { sub: user.id, username: user.username },
    JWT_SECRET,
    { expiresIn: TOKEN_TTL_SECONDS }
  )
}

export function verifyAuthToken(token) {
  try {
    const payload = jwt.verify(token, JWT_SECRET)
    if (typeof payload === 'object' && payload && typeof payload.sub === 'string') {
      return { id: payload.sub, username: String(payload.username || '') }
    }
    return null
  } catch {
    return null
  }
}

export function setAuthCookie(res, token) {
  const isProdHttps = process.env.COOKIE_SECURE === 'true'
  res.cookie(AUTH_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProdHttps,
    maxAge: TOKEN_TTL_SECONDS * 1000,
    path: '/',
  })
}

export function clearAuthCookie(res) {
  res.clearCookie(AUTH_COOKIE_NAME, { path: '/' })
}

export function extractTokenFromRequest(req) {
  const fromCookie = req.cookies?.[AUTH_COOKIE_NAME]
  if (fromCookie) return fromCookie
  const authHeader = req.headers.authorization
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim()
  }
  return null
}

export function requireAuth(req, res, next) {
  const token = extractTokenFromRequest(req)
  if (!token) {
    return res.status(401).json({ error: '请先登录' })
  }
  const user = verifyAuthToken(token)
  if (!user) {
    clearAuthCookie(res)
    return res.status(401).json({ error: '登录已过期，请重新登录' })
  }
  req.user = user
  return next()
}
