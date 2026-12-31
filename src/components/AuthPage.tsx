import React, { useState } from 'react'
import { ArrowLeft, CheckCircle2, FileText, KeyRound, Loader2, Lock, ShieldQuestion, User } from 'lucide-react'
import {
  fetchSecurityQuestionApi,
  loginAccount,
  registerAccount,
  resetPasswordApi,
  type AuthUser,
} from '../utils/api'

interface AuthPageProps {
  inviteRequired: boolean
  onSuccess: (user: AuthUser) => void
}

const PRESET_QUESTIONS = [
  '你的毕业院校名称是？',
  '你最喜欢的城市是？',
  '你第一份工作的公司名是？',
  '你的出生月份和日期（如 0512）是？',
]

export const AuthPage: React.FC<AuthPageProps> = ({ inviteRequired, onSuccess }) => {
  const [mode, setMode] = useState<'login' | 'register' | 'forgot'>('login')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [inviteCode, setInviteCode] = useState('')
  const [securityQuestion, setSecurityQuestion] = useState(PRESET_QUESTIONS[0])
  const [securityAnswer, setSecurityAnswer] = useState('')

  // Forgot-password states
  const [forgotStep, setForgotStep] = useState<'lookup' | 'reset'>('lookup')
  const [forgotInfo, setForgotInfo] = useState<{
    username: string
    hasSecurityQuestion: boolean
    securityQuestion: string | null
    adminResetEnabled: boolean
  } | null>(null)
  const [resetMethod, setResetMethod] = useState<'question' | 'admin'>('question')
  const [resetAnswer, setResetAnswer] = useState('')
  const [adminResetKey, setAdminResetKey] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmNewPassword, setConfirmNewPassword] = useState('')

  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const switchMode = (next: 'login' | 'register' | 'forgot') => {
    setMode(next)
    setError(null)
    setNotice(null)
    if (next === 'forgot') {
      setForgotStep('lookup')
      setForgotInfo(null)
      setResetAnswer('')
      setAdminResetKey('')
      setNewPassword('')
      setConfirmNewPassword('')
    }
  }

  const handleLoginOrRegister = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setNotice(null)

    const trimmedUser = username.trim()
    if (!trimmedUser || !password) {
      setError('请填写用户名和密码')
      return
    }
    if (mode === 'register') {
      if (trimmedUser.length < 2) {
        setError('用户名至少需要 2 个字符')
        return
      }
      if (password.length < 6) {
        setError('密码长度至少需要 6 位')
        return
      }
      if (password !== confirmPassword) {
        setError('两次输入的密码不一致')
        return
      }
      if (inviteRequired && !inviteCode.trim()) {
        setError('请输入注册邀请码')
        return
      }
    }

    setSubmitting(true)
    try {
      const res =
        mode === 'login'
          ? await loginAccount({ username: trimmedUser, password })
          : await registerAccount({
              username: trimmedUser,
              password,
              inviteCode: inviteCode.trim() || undefined,
              securityQuestion: securityAnswer.trim() ? securityQuestion.trim() : undefined,
              securityAnswer: securityAnswer.trim() || undefined,
            })
      onSuccess(res.user)
    } catch (err) {
      setError(err instanceof Error ? err.message : '操作失败，请稍后重试')
    } finally {
      setSubmitting(false)
    }
  }

  const handleForgotLookup = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    const trimmed = username.trim()
    if (!trimmed) {
      setError('请先输入需要找回密码的用户名')
      return
    }
    setSubmitting(true)
    try {
      const info = await fetchSecurityQuestionApi(trimmed)
      setForgotInfo(info)
      setResetMethod(info.hasSecurityQuestion ? 'question' : 'admin')
      setForgotStep('reset')
    } catch (err) {
      setError(err instanceof Error ? err.message : '查询账号失败')
    } finally {
      setSubmitting(false)
    }
  }

  const handleForgotReset = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    if (!forgotInfo) return

    if (resetMethod === 'question' && !resetAnswer.trim()) {
      setError('请输入密保答案')
      return
    }
    if (resetMethod === 'admin' && !adminResetKey.trim()) {
      setError('请输入管理员重置口令')
      return
    }
    if (newPassword.length < 6) {
      setError('新密码长度至少需要 6 位')
      return
    }
    if (newPassword !== confirmNewPassword) {
      setError('两次输入的新密码不一致')
      return
    }

    setSubmitting(true)
    try {
      await resetPasswordApi({
        username: forgotInfo.username,
        securityAnswer: resetMethod === 'question' ? resetAnswer.trim() : undefined,
        adminResetKey: resetMethod === 'admin' ? adminResetKey.trim() : undefined,
        newPassword,
      })
      setUsername(forgotInfo.username)
      setPassword('')
      setMode('login')
      setNotice('密码重置成功，请使用新密码登录')
    } catch (err) {
      setError(err instanceof Error ? err.message : '重置密码失败')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-4 py-10">
      <div className="w-full max-w-sm rounded-2xl border border-slate-200/90 bg-white p-7 shadow-sm">
        {/* Brand */}
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-900 text-white shadow-xs">
            <FileText className="h-5.5 w-5.5" />
          </div>
          <h1 className="mt-3 text-lg font-bold tracking-tight text-slate-900">MD 简历工坊</h1>
          <p className="mt-1 text-xs text-slate-500">
            {mode === 'forgot'
              ? '通过密保问题或管理员口令重置登录密码'
              : '登录你的专属空间，简历云端隔离存储、跨设备同步'}
          </p>
        </div>

        {/* Mode Tabs (Login / Register) */}
        {mode !== 'forgot' ? (
          <div className="mb-5 grid grid-cols-2 rounded-lg bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => switchMode('login')}
              className={`rounded-md py-1.5 text-xs font-semibold transition ${
                mode === 'login'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              账号登录
            </button>
            <button
              type="button"
              onClick={() => switchMode('register')}
              className={`rounded-md py-1.5 text-xs font-semibold transition ${
                mode === 'register'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              注册新账号
            </button>
          </div>
        ) : (
          <div className="mb-4">
            <button
              type="button"
              onClick={() => switchMode('login')}
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 transition hover:text-slate-900"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>返回账号登录</span>
            </button>
          </div>
        )}

        {notice && (
          <div className="mb-4 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        {mode !== 'forgot' ? (
          <form onSubmit={handleLoginOrRegister} className="space-y-3.5">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">用户名</label>
              <div className="relative">
                <User className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="请输入用户名（2～24位）"
                  className="h-9.5 w-full rounded-lg border border-slate-200 bg-white pr-3 pl-9 text-sm text-slate-900 outline-none transition focus:border-blue-500"
                />
              </div>
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="text-xs font-medium text-slate-700">密码</label>
                {mode === 'login' && (
                  <button
                    type="button"
                    onClick={() => switchMode('forgot')}
                    className="text-[11px] font-medium text-blue-600 transition hover:underline"
                  >
                    忘记密码？
                  </button>
                )}
              </div>
              <div className="relative">
                <Lock className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="password"
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === 'login' ? '请输入密码' : '至少 6 位密码'}
                  className="h-9.5 w-full rounded-lg border border-slate-200 bg-white pr-3 pl-9 text-sm text-slate-900 outline-none transition focus:border-blue-500"
                />
              </div>
            </div>

            {mode === 'register' && (
              <>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">确认密码</label>
                  <div className="relative">
                    <Lock className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="password"
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="再次输入密码"
                      className="h-9.5 w-full rounded-lg border border-slate-200 bg-white pr-3 pl-9 text-sm text-slate-900 outline-none transition focus:border-blue-500"
                    />
                  </div>
                </div>

                {/* Optional security question for self-service password recovery */}
                <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3">
                  <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold text-slate-600">
                    <ShieldQuestion className="h-3.5 w-3.5 text-blue-600" />
                    <span>设置找回密码密保（推荐）</span>
                  </div>
                  <select
                    value={securityQuestion}
                    onChange={(e) => setSecurityQuestion(e.target.value)}
                    className="mb-2 h-8.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-800 outline-none focus:border-blue-500"
                  >
                    {PRESET_QUESTIONS.map((q) => (
                      <option key={q} value={q}>
                        {q}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={securityAnswer}
                    onChange={(e) => setSecurityAnswer(e.target.value)}
                    placeholder="输入密保答案（留空则暂不设置）"
                    className="h-8.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-900 outline-none focus:border-blue-500"
                  />
                </div>
              </>
            )}

            {mode === 'register' && inviteRequired && (
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">邀请码</label>
                <div className="relative">
                  <KeyRound className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={inviteCode}
                    onChange={(e) => setInviteCode(e.target.value)}
                    placeholder="请输入管理员提供的邀请码"
                    className="h-9.5 w-full rounded-lg border border-slate-200 bg-white pr-3 pl-9 text-sm text-slate-900 outline-none transition focus:border-blue-500"
                  />
                </div>
              </div>
            )}

            {error && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-slate-900 text-xs font-semibold text-white shadow-xs transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>{mode === 'login' ? '登录' : '注册并进入'}</span>
            </button>
          </form>
        ) : forgotStep === 'lookup' ? (
          <form onSubmit={handleForgotLookup} className="space-y-3.5">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">输入你的用户名</label>
              <div className="relative">
                <User className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  autoFocus
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="请输入注册时的用户名"
                  className="h-9.5 w-full rounded-lg border border-slate-200 bg-white pr-3 pl-9 text-sm text-slate-900 outline-none transition focus:border-blue-500"
                />
              </div>
            </div>

            {error && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-slate-900 text-xs font-semibold text-white shadow-xs transition hover:bg-slate-800 disabled:opacity-60"
            >
              {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>下一步</span>
            </button>
          </form>
        ) : (
          <form onSubmit={handleForgotReset} className="space-y-3.5">
            <div className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
              正在重置账号：<strong className="text-slate-900">{forgotInfo?.username}</strong>
            </div>

            {forgotInfo?.hasSecurityQuestion && forgotInfo.adminResetEnabled && (
              <div className="grid grid-cols-2 rounded-lg bg-slate-100 p-1 text-xs">
                <button
                  type="button"
                  onClick={() => setResetMethod('question')}
                  className={`rounded-md py-1 font-medium transition ${
                    resetMethod === 'question' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  回答密保问题
                </button>
                <button
                  type="button"
                  onClick={() => setResetMethod('admin')}
                  className={`rounded-md py-1 font-medium transition ${
                    resetMethod === 'admin' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  管理员口令
                </button>
              </div>
            )}

            {!forgotInfo?.hasSecurityQuestion && !forgotInfo?.adminResetEnabled ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs leading-relaxed text-amber-800">
                该账号尚未设置密保问题，无法自助找回。请联系服务器管理员协助重置密码，登录后可在首页右上角账号设置中补充密保问题。
              </div>
            ) : (
              <>
                {resetMethod === 'question' && forgotInfo?.hasSecurityQuestion ? (
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      密保问题：{forgotInfo.securityQuestion}
                    </label>
                    <input
                      type="text"
                      autoFocus
                      value={resetAnswer}
                      onChange={(e) => setResetAnswer(e.target.value)}
                      placeholder="请输入你设置的密保答案"
                      className="h-9.5 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none focus:border-blue-500"
                    />
                  </div>
                ) : (
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">管理员重置口令</label>
                    <input
                      type="password"
                      autoFocus
                      value={adminResetKey}
                      onChange={(e) => setAdminResetKey(e.target.value)}
                      placeholder="请输入管理员提供的重置口令"
                      className="h-9.5 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none focus:border-blue-500"
                    />
                  </div>
                )}

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">新密码（至少 6 位）</label>
                  <input
                    type="password"
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="请输入新密码"
                    className="h-9.5 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none focus:border-blue-500"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">确认新密码</label>
                  <input
                    type="password"
                    autoComplete="new-password"
                    value={confirmNewPassword}
                    onChange={(e) => setConfirmNewPassword(e.target.value)}
                    placeholder="再次输入新密码"
                    className="h-9.5 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none focus:border-blue-500"
                  />
                </div>

                {error && (
                  <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                    {error}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-slate-900 text-xs font-semibold text-white shadow-xs transition hover:bg-slate-800 disabled:opacity-60"
                >
                  {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>确认重置密码</span>
                </button>
              </>
            )}
          </form>
        )}
      </div>
    </div>
  )
}
