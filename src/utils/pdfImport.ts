import * as pdfjsLib from 'pdfjs-dist'
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import type { FontOptionId, ResumePhoto, ResumeStyle, ResumeTemplateId } from '../types/resume'

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl

export interface ParsedPdfResume {
  markdown: string
  style: Partial<ResumeStyle>
  photo?: ResumePhoto
  summary: {
    hasBold: boolean
    hasLinks: boolean
    hasPhoto: boolean
    hasAccentColor: boolean
  }
}

interface RawTextPiece {
  str: string
  x: number
  y: number
  width: number
  height: number
  fontSize: number
  fontName: string
  isBold: boolean
  isItalic: boolean
  isSerif: boolean
  isMono: boolean
  colorHex?: string
  linkUrl?: string
}

interface VisualLine {
  y: number
  page: number
  pageWidth: number
  xMin: number
  xMax: number
  pieces: RawTextPiece[]
  avgFontSize: number
  maxFontSize: number
  boldRatio: number
  accentColor?: string
  hasVectorBullet?: boolean
}

interface LinkBox {
  x1: number
  y1: number
  x2: number
  y2: number
  url: string
}

const SECTION_KEYWORDS = new Set([
  '个人简介',
  '个人优势',
  '个人总结',
  '自我评价',
  '求职意向',
  '基本资料',
  '基本信息',
  '工作经历',
  '工作经验',
  '职业经历',
  '实习经历',
  '实习经验',
  '项目经历',
  '项目经验',
  '代表项目',
  '科研经历',
  '科研与项目',
  '校园经历',
  '社团经历',
  '实践经历',
  '竞赛经历',
  '教育背景',
  '教育经历',
  '专业技能',
  '个人技能',
  '技能特长',
  '核心能力',
  '技术栈',
  '荣誉奖项',
  '获奖情况',
  '荣誉奖励',
  '证书与奖项',
  '技能证书',
  '开源项目',
  '作品集',
  '语言能力',
  '兴趣爱好',
  'summary',
  'profile',
  'about',
  'about me',
  'experience',
  'work experience',
  'employment',
  'internship',
  'projects',
  'education',
  'skills',
  'technical skills',
  'awards',
  'honors',
  'certifications',
  'publications',
  'activities',
])

const BULLET_CHARS = /^[•·▪▫●○■□◆◇➢➤▸▹►▶❖✦✧➢➤\-–—*]\s*/
const PURE_BULLET_TOKEN = /^[•·▪▫●○■□◆◇➢➤▸▹►▶❖✦✧\-–—*]$/
const NUMBERED_PREFIX_RE = /^(?:(\d+)[、.)）]|[(（](\d+)[)）])\s*(.+)$/
const DATE_RANGE_RE =
  /(19|20)\d{2}\s*[./年-]\s*\d{1,2}\s*(月)?(\s*[-~至–—到]+\s*((19|20)\d{2}\s*[./年-]\s*\d{1,2}\s*(月)?|至今|现在|present|now))?/i
const CONTACT_HINT_RE =
  /(@|\b1[3-9]\d[\d-\s]{7,11}\b|电话|手机|邮箱|微信|求职意向|意向岗位|github\.com|gitee\.com|linkedin|现居|城市|籍贯|年龄|学历|男|女|\d{2}岁)/i
const SENTENCE_END_RE = /[。！？.!?；;：:]$/

/**
 * Parse a local PDF file in the browser and reconstruct rich Resume Markdown + theme style + embedded photo.
 */
export async function parsePdfResume(file: File): Promise<ParsedPdfResume> {
  const arrayBuffer = await file.arrayBuffer()
  const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer })
  const pdf = await loadingTask.promise

  const allLines: VisualLine[] = []
  let extractedPhoto: ResumePhoto | undefined
  let page1Width = 595
  let serifChars = 0
  let sansChars = 0
  let monoChars = 0
  let hasAnyBold = false
  let hasAnyLinks = false

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    const page = await pdf.getPage(pageNum)
    const viewport = page.getViewport({ scale: 1 })
    const pageWidth = viewport.width || 595
    const pageHeight = viewport.height || 842
    if (pageNum === 1) page1Width = pageWidth

    const [textContent, annotations, opList] = await Promise.all([
      page.getTextContent(),
      page.getAnnotations().catch(() => []),
      page.getOperatorList().catch(() => null),
    ])

    // 1. Extract link annotations on this page
    const linkBoxes: LinkBox[] = []
    for (const ann of annotations as Array<Record<string, unknown>>) {
      if (ann?.subtype === 'Link' && typeof ann.url === 'string' && Array.isArray(ann.rect)) {
        const [x1, y1, x2, y2] = ann.rect as number[]
        linkBoxes.push({
          x1: Math.min(x1, x2),
          y1: Math.min(y1, y2),
          x2: Math.max(x1, x2),
          y2: Math.max(y1, y2),
          url: ann.url,
        })
      }
    }

    // 2. Analyze operator list for text colors, vector bullet dots, and embedded photo (page 1)
    const opInfo = opList
      ? await analyzeOperatorList(opList, page, pageNum === 1 && !extractedPhoto, pageWidth, pageHeight)
      : {
          coloredRuns: [] as Array<{ y: number; color: string; weight: number }>,
          bulletDots: [] as Array<{ x: number; y: number }>,
          photo: undefined,
        }

    if (pageNum === 1 && opInfo.photo) {
      extractedPhoto = opInfo.photo
    }

    // 3. Build font metadata cache using both textContent.styles and page.commonObjs
    const fontMetaCache = new Map<
      string,
      { isBold: boolean; isItalic: boolean; isSerif: boolean; isMono: boolean }
    >()
    const stylesMap = (textContent.styles || {}) as Record<
      string,
      { fontFamily?: string; ascent?: number; descent?: number }
    >

    const getFontMeta = (fontName: string) => {
      const cached = fontMetaCache.get(fontName)
      if (cached) return cached

      let realName = fontName
      const styleEntry = stylesMap[fontName]
      if (styleEntry?.fontFamily) {
        realName += ' ' + styleEntry.fontFamily
      }
      try {
        const fontObj = page.commonObjs.get(fontName) as
          | { name?: string; bold?: boolean; italic?: boolean; black?: boolean }
          | undefined
        if (fontObj?.name) realName += ' ' + fontObj.name
        const lower = realName.toLowerCase()
        const isBold =
          Boolean(fontObj?.bold || fontObj?.black) ||
          /(bold|semibold|demibold|demi|heavy|black|medium|simhei|heiti|stheit|pingfangsc-semibold|pingfangsc-medium|noto.*-b|sourcehan.*-b|w6|w7|w8|\bbd\b|_b\b|-b\b)/i.test(
            lower
          )
        const isItalic =
          Boolean(fontObj?.italic) || /(italic|oblique|\bit\b|_i\b|-i\b)/i.test(lower)
        const isMono = /(mono|consolas|courier|menlo|jetbrains|fira code)/i.test(lower)
        const isSerif =
          !isMono && /(serif|song|simsun|stsong|fangsong|ming|georgia|times|cambria|kaiti)/i.test(lower)
        const meta = { isBold, isItalic, isSerif, isMono }
        fontMetaCache.set(fontName, meta)
        return meta
      } catch {
        const lower = realName.toLowerCase()
        const meta = {
          isBold: /(bold|semibold|heavy|black|medium|simhei|heiti)/i.test(lower),
          isItalic: /(italic|oblique)/i.test(lower),
          isMono: /(mono|courier|consolas)/i.test(lower),
          isSerif: /(serif|song|simsun|times|georgia)/i.test(lower),
        }
        fontMetaCache.set(fontName, meta)
        return meta
      }
    }

    // 4. Extract text pieces with full typography metadata
    const pieces: RawTextPiece[] = []
    for (const item of textContent.items) {
      if (!('str' in item)) continue
      const str = item.str
      if (!str || !str.trim()) continue
      const transform = item.transform as number[]
      const fontSize = Math.max(6, Math.hypot(transform[0] || 0, transform[1] || 0))
      const x = transform[4] || 0
      const y = transform[5] || 0
      const width = item.width || str.length * fontSize * 0.55
      const height = item.height || fontSize
      const fontName = String(item.fontName || '')
      const meta = getFontMeta(fontName)

      const charLen = str.trim().length
      if (meta.isMono) monoChars += charLen
      else if (meta.isSerif) serifChars += charLen
      else sansChars += charLen
      if (meta.isBold) hasAnyBold = true

      // Match link annotation covering piece center
      const cx = x + width / 2
      const cy = y + height * 0.35
      let linkUrl: string | undefined
      for (const box of linkBoxes) {
        if (cx >= box.x1 - 2 && cx <= box.x2 + 2 && cy >= box.y1 - 3 && cy <= box.y2 + 3) {
          linkUrl = box.url
          hasAnyLinks = true
          break
        }
      }

      // Match chromatic color by vertical position (no cursor drift)
      let colorHex: string | undefined
      for (const run of opInfo.coloredRuns) {
        if (Math.abs(run.y - y) <= Math.max(5, fontSize * 0.6)) {
          colorHex = run.color
          break
        }
      }

      pieces.push({
        str,
        x,
        y,
        width,
        height,
        fontSize,
        fontName,
        isBold: meta.isBold,
        isItalic: meta.isItalic,
        isSerif: meta.isSerif,
        isMono: meta.isMono,
        colorHex,
        linkUrl,
      })
    }

    // 5. Detect 2-column sidebar layout vs standard single-column flow
    const orderedGroups = splitTwoColumnIfDetected(pieces, pageWidth)
    for (const groupPieces of orderedGroups) {
      const groupLines = buildVisualLines(groupPieces, pageNum, pageWidth, opInfo.bulletDots)
      allLines.push(...groupLines)
    }
  }

  if (allLines.length === 0) {
    throw new Error('未能从该 PDF 中提取到文字内容（可能是纯图片或扫描件 PDF）。')
  }

  // 6. Compute document typography statistics (body font size, normal line gap, accent color)
  const bodyFontSize = estimateBodyFontSize(allLines)
  const normalLineGap = estimateNormalLineGap(allLines, bodyFontSize)
  const accentColor = detectDominantAccentColor(allLines, bodyFontSize)

  // Check if H1 looks centered -> 'classic' template, else 'modern'
  let detectedTemplate: ResumeTemplateId = 'modern'
  const firstLine = allLines[0]
  if (firstLine && firstLine.page === 1) {
    const center = (firstLine.xMin + firstLine.xMax) / 2
    const pageCenter = page1Width / 2
    if (Math.abs(center - pageCenter) <= page1Width * 0.1 && firstLine.xMax - firstLine.xMin < page1Width * 0.55) {
      detectedTemplate = 'classic'
    }
  }

  // Infer font family
  let detectedFont: FontOptionId = 'noto-sans'
  const totalFontChars = serifChars + sansChars + monoChars || 1
  if (monoChars / totalFontChars > 0.55) {
    detectedFont = 'mono-tech'
  } else if (serifChars / totalFontChars > 0.45) {
    detectedFont = 'noto-serif'
  }

  // Infer readable web fontSize (12–16px) & lineHeight (1.35–1.9)
  const mappedFontSize = Math.round(Math.min(16, Math.max(12.5, bodyFontSize * 1.28)) * 2) / 2
  const rawLineRatio = normalLineGap / Math.max(8, bodyFontSize)
  const mappedLineHeight =
    Math.round(Math.min(1.9, Math.max(1.35, Number.isFinite(rawLineRatio) ? rawLineRatio : 1.6)) * 20) / 20

  // 7. Reconstruct rich structured Markdown
  const markdown = reconstructMarkdown(allLines, bodyFontSize, normalLineGap)

  const style: Partial<ResumeStyle> = {
    template: detectedTemplate,
    fontFamily: detectedFont,
    fontSize: mappedFontSize,
    lineHeight: mappedLineHeight,
  }
  if (accentColor) {
    style.accentColor = accentColor
  }

  return {
    markdown,
    style,
    photo: extractedPhoto,
    summary: {
      hasBold: hasAnyBold,
      hasLinks: hasAnyLinks,
      hasPhoto: Boolean(extractedPhoto),
      hasAccentColor: Boolean(accentColor),
    },
  }
}

/**
 * Backward-compatible helper returning only the Markdown string.
 */
export async function parsePdfToMarkdown(file: File): Promise<string> {
  const result = await parsePdfResume(file)
  return result.markdown
}

// =========================================================
// Operator List Analysis (Colors + Embedded Portrait Photo)
// =========================================================
async function analyzeOperatorList(
  opList: { fnArray: number[]; argsArray: unknown[][] },
  page: pdfjsLib.PDFPageProxy,
  extractPhoto: boolean,
  pageWidth: number,
  pageHeight: number
): Promise<{
  coloredRuns: Array<{ y: number; color: string; weight: number }>
  bulletDots: Array<{ x: number; y: number }>
  photo?: ResumePhoto
}> {
  const OPS = pdfjsLib.OPS
  const coloredRuns: Array<{ y: number; color: string; weight: number }> = []
  const bulletDots: Array<{ x: number; y: number }> = []
  let currentColor: string | undefined
  let textMatrixY = 0
  let textLineY = 0
  let leading = 0

  // Track CTM stack to locate painted images on page 1
  const ctmStack: number[][] = []
  let ctm = [1, 0, 0, 1, 0, 0]
  let bestPhotoCandidate: {
    name: string
    x: number
    y: number
    w: number
    h: number
    score: number
  } | null = null

  const multiplyCtm = (m1: number[], m2: number[]): number[] => [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ]

  for (let i = 0; i < opList.fnArray.length; i++) {
    const fn = opList.fnArray[i]
    const args = opList.argsArray[i] || []

    if (fn === OPS.save) {
      ctmStack.push([...ctm])
    } else if (fn === OPS.restore) {
      if (ctmStack.length > 0) ctm = ctmStack.pop()!
    } else if (fn === OPS.transform && args.length >= 6) {
      ctm = multiplyCtm(ctm, args.slice(0, 6).map(Number))
    } else if (fn === OPS.beginText) {
      textMatrixY = 0
      textLineY = 0
    } else if (fn === OPS.setTextMatrix && args.length >= 6) {
      textMatrixY = Number(args[5]) || 0
      textLineY = textMatrixY
    } else if (fn === OPS.moveText && args.length >= 2) {
      textLineY += Number(args[1]) || 0
      textMatrixY = textLineY
    } else if (fn === OPS.setLeadingMoveText && args.length >= 2) {
      leading = -(Number(args[1]) || 0)
      textLineY += Number(args[1]) || 0
      textMatrixY = textLineY
    } else if (fn === OPS.setLeading && args.length >= 1) {
      leading = Number(args[0]) || 0
    } else if (fn === OPS.nextLine) {
      textLineY -= leading
      textMatrixY = textLineY
    } else if (fn === OPS.setFillRGBColor && args.length >= 3) {
      currentColor = rgbToHex(Number(args[0]), Number(args[1]), Number(args[2]))
    } else if (fn === OPS.setFillGray && args.length >= 1) {
      const g = Number(args[0])
      const v = g <= 1 ? Math.round(g * 255) : Math.round(g)
      currentColor = rgbToHex(v, v, v)
    } else if (fn === OPS.setFillCMYKColor && args.length >= 4) {
      const [c, m, y, k] = args.map(Number)
      const r = Math.round(255 * (1 - c) * (1 - k))
      const g = Math.round(255 * (1 - m) * (1 - k))
      const b = Math.round(255 * (1 - y) * (1 - k))
      currentColor = rgbToHex(r, g, b)
    } else if (
      fn === OPS.showText ||
      fn === OPS.showSpacedText ||
      fn === OPS.nextLineShowText ||
      fn === OPS.nextLineSetSpacingShowText
    ) {
      if (currentColor && isChromaticAccent(currentColor)) {
        const worldY = ctm[3] * textMatrixY + ctm[5]
        coloredRuns.push({ y: worldY, color: currentColor, weight: 1 })
      }
    } else if (fn === OPS.constructPath && Array.isArray(args[1])) {
      // Detect tiny vector bullet shapes (2pt–8pt squares/circles) painted before list lines
      const coords = args[1] as number[]
      if (coords.length >= 4 && coords.length <= 24) {
        let minX = Infinity
        let maxX = -Infinity
        let minY = Infinity
        let maxY = -Infinity
        for (let k = 0; k + 1 < coords.length; k += 2) {
          const px = coords[k]
          const py = coords[k + 1]
          if (Number.isFinite(px) && Number.isFinite(py)) {
            const wx = ctm[0] * px + ctm[2] * py + ctm[4]
            const wy = ctm[1] * px + ctm[3] * py + ctm[5]
            if (wx < minX) minX = wx
            if (wx > maxX) maxX = wx
            if (wy < minY) minY = wy
            if (wy > maxY) maxY = wy
          }
        }
        const bw = maxX - minX
        const bh = maxY - minY
        if (bw >= 1.5 && bw <= 8.5 && bh >= 1.5 && bh <= 8.5) {
          bulletDots.push({ x: (minX + maxX) / 2, y: (minY + maxY) / 2 })
        }
      }
    } else if (
      extractPhoto &&
      (fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject)
    ) {
      const imgW = Math.hypot(ctm[0], ctm[1])
      const imgH = Math.hypot(ctm[2], ctm[3])
      const imgX = ctm[4]
      const imgY = ctm[5]
      const aspect = imgW / Math.max(1, imgH)

      // Candidate resume portrait photo: top half of page 1, portrait/square size (42pt–190pt wide)
      const isTopArea = imgY >= pageHeight * 0.45
      const isReasonableSize = imgW >= 42 && imgW <= 190 && imgH >= 42 && imgH <= 240
      const isPortraitOrSquare = aspect >= 0.5 && aspect <= 1.35

      if (isTopArea && isReasonableSize && isPortraitOrSquare && typeof args[0] === 'string') {
        const score = imgW * imgH
        if (!bestPhotoCandidate || score > bestPhotoCandidate.score) {
          bestPhotoCandidate = {
            name: args[0],
            x: imgX,
            y: imgY,
            w: imgW,
            h: imgH,
            score,
          }
        }
      }
    }
  }

  let photo: ResumePhoto | undefined
  if (bestPhotoCandidate) {
    try {
      const imgObj = await resolvePageObject(page.objs, bestPhotoCandidate.name, 800)
      const dataUrl = imageObjectToDataUrl(imgObj)
      if (dataUrl) {
        const centerX = bestPhotoCandidate.x + bestPhotoCandidate.w / 2
        const position = centerX < pageWidth * 0.45 ? 'left' : 'right'
        const displayWidth = Math.round(
          Math.min(140, Math.max(68, (bestPhotoCandidate.w / pageWidth) * 794))
        )
        photo = {
          dataUrl,
          width: displayWidth,
          shape: 'rounded',
          position,
        }
      }
    } catch {
      photo = undefined
    }
  }

  return { coloredRuns, bulletDots, photo }
}

function resolvePageObject(
  objs: pdfjsLib.PDFPageProxy['objs'],
  name: string,
  timeoutMs: number
): Promise<
  | {
      width?: number
      height?: number
      data?: Uint8ClampedArray | Uint8Array
      bitmap?: ImageBitmap
      kind?: number
    }
  | undefined
> {
  return new Promise((resolve) => {
    try {
      if (objs.has(name)) {
        resolve(objs.get(name))
        return
      }
      let settled = false
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true
          resolve(undefined)
        }
      }, timeoutMs)
      objs.get(name, (data: unknown) => {
        if (!settled) {
          settled = true
          clearTimeout(timer)
          resolve(data as undefined)
        }
      })
    } catch {
      resolve(undefined)
    }
  })
}

function imageObjectToDataUrl(
  imgObj:
    | {
        width?: number
        height?: number
        data?: Uint8ClampedArray | Uint8Array
        bitmap?: ImageBitmap
        kind?: number
      }
    | undefined
): string | null {
  if (!imgObj || typeof document === 'undefined') return null
  const width = imgObj.width || imgObj.bitmap?.width || 0
  const height = imgObj.height || imgObj.bitmap?.height || 0
  if (width < 40 || height < 40) return null

  const maxSide = 480
  const scale = Math.min(1, maxSide / Math.max(width, height))
  const outW = Math.round(width * scale)
  const outH = Math.round(height * scale)

  const srcCanvas = document.createElement('canvas')
  srcCanvas.width = width
  srcCanvas.height = height
  const srcCtx = srcCanvas.getContext('2d')
  if (!srcCtx) return null

  if (imgObj.bitmap) {
    srcCtx.drawImage(imgObj.bitmap, 0, 0)
  } else if (imgObj.data) {
    const imageData = srcCtx.createImageData(width, height)
    const src = imgObj.data
    const dst = imageData.data
    const pixelCount = width * height
    if (src.length === pixelCount * 4) {
      dst.set(src)
    } else if (src.length === pixelCount * 3) {
      for (let s = 0, d = 0; s < src.length; s += 3, d += 4) {
        dst[d] = src[s]
        dst[d + 1] = src[s + 1]
        dst[d + 2] = src[s + 2]
        dst[d + 3] = 255
      }
    } else if (src.length === pixelCount) {
      for (let s = 0, d = 0; s < src.length; s++, d += 4) {
        dst[d] = src[s]
        dst[d + 1] = src[s]
        dst[d + 2] = src[s]
        dst[d + 3] = 255
      }
    } else {
      return null
    }
    srcCtx.putImageData(imageData, 0, 0)
  } else {
    return null
  }

  if (scale < 1) {
    const outCanvas = document.createElement('canvas')
    outCanvas.width = outW
    outCanvas.height = outH
    const outCtx = outCanvas.getContext('2d')
    if (!outCtx) return srcCanvas.toDataURL('image/jpeg', 0.88)
    outCtx.drawImage(srcCanvas, 0, 0, outW, outH)
    return outCanvas.toDataURL('image/jpeg', 0.88)
  }

  return srcCanvas.toDataURL('image/jpeg', 0.88)
}

function rgbToHex(r: number, g: number, b: number): string {
  const norm = (v: number) => {
    const scaled = v <= 1 && (r <= 1 && g <= 1 && b <= 1) ? Math.round(v * 255) : Math.round(v)
    return Math.min(255, Math.max(0, scaled)).toString(16).padStart(2, '0')
  }
  return `#${norm(r)}${norm(g)}${norm(b)}`
}

function isChromaticAccent(hex: string): boolean {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return false
  const r = parseInt(hex.slice(1, 3), 16)
  const g = parseInt(hex.slice(3, 5), 16)
  const b = parseInt(hex.slice(5, 7), 16)
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const saturation = max - min
  const luminance = 0.299 * r + 0.587 * g + 0.114 * b
  // Must have clear color saturation and good contrast on white paper
  return saturation >= 38 && luminance >= 25 && luminance <= 190
}

function detectDominantAccentColor(lines: VisualLine[], bodyFontSize: number): string | undefined {
  const weights = new Map<string, number>()
  for (const line of lines) {
    const isHeadingCandidate = line.avgFontSize >= bodyFontSize * 1.12 || line.boldRatio >= 0.7
    for (const p of line.pieces) {
      if (p.colorHex && isChromaticAccent(p.colorHex)) {
        const w = (isHeadingCandidate ? 4 : 1) * Math.max(1, p.str.trim().length)
        weights.set(p.colorHex, (weights.get(p.colorHex) || 0) + w)
      }
    }
  }
  let bestHex: string | undefined
  let bestWeight = 0
  for (const [hex, w] of weights.entries()) {
    if (w > bestWeight) {
      bestWeight = w
      bestHex = hex
    }
  }
  return bestWeight >= 6 ? bestHex : undefined
}

// =========================================================
// Two-Column Sidebar Detection & Visual Line Grouping
// =========================================================
function splitTwoColumnIfDetected(pieces: RawTextPiece[], pageWidth: number): RawTextPiece[][] {
  if (pieces.length < 20) return [pieces]

  // Search for a clean vertical gutter between 26% and 44% of page width
  const minGutterX = pageWidth * 0.26
  const maxGutterX = pageWidth * 0.44
  let bestGutterX = -1
  let minCrossings = Infinity

  for (let gx = minGutterX; gx <= maxGutterX; gx += 6) {
    let crossings = 0
    let leftCount = 0
    let rightCount = 0
    for (const p of pieces) {
      const x1 = p.x
      const x2 = p.x + p.width
      if (x1 < gx - 4 && x2 > gx + 4) {
        crossings++
      } else if (x2 <= gx + 4) {
        leftCount++
      } else {
        rightCount++
      }
    }
    if (leftCount >= 8 && rightCount >= 12 && crossings < minCrossings) {
      minCrossings = crossings
      bestGutterX = gx
    }
  }

  // Only treat as true 2-column sidebar layout if very few pieces cross the gutter
  if (bestGutterX > 0 && minCrossings <= Math.max(2, Math.floor(pieces.length * 0.04))) {
    const leftPieces: RawTextPiece[] = []
    const rightPieces: RawTextPiece[] = []
    const topFullWidthPieces: RawTextPiece[] = []

    const maxY = Math.max(...pieces.map((p) => p.y))
    for (const p of pieces) {
      const crosses = p.x < bestGutterX - 4 && p.x + p.width > bestGutterX + 4
      if (crosses && p.y > maxY - 120) {
        topFullWidthPieces.push(p)
      } else if (p.x + p.width / 2 <= bestGutterX) {
        leftPieces.push(p)
      } else {
        rightPieces.push(p)
      }
    }

    // Verify left and right columns actually overlap vertically (true side-by-side columns)
    const leftMinY = Math.min(...leftPieces.map((p) => p.y))
    const leftMaxY = Math.max(...leftPieces.map((p) => p.y))
    const rightMinY = Math.min(...rightPieces.map((p) => p.y))
    const rightMaxY = Math.max(...rightPieces.map((p) => p.y))
    const overlap = Math.min(leftMaxY, rightMaxY) - Math.max(leftMinY, rightMinY)

    if (overlap > 180) {
      // Put header first (if any), then main right column (usually name/experience) or left sidebar
      const groups: RawTextPiece[][] = []
      if (topFullWidthPieces.length > 0) groups.push(topFullWidthPieces)
      // Whichever column has the largest font (the candidate's name) goes first!
      const leftMaxFont = Math.max(...leftPieces.map((p) => p.fontSize))
      const rightMaxFont = Math.max(...rightPieces.map((p) => p.fontSize))
      if (rightMaxFont > leftMaxFont * 1.1) {
        groups.push(rightPieces, leftPieces)
      } else {
        groups.push(leftPieces, rightPieces)
      }
      return groups
    }
  }

  return [pieces]
}

function buildVisualLines(
  pieces: RawTextPiece[],
  pageNum: number,
  pageWidth: number,
  bulletDots: Array<{ x: number; y: number }> = []
): VisualLine[] {
  const sorted = [...pieces].sort((a, b) => {
    const dy = b.y - a.y
    if (Math.abs(dy) > Math.max(3, Math.min(a.fontSize, b.fontSize) * 0.45)) {
      return dy
    }
    return a.x - b.x
  })

  const pageLines: VisualLine[] = []
  for (const piece of sorted) {
    const tolerance = Math.max(3, piece.fontSize * 0.45)
    let matchedLine: VisualLine | undefined
    for (let i = pageLines.length - 1; i >= Math.max(0, pageLines.length - 6); i--) {
      if (Math.abs(pageLines[i].y - piece.y) <= tolerance) {
        matchedLine = pageLines[i]
        break
      }
    }
    if (matchedLine) {
      matchedLine.pieces.push(piece)
      matchedLine.maxFontSize = Math.max(matchedLine.maxFontSize, piece.fontSize)
      matchedLine.xMin = Math.min(matchedLine.xMin, piece.x)
      matchedLine.xMax = Math.max(matchedLine.xMax, piece.x + piece.width)
    } else {
      pageLines.push({
        y: piece.y,
        page: pageNum,
        pageWidth,
        xMin: piece.x,
        xMax: piece.x + piece.width,
        pieces: [piece],
        avgFontSize: piece.fontSize,
        maxFontSize: piece.fontSize,
        boldRatio: 0,
      })
    }
  }

  pageLines.sort((a, b) => b.y - a.y)
  for (const line of pageLines) {
    line.pieces.sort((a, b) => a.x - b.x)
    let totalChars = 0
    let weightedFont = 0
    let boldChars = 0
    for (const p of line.pieces) {
      const len = p.str.trim().length
      totalChars += len
      weightedFont += p.fontSize * len
      if (p.isBold) boldChars += len
      if (!line.accentColor && p.colorHex && isChromaticAccent(p.colorHex)) {
        line.accentColor = p.colorHex
      }
    }
    const denom = totalChars || 1
    line.avgFontSize = weightedFont / denom
    line.boldRatio = boldChars / denom

    // Check if a small vector bullet dot sits immediately to the left of this line
    if (bulletDots.length > 0) {
      const hasDot = bulletDots.some(
        (dot) =>
          dot.x < line.xMin &&
          line.xMin - dot.x <= 28 &&
          Math.abs(dot.y - (line.y + line.avgFontSize * 0.35)) <= Math.max(5, line.avgFontSize * 0.55)
      )
      if (hasDot) {
        line.hasVectorBullet = true
      }
    }
  }

  return pageLines
}

function estimateBodyFontSize(lines: VisualLine[]): number {
  const buckets = new Map<number, number>()
  for (const line of lines) {
    const bucket = Math.round(line.avgFontSize * 2) / 2
    const chars = line.pieces.reduce((s, p) => s + p.str.trim().length, 0)
    buckets.set(bucket, (buckets.get(bucket) || 0) + chars)
  }
  let body = 10.5
  let maxWeight = -1
  for (const [size, weight] of buckets.entries()) {
    if (weight > maxWeight) {
      maxWeight = weight
      body = size
    }
  }
  return body
}

function estimateNormalLineGap(lines: VisualLine[], bodyFontSize: number): number {
  const gaps: number[] = []
  for (let i = 1; i < lines.length; i++) {
    if (lines[i].page !== lines[i - 1].page) continue
    const gap = lines[i - 1].y - lines[i].y
    if (gap >= bodyFontSize * 0.9 && gap <= bodyFontSize * 2.5) {
      gaps.push(gap)
    }
  }
  if (gaps.length === 0) return bodyFontSize * 1.55
  gaps.sort((a, b) => a - b)
  return gaps[Math.floor(gaps.length * 0.45)]
}

// =========================================================
// Markdown Reconstruction with Rich Inline Formatting
// =========================================================
function reconstructMarkdown(
  allLines: VisualLine[],
  bodyFontSize: number,
  normalLineGap: number
): string {
  const output: string[] = []
  let hasH1 = false
  let inContactZone = false
  const contactParts: string[] = []
  let lastBlockKind: 'heading' | 'list' | 'paragraph' | 'row' | 'none' = 'none'

  const flushContactIfNeeded = () => {
    if (contactParts.length > 0) {
      output.push(contactParts.join(' | '))
      output.push('')
      contactParts.length = 0
    }
    inContactZone = false
  }

  // Estimate true left page margin (5th percentile, since headings sit at true margin while bullets are indented)
  const xMins = allLines.map((l) => Math.round(l.xMin))
  xMins.sort((a, b) => a - b)
  const baseLeftX = xMins[Math.floor(xMins.length * 0.08)] || 40

  for (let i = 0; i < allLines.length; i++) {
    const line = allLines[i]
    const prevLine = i > 0 ? allLines[i - 1] : null
    const yGap = prevLine && prevLine.page === line.page ? prevLine.y - line.y : Infinity

    const { plainText, richText, plainColumns, richColumns } = formatLine(line, false)
    const cleaned = plainText.trim()
    if (!cleaned) continue

    const normalizedKey = cleaned.replace(/[:：\s]+/g, '').toLowerCase()
    const normalizedEn = cleaned.replace(/[:：]+/g, '').trim().toLowerCase()

    // 1. Top H1 (Name)
    if (
      !hasH1 &&
      i <= 2 &&
      line.page === 1 &&
      cleaned.length <= 32 &&
      (line.maxFontSize >= bodyFontSize * 1.32 || (i === 0 && !CONTACT_HINT_RE.test(cleaned)))
    ) {
      hasH1 = true
      inContactZone = true
      output.push(`# ${stripBoldWrappers(cleaned)}`)
      output.push('')
      lastBlockKind = 'heading'
      continue
    }

    // 2. Section Heading (H2)
    const isKnownSection =
      SECTION_KEYWORDS.has(normalizedKey) || SECTION_KEYWORDS.has(normalizedEn)
    const isLargeHeading =
      line.avgFontSize >= bodyFontSize * 1.16 &&
      cleaned.length <= 24 &&
      !BULLET_CHARS.test(cleaned) &&
      !DATE_RANGE_RE.test(cleaned)
    const isColoredBoldHeading =
      Boolean(line.accentColor) &&
      line.boldRatio >= 0.7 &&
      cleaned.length <= 16 &&
      !DATE_RANGE_RE.test(cleaned) &&
      !CONTACT_HINT_RE.test(cleaned) &&
      !BULLET_CHARS.test(cleaned)

    if (isKnownSection || isLargeHeading || isColoredBoldHeading) {
      flushContactIfNeeded()
      if (output.length > 0 && output[output.length - 1] !== '') {
        output.push('')
      }
      output.push(`## ${cleaned.replace(/^#+\s*/, '')}`)
      output.push('')
      lastBlockKind = 'heading'
      continue
    }

    // 3. Contact lines right below H1 (before first H2)
    if (inContactZone && i <= 5 && line.page === 1) {
      const looksLikeContact =
        CONTACT_HINT_RE.test(cleaned) ||
        (cleaned.length <= 80 && line.avgFontSize <= bodyFontSize * 1.05 && plainColumns.length >= 2)
      if (looksLikeContact) {
        const items = richColumns
          .flatMap((col) => col.split(/\s*[|｜·•]\s*/))
          .map((s) => s.trim())
          .filter(Boolean)
        contactParts.push(...items)
        continue
      } else {
        flushContactIfNeeded()
      }
    }

    // 4. Three-column aligned row (`Left | Middle | Right`)
    if (plainColumns.length === 3 && !BULLET_CHARS.test(plainColumns[0]) && cleaned.length <= 110) {
      flushContactIfNeeded()
      if (output.length > 0 && output[output.length - 1] !== '') {
        output.push('')
      }
      const isHeadingRow =
        (line.boldRatio >= 0.45 && DATE_RANGE_RE.test(plainColumns[2])) ||
        line.avgFontSize >= bodyFontSize * 1.06
      const cols = isHeadingRow ? plainColumns : richColumns
      output.push(`${isHeadingRow ? '### ' : ''}${cols[0]} | ${cols[1]} | ${cols[2]}`)
      output.push('')
      lastBlockKind = 'row'
      continue
    }

    // 5. Two-column experience / education / project header (`Left | Date`)
    if (
      plainColumns.length === 2 &&
      !BULLET_CHARS.test(plainColumns[0]) &&
      cleaned.length <= 100 &&
      (DATE_RANGE_RE.test(plainColumns[1]) || line.boldRatio >= 0.55)
    ) {
      flushContactIfNeeded()
      if (output.length > 0 && output[output.length - 1] !== '') {
        output.push('')
      }
      const isHeadingRow = line.boldRatio >= 0.35 || DATE_RANGE_RE.test(plainColumns[1])
      const cols = isHeadingRow ? plainColumns : richColumns
      output.push(`${isHeadingRow ? '### ' : ''}${cols[0]} | ${cols[1]}`)
      output.push('')
      lastBlockKind = 'row'
      continue
    }

    // 6. Standalone bold subheading line (e.g. Company / Project name without right-aligned date)
    if (
      line.boldRatio >= 0.8 &&
      cleaned.length <= 55 &&
      !BULLET_CHARS.test(cleaned) &&
      !NUMBERED_PREFIX_RE.test(cleaned) &&
      !cleaned.includes('：') &&
      !cleaned.includes(':') &&
      !SENTENCE_END_RE.test(cleaned) &&
      yGap > normalLineGap * 1.15
    ) {
      flushContactIfNeeded()
      if (output.length > 0 && output[output.length - 1] !== '') {
        output.push('')
      }
      output.push(`### ${cleaned}`)
      output.push('')
      lastBlockKind = 'heading'
      continue
    }

    // 7. Bullet list item (handles inline bullet char, separate bullet glyph piece, AND vector bullet dots!)
    const firstPieceStr = line.pieces[0]?.str.trim() || ''
    const startsWithBullet =
      Boolean(line.hasVectorBullet) ||
      BULLET_CHARS.test(cleaned) ||
      PURE_BULLET_TOKEN.test(firstPieceStr)
    if (startsWithBullet) {
      flushContactIfNeeded()
      const bulletRich = formatLine(line, true).richText.trim()
      const stripped = bulletRich.replace(BULLET_CHARS, '').trim()
      if (stripped) {
        if (lastBlockKind !== 'list' && output.length > 0 && output[output.length - 1] !== '') {
          output.push('')
        }
        output.push(`- ${stripped}`)
        lastBlockKind = 'list'
      }
      continue
    }

    // 8. Numbered list item (`1.` / `1、` / `(1)`)
    const numMatch = cleaned.match(NUMBERED_PREFIX_RE)
    if (numMatch) {
      flushContactIfNeeded()
      const num = numMatch[1] || numMatch[2]
      const richStripped = richText.replace(/^(?:\*\*?)?(?:\d+[、.)）]|[(（]\d+[)）])\s*(?:\*\*?)?/, '').trim()
      if (lastBlockKind !== 'list' && output.length > 0 && output[output.length - 1] !== '') {
        output.push('')
      }
      output.push(`${num}. ${richStripped}`)
      lastBlockKind = 'list'
      continue
    }

    // 9. Smart line continuation merging (for wrapped bullet items & wrapped paragraphs!)
    flushContactIfNeeded()
    const isTightVerticalGap = yGap > 0 && yGap <= normalLineGap * 1.42
    const prevOut = output[output.length - 1] ?? ''
    const prevPlainEnd = prevLine ? formatLine(prevLine, false).plainText.trim() : ''

    if (lastBlockKind === 'list' && isTightVerticalGap && prevOut) {
      // If current line starts at similar or indented x relative to list text (not a new heading/key-value)
      const looksLikeNewKeyValue = /^\*\*[^*]+[：:]\*\*/.test(richText)
      if (!looksLikeNewKeyValue) {
        output[output.length - 1] = `${prevOut}${needsSpaceBetween(prevOut, richText) ? ' ' : ''}${richText}`
        continue
      }
    }

    if (lastBlockKind === 'paragraph' && isTightVerticalGap && prevOut) {
      const prevReachedRightEdge = prevLine
        ? prevLine.xMax >= prevLine.pageWidth * 0.72
        : false
      const prevDidNotEndSentence = !SENTENCE_END_RE.test(prevPlainEnd)
      const sameIndent = prevLine ? Math.abs(line.xMin - prevLine.xMin) <= 18 : true
      const looksLikeNewKeyValue = /^\*\*[^*]+[：:]\*\*/.test(richText)
      if ((prevReachedRightEdge || prevDidNotEndSentence) && sameIndent && !looksLikeNewKeyValue) {
        output[output.length - 1] = `${prevOut}${needsSpaceBetween(prevOut, richText) ? ' ' : ''}${richText}`
        continue
      }
    }

    // Detect label-value skill lines (e.g. **前端框架**：React / Vue) -> render cleanly as list if indented or compact
    const isIndentedUnderSection =
      line.xMin > baseLeftX + 10 &&
      (lastBlockKind === 'list' || lastBlockKind === 'row') &&
      cleaned.length > 8

    if (isIndentedUnderSection && /^\*\*[^*]+[：:]\*\*/.test(richText)) {
      if (lastBlockKind !== 'list' && output.length > 0 && output[output.length - 1] !== '') {
        output.push('')
      }
      output.push(`- ${richText}`)
      lastBlockKind = 'list'
      continue
    }

    if (output.length > 0 && output[output.length - 1] !== '') {
      output.push('')
    }
    output.push(richText)
    lastBlockKind = 'paragraph'
  }

  flushContactIfNeeded()
  return output.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n'
}

// =========================================================
// Line Formatting Helpers (Bold / Italic / Links / Columns)
// =========================================================
function formatLine(
  line: VisualLine,
  skipLeadingBulletPiece: boolean
): {
  plainText: string
  richText: string
  plainColumns: string[]
  richColumns: string[]
} {
  let pieces = line.pieces
  if (skipLeadingBulletPiece && pieces.length > 1 && PURE_BULLET_TOKEN.test(pieces[0].str.trim())) {
    pieces = pieces.slice(1)
  }
  if (pieces.length === 0) {
    return { plainText: '', richText: '', plainColumns: [], richColumns: [] }
  }

  const largeGapThreshold = Math.max(26, line.avgFontSize * 2.4)
  const segments: RawTextPiece[][] = [[pieces[0]]]
  for (let i = 1; i < pieces.length; i++) {
    const prev = pieces[i - 1]
    const curr = pieces[i]
    const gap = curr.x - (prev.x + prev.width)
    if (gap >= largeGapThreshold) {
      segments.push([curr])
    } else {
      segments[segments.length - 1].push(curr)
    }
  }

  const plainColumns = segments.map((s) => joinPiecesPlain(s).trim()).filter(Boolean)
  const richColumns = segments.map((s) => joinPiecesRich(s).trim()).filter(Boolean)

  return {
    plainText: joinPiecesPlain(pieces).trim(),
    richText: joinPiecesRich(pieces).trim(),
    plainColumns,
    richColumns,
  }
}

function joinPiecesPlain(pieces: RawTextPiece[]): string {
  let out = ''
  for (let i = 0; i < pieces.length; i++) {
    const curr = pieces[i]
    if (i > 0) {
      const prev = pieces[i - 1]
      const gap = curr.x - (prev.x + prev.width)
      if (gap > Math.max(4, curr.fontSize * 0.32) && !out.endsWith(' ') && !curr.str.startsWith(' ')) {
        out += ' '
      }
    }
    out += curr.str
  }
  return out.replace(/[ \t]{2,}/g, ' ')
}

function joinPiecesRich(pieces: RawTextPiece[]): string {
  // Group contiguous pieces with identical inline style (bold/italic/link) so we don't emit **a****b**
  interface StyledRun {
    text: string
    isBold: boolean
    isItalic: boolean
    linkUrl?: string
  }

  const runs: StyledRun[] = []
  for (let i = 0; i < pieces.length; i++) {
    const curr = pieces[i]
    let sep = ''
    if (i > 0) {
      const prev = pieces[i - 1]
      const gap = curr.x - (prev.x + prev.width)
      if (gap > Math.max(4, curr.fontSize * 0.32) && !prev.str.endsWith(' ') && !curr.str.startsWith(' ')) {
        sep = ' '
      }
    }

    const last = runs[runs.length - 1]
    if (
      last &&
      last.isBold === curr.isBold &&
      last.isItalic === curr.isItalic &&
      last.linkUrl === curr.linkUrl
    ) {
      last.text += sep + curr.str
    } else {
      if (sep && last) {
        last.text += sep
      }
      runs.push({
        text: curr.str,
        isBold: curr.isBold,
        isItalic: curr.isItalic,
        linkUrl: curr.linkUrl,
      })
    }
  }

  return runs
    .map((run) => {
      const raw = run.text.replace(/[ \t]{2,}/g, ' ')
      const leading = raw.match(/^\s*/)?.[0] || ''
      const trailing = raw.match(/\s*$/)?.[0] || ''
      const core = raw.trim()
      if (!core) return raw

      let formatted = core
      if (run.linkUrl) {
        formatted = `[${core}](${run.linkUrl})`
      }
      if (run.isBold && run.isItalic) {
        formatted = `***${formatted}***`
      } else if (run.isBold) {
        formatted = `**${formatted}**`
      } else if (run.isItalic) {
        formatted = `*${formatted}*`
      }
      return leading + formatted + trailing
    })
    .join('')
}

function stripBoldWrappers(text: string): string {
  return text.replace(/^\*\*|\*\*$/g, '').trim()
}

function needsSpaceBetween(a: string, b: string): boolean {
  if (!a || !b) return false
  const lastChar = a[a.length - 1]
  const firstChar = b[0]
  return /[A-Za-z0-9]/.test(lastChar) && /[A-Za-z0-9]/.test(firstChar)
}
