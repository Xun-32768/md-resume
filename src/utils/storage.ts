import { DEFAULT_RESUME_MARKDOWN } from '../data/templates'
import { DEFAULT_STYLE, type ResumePhoto, type ResumeStyle, type SavedResume } from '../types/resume'
import { extractResumeFilename } from './markdown'

const STORAGE_RESUMES_KEY = 'md-resume:resumes:v1'
const LEGACY_MD_KEY = 'md-resume:markdown:v1'
const LEGACY_STYLE_KEY = 'md-resume:style:v1'

export function generateResumeId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `resume-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

export function createResumeRecord(params?: {
  title?: string
  markdown?: string
  style?: Partial<ResumeStyle>
  photo?: ResumePhoto
}): SavedResume {
  const now = Date.now()
  const markdown = params?.markdown ?? DEFAULT_RESUME_MARKDOWN
  const title = params?.title?.trim() || extractResumeFilename(markdown)
  return {
    id: generateResumeId(),
    title,
    markdown,
    style: { ...DEFAULT_STYLE, ...params?.style },
    photo: params?.photo,
    createdAt: now,
    updatedAt: now,
  }
}

export function loadSavedResumes(): SavedResume[] {
  try {
    const raw = localStorage.getItem(STORAGE_RESUMES_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as SavedResume[]
      if (Array.isArray(parsed)) {
        return parsed.map((item) => ({
          ...item,
          style: { ...DEFAULT_STYLE, ...item.style },
        }))
      }
    }

    // Migrate legacy single-resume storage if present
    const legacyMd = localStorage.getItem(LEGACY_MD_KEY)
    const legacyStyleRaw = localStorage.getItem(LEGACY_STYLE_KEY)
    if (legacyMd) {
      let legacyStyle: Partial<ResumeStyle> = {}
      try {
        if (legacyStyleRaw) legacyStyle = JSON.parse(legacyStyleRaw)
      } catch {
        // ignore malformed legacy style
      }
      const migrated = createResumeRecord({
        markdown: legacyMd,
        style: legacyStyle,
      })
      saveResumesToStorage([migrated])
      return [migrated]
    }
  } catch {
    // ignore storage errors
  }

  // First-time user: seed with one clean sample resume
  const starter = createResumeRecord({
    title: '林知夏 · 前端工程师简历',
    markdown: DEFAULT_RESUME_MARKDOWN,
    style: DEFAULT_STYLE,
  })
  saveResumesToStorage([starter])
  return [starter]
}

export function saveResumesToStorage(resumes: SavedResume[]): void {
  try {
    localStorage.setItem(STORAGE_RESUMES_KEY, JSON.stringify(resumes))
  } catch {
    // ignore storage quota errors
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
