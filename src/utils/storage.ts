import { DEFAULT_STYLE, type SavedResume } from '../types/resume'

const LEGACY_RESUMES_KEY = 'md-resume:resumes:v1'

export function readLegacyLocalResumes(): SavedResume[] {
  try {
    const raw = localStorage.getItem(LEGACY_RESUMES_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as SavedResume[]
    if (!Array.isArray(parsed)) return []
    return parsed.map((item) => ({
      ...item,
      style: { ...DEFAULT_STYLE, ...item.style },
    }))
  } catch {
    return []
  }
}

export function clearLegacyLocalResumes(): void {
  try {
    localStorage.removeItem(LEGACY_RESUMES_KEY)
    localStorage.removeItem('md-resume:markdown:v1')
    localStorage.removeItem('md-resume:style:v1')
  } catch {
    // ignore
  }
}

export function formatRelativeTime(timestamp: number): string {
  const diffMs = Date.now() - timestamp
  const diffMin = Math.floor(diffMs / 60000)
  if (diffMin < 1) return '刚刚编辑'
  if (diffMin < 60) return `${diffMin} 分钟前`
  const diffHour = Math.floor(diffMin / 60)
  if (diffHour < 24) return `${diffHour} 小时前`
  const date = new Date(timestamp)
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  const hh = String(date.getHours()).padStart(2, '0')
  const mm = String(date.getMinutes()).padStart(2, '0')
  return `${y}-${m}-${d} ${hh}:${mm}`
}
