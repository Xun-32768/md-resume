export type EditorMode = 'wysiwyg' | 'code'

export type ResumeTemplateId = 'modern' | 'classic' | 'minimal'

export type FontOptionId = 'noto-sans' | 'noto-serif' | 'system-sans' | 'editorial' | 'mono-tech'

export interface FontOption {
  id: FontOptionId
  label: string
  previewLabel: string
  fontFamily: string
}

export interface ResumeStyle {
  template: ResumeTemplateId
  fontFamily: FontOptionId
  fontSize: number
  lineHeight: number
  accentColor: string
  textColor: string
  pagePadding: number
}

export type PhotoShape = 'rect' | 'rounded' | 'circle'
export type PhotoPosition = 'right' | 'left'

export interface ResumePhoto {
  dataUrl: string
  width: number
  shape: PhotoShape
  position: PhotoPosition
  x?: number
  y?: number
}

export const A4_WIDTH_PX = 794
export const A4_HEIGHT_PX = 1123

export function resolvePhotoCoords(
  photo: ResumePhoto,
  pagePadding: number
): { x: number; y: number } {
  const x =
    typeof photo.x === 'number' && Number.isFinite(photo.x)
      ? photo.x
      : photo.position === 'left'
        ? pagePadding
        : Math.max(0, A4_WIDTH_PX - pagePadding - photo.width)
  const y =
    typeof photo.y === 'number' && Number.isFinite(photo.y) ? photo.y : pagePadding
  return { x, y }
}

export interface SavedResume {
  id: string
  title: string
  markdown: string
  style: ResumeStyle
  photo?: ResumePhoto
  createdAt: number
  updatedAt: number
}

export const FONT_OPTIONS: FontOption[] = [
  {
    id: 'noto-sans',
    label: '思源黑体',
    previewLabel: '现代清晰',
    fontFamily: '"Inter", "Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif',
  },
  {
    id: 'noto-serif',
    label: '思源宋体',
    previewLabel: '正式典雅',
    fontFamily: '"Noto Serif SC", "Songti SC", "SimSun", Georgia, serif',
  },
  {
    id: 'system-sans',
    label: '系统黑体',
    previewLabel: '苹方 / 雅黑',
    fontFamily: '-apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif',
  },
  {
    id: 'editorial',
    label: '经典衬线',
    previewLabel: '学术 / 金融',
    fontFamily: 'Georgia, "Noto Serif SC", "STSong", "SimSun", serif',
  },
  {
    id: 'mono-tech',
    label: '极客等宽',
    previewLabel: '技术风格',
    fontFamily: '"JetBrains Mono", "Noto Sans SC", "PingFang SC", monospace',
  },
]

export const ACCENT_SWATCHES = [
  { label: '深海蓝', value: '#1e40af' },
  { label: '石墨黑', value: '#18181b' },
  { label: '青黛绿', value: '#047857' },
  { label: '勃艮第', value: '#9f1239' },
  { label: '靛青紫', value: '#4338ca' },
  { label: '琥珀棕', value: '#b45309' },
]

export const TEXT_SWATCHES = [
  { label: '深岩灰', value: '#1f2937' },
  { label: '纯黑', value: '#111827' },
  { label: '柔和灰', value: '#374151' },
  { label: '冷石灰', value: '#334155' },
]

export const DEFAULT_STYLE: ResumeStyle = {
  template: 'modern',
  fontFamily: 'noto-sans',
  fontSize: 14,
  lineHeight: 1.65,
  accentColor: '#1e40af',
  textColor: '#1f2937',
  pagePadding: 40,
}

export function getFontStack(id: FontOptionId): string {
  return FONT_OPTIONS.find((f) => f.id === id)?.fontFamily ?? FONT_OPTIONS[0].fontFamily
}
