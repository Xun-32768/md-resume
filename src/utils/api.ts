import type { ResumePhoto, ResumeStyle, SavedResume } from '../types/resume'

export interface AuthUser {
  id: string
  username: string
  securityQuestion?: string | null
}

export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
    ...init,
  })

  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new ApiError(data?.error || `请求失败 (${res.status})`, res.status)
  }
  return data as T
}

export async function fetchCurrentUser(): Promise<{
  user: AuthUser | null
  inviteRequired: boolean
}> {
  return request('/api/auth/me', { method: 'GET' })
}

export async function registerAccount(payload: {
  username: string
  password: string
  inviteCode?: string
  securityQuestion?: string
  securityAnswer?: string
}): Promise<{ user: AuthUser }> {
  return request('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function loginAccount(payload: {
  username: string
  password: string
}): Promise<{ user: AuthUser }> {
  return request('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function fetchSecurityQuestionApi(username: string): Promise<{
  username: string
  hasSecurityQuestion: boolean
  securityQuestion: string | null
  adminResetEnabled: boolean
}> {
  return request('/api/auth/forgot/question', {
    method: 'POST',
    body: JSON.stringify({ username }),
  })
}

export async function resetPasswordApi(payload: {
  username: string
  securityAnswer?: string
  adminResetKey?: string
  newPassword: string
}): Promise<void> {
  await request('/api/auth/reset-password', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function updateSecurityQuestionApi(payload: {
  currentPassword: string
  securityQuestion: string
  securityAnswer: string
}): Promise<{ securityQuestion: string }> {
  return request('/api/auth/security-question', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function changePasswordApi(payload: {
  currentPassword: string
  newPassword: string
}): Promise<void> {
  await request('/api/auth/password', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function logoutAccount(): Promise<void> {
  await request('/api/auth/logout', { method: 'POST' })
}

export async function fetchResumes(): Promise<SavedResume[]> {
  const data = await request<{ resumes: SavedResume[] }>('/api/resumes', {
    method: 'GET',
  })
  return data.resumes
}

export async function createResumeApi(payload: {
  title?: string
  markdown?: string
  style?: Partial<ResumeStyle>
  photo?: ResumePhoto
}): Promise<SavedResume> {
  const data = await request<{ resume: SavedResume }>('/api/resumes', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
  return data.resume
}

export async function updateResumeApi(
  id: string,
  payload: {
    title?: string
    markdown?: string
    style?: ResumeStyle
    photo?: ResumePhoto | null
  },
  options?: { keepalive?: boolean }
): Promise<SavedResume> {
  const data = await request<{ resume: SavedResume }>(`/api/resumes/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
    keepalive: options?.keepalive,
  })
  return data.resume
}

export async function deleteResumeApi(id: string): Promise<void> {
  await request(`/api/resumes/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}
