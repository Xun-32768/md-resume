import * as pdfjsLib from 'pdfjs-dist'
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl

export interface ParsedPdfResume {
  markdown: string
  summary: {
    boldCount: number
    bulletCount: number
    linkCount: number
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
  isSymbolFont: boolean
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
  hasVectorBullet: boolean
}

interface LinkBox {
  x1: number
  y1: number
  x2: number
  y2: number
  url: string
}

interface FauxBoldSpan {
  x: number
  y: number
}

interface BulletDot {
  x: number
  y: number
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
  '技能/证书',
  '技能与证书',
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

// Standard bullets + Unicode geometric bullets + Private Use Area glyphs (Wingdings/Symbol/icon fonts)
const BULLET_PREFIX_RE =
  /^(?:[•·▪▫●○■□◆◇➢➤▸▹►▶❖✦✧‣⁃◦–—\-*]|[\uE000-\uF8FF])\s*/
const PURE_BULLET_TOKEN_RE =
  /^(?:[•·▪▫●○■□◆◇➢➤▸▹►▶❖✦✧‣⁃◦\-–—*]|[\uE000-\uF8FF])$/
const NUMBERED_PREFIX_RE = /^(?:(\d+)[、.)）]|[(（](\d+)[)）])\s*(.+)$/
const DATE_RANGE_RE =
  /(19|20)\d{2}\s*[./年-]\s*\d{1,2}\s*(月)?(\s*[-~至–—到]+\s*((19|20)\d{2}\s*[./年-]\s*\d{1,2}\s*(月)?|至今|现在|present|now))?/i
const CONTACT_HINT_RE =
  /(@|\b1[3-9]\d[\d-\s]{7,11}\b|电话|手机|邮箱|微信|求职意向|意向岗位|github\.com|gitee\.com|linkedin|现居|城市|籍贯|年龄|学历|男|女|\d{2}岁)/i
const SENTENCE_END_RE = /[。！？.!?；;]$/
// Chinese resume bullet lead-in like "项目背景：..." or "负责“竹炭产品”市场调研：..."
const LABEL_COLON_RE = /^([\u4e00-\u9fa5A-Za-z0-9/（）()“”‘’""&·\s]{2,22})[：:](?!\/\/)\s*(.+)$/
// Excluded standalone labels that are usually header/education metadata, not experience bullets
const META_LABEL_RE =
  /^(求职意向|意向岗位|求职方向|主修课程|核心课程|专业课程|GPA|绩点|电话|手机|邮箱|地址|现居|籍贯|政治面貌|出生年月|学历|学校|专业|姓名|性别)$/i

/**
 * Parse a local PDF file in the browser into clean Markdown,
 * focusing accurately on bold text, bullet points, headings, links, and multi-column rows.
 * Does NOT extract or modify personal photos.
 */
export async function parsePdfResume(file: File): Promise<ParsedPdfResume> {
  const arrayBuffer = await file.arrayBuffer()
  const loadingTask = pdfjsLib.getDocument({
    data: arrayBuffer,
    fontExtraProperties: true,
  })
  const pdf = await loadingTask.promise

  const allLines: VisualLine[] = []
  let linkCount = 0

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    const page = await pdf.getPage(pageNum)
    const viewport = page.getViewport({ scale: 1 })
    const pageWidth = viewport.width || 595

    const [textContent, annotations, opList] = await Promise.all([
      page.getTextContent(),
      page.getAnnotations().catch(() => []),
      page.getOperatorList().catch(() => null),
    ])

    // 1. Extract clickable link annotations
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

    // 2. Analyze operator list strictly for faux-bold (Tr=2) and vector bullet dots
    const opInfo = opList
      ? analyzeOperatorList(opList)
      : { fauxBoldSpans: [] as FauxBoldSpan[], bulletDots: [] as BulletDot[] }

    // 3. Inspect loaded font metadata for bold/italic/serif/symbol detection
    const fontMetaCache = new Map<
      string,
      { isBold: boolean; isItalic: boolean; isSerif: boolean; isSymbolFont: boolean }
    >()
    const stylesMap = (textContent.styles || {}) as Record<
      string,
      { fontFamily?: string; ascent?: number; descent?: number }
    >

    const getFontMeta = (fontName: string) => {
      const cached = fontMetaCache.get(fontName)
      if (cached) return cached

      let combinedName = fontName
      const styleEntry = stylesMap[fontName]
      if (styleEntry?.fontFamily) {
        combinedName += ' ' + styleEntry.fontFamily
      }

      let isBold = false
      let isItalic = false
      let isSerifFromFont = false
      let isSymbolFromFont = false

      try {
        if (page.commonObjs.has(fontName)) {
          const fontObj = page.commonObjs.get(fontName) as
            | {
                name?: string
                loadedName?: string
                bold?: boolean
                black?: boolean
                italic?: boolean
                isSerifFont?: boolean
                isSymbolicFont?: boolean
                data?: Uint8Array
                cssFontInfo?: { fontFamily?: string; fontWeight?: string | number; italicAngle?: number }
              }
            | undefined
          if (fontObj) {
            if (fontObj.name) combinedName += ' ' + fontObj.name
            if (fontObj.cssFontInfo?.fontFamily) combinedName += ' ' + fontObj.cssFontInfo.fontFamily
            if (fontObj.bold || fontObj.black) isBold = true
            if (fontObj.italic || (fontObj.cssFontInfo?.italicAngle && fontObj.cssFontInfo.italicAngle !== 0)) {
              isItalic = true
            }
            if (fontObj.isSerifFont) isSerifFromFont = true
            if (fontObj.isSymbolicFont) isSymbolFromFont = true

            const fw = fontObj.cssFontInfo?.fontWeight
            if (fw !== undefined) {
              const numWeight = Number(fw)
              if ((!Number.isNaN(numWeight) && numWeight >= 550) || /bold|heavy|black|semibold|demi/i.test(String(fw))) {
                isBold = true
              }
            }

            // Inspect embedded OpenType/TrueType binary OS/2 usWeightClass & head macStyle
            if (fontObj.data && fontObj.data.byteLength >= 32) {
              const sfnt = inspectSfntFontWeight(fontObj.data)
              if (sfnt.isBold) isBold = true
              if (sfnt.isItalic) isItalic = true
            }
          }
        }
      } catch {
        // ignore commonObjs access failures
      }

      const lower = combinedName.toLowerCase()
      if (
        /(bold|semibold|demibold|demi|heavy|black|extrabold|ultrabold|simhei|heiti|stheit|msyhbd|msyh-bold|simsunb|simsun,bold|pingfangsc-semibold|pingfangsc-medium|noto.*-b|sourcehan.*-b|w6|w7|w8|w9|\bbd\b|_b\b|-b\b|,b\b|600|700|800|900)/i.test(
          lower
        )
      ) {
        isBold = true
      }
      if (/(italic|oblique|\bit\b|_i\b|-i\b)/i.test(lower)) {
        isItalic = true
      }
      const isSymbolFont =
        isSymbolFromFont || /(symbol|wingding|webding|dingbat|zapfdingbats|fontawesome|iconfont)/i.test(lower)
      const isSerif =
        isSerifFromFont || /(serif|song|simsun|stsong|fangsong|ming|georgia|times|cambria|kaiti)/i.test(lower)

      const meta = { isBold, isItalic, isSerif, isSymbolFont }
      fontMetaCache.set(fontName, meta)
      return meta
    }

    // 4. Extract raw text pieces
    const rawPieces: RawTextPiece[] = []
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

      // Check faux bold from PDF Text Rendering Mode (Tr=2 Fill+Stroke)
      const hasFauxBold = opInfo.fauxBoldSpans.some(
        (span) =>
          Math.abs(span.y - y) <= Math.max(4, fontSize * 0.5) &&
          Math.abs(span.x - x) <= Math.max(12, width + 12)
      )

      // Match clickable link box
      const cx = x + width / 2
      const cy = y + height * 0.35
      let linkUrl: string | undefined
      for (const box of linkBoxes) {
        if (cx >= box.x1 - 2 && cx <= box.x2 + 2 && cy >= box.y1 - 3 && cy <= box.y2 + 3) {
          linkUrl = box.url
          linkCount++
          break
        }
      }

      rawPieces.push({
        str,
        x,
        y,
        width,
        height,
        fontSize,
        fontName,
        isBold: meta.isBold || hasFauxBold,
        isItalic: meta.isItalic,
        isSerif: meta.isSerif,
        isSymbolFont: meta.isSymbolFont,
        linkUrl,
      })
    }

    // 5. Detect & deduplicate double-strike faux bold (Word/WPS draws SimSun bold twice with ~0.3pt offset!)
    const pieces = mergeDoubleStrikeBold(rawPieces)

    // 6. Infer font-contrast bold: when body is predominantly Serif (e.g. SimSun) and inline runs switch to Sans (e.g. SimHei/YaHei)
    applyFontContrastBold(pieces)

    // 7. Split 2-column sidebar PDF if present, then group into visual lines
    const orderedGroups = splitTwoColumnIfDetected(pieces, pageWidth)
    for (const groupPieces of orderedGroups) {
      const groupLines = buildVisualLines(groupPieces, pageNum, pageWidth, opInfo.bulletDots)
      allLines.push(...groupLines)
    }
  }

  if (allLines.length === 0) {
    throw new Error('未能从该 PDF 中提取到文字内容（可能是纯图片或扫描件 PDF）。')
  }

  const bodyFontSize = estimateBodyFontSize(allLines)
  const normalLineGap = estimateNormalLineGap(allLines, bodyFontSize)
  const markdown = reconstructMarkdown(allLines, bodyFontSize, normalLineGap)

  const boldCount = (markdown.match(/\*\*[^*\n]+\*\*/g) || []).length
  const bulletCount = (markdown.match(/^(?:- |\d+\. )/gm) || []).length

  return {
    markdown,
    summary: {
      boldCount,
      bulletCount,
      linkCount,
    },
  }
}

export async function parsePdfToMarkdown(file: File): Promise<string> {
  const result = await parsePdfResume(file)
  return result.markdown
}

// =========================================================
// Operator List Analysis: Faux Bold (Tr=2) + Vector Bullet Dots
// =========================================================
function analyzeOperatorList(opList: { fnArray: number[]; argsArray: unknown[][] }): {
  fauxBoldSpans: FauxBoldSpan[]
  bulletDots: BulletDot[]
} {
  const OPS = pdfjsLib.OPS
  const fauxBoldSpans: FauxBoldSpan[] = []
  const bulletDots: BulletDot[] = []

  const ctmStack: number[][] = []
  let ctm = [1, 0, 0, 1, 0, 0]
  let textRenderingMode = 0
  let textMatrixX = 0
  let textMatrixY = 0
  let textLineX = 0
  let textLineY = 0
  let leading = 0

  const multiplyCtm = (m1: number[], m2: number[]): number[] => [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ]

  const toWorld = (px: number, py: number) => ({
    x: ctm[0] * px + ctm[2] * py + ctm[4],
    y: ctm[1] * px + ctm[3] * py + ctm[5],
  })

  const maybeAddBulletBox = (minX: number, minY: number, maxX: number, maxY: number) => {
    const p1 = toWorld(minX, minY)
    const p2 = toWorld(maxX, maxY)
    const bw = Math.abs(p2.x - p1.x)
    const bh = Math.abs(p2.y - p1.y)
    // Bullet dots/squares are typically 1.5pt–9.5pt wide & tall and roughly square
    if (bw >= 1.2 && bw <= 9.5 && bh >= 1.2 && bh <= 9.5) {
      const ratio = bw / bh
      if (ratio >= 0.45 && ratio <= 2.2) {
        bulletDots.push({ x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 })
      }
    }
  }

  for (let i = 0; i < opList.fnArray.length; i++) {
    const fn = opList.fnArray[i]
    const args = opList.argsArray[i] || []

    if (fn === OPS.save) {
      ctmStack.push([...ctm])
    } else if (fn === OPS.restore) {
      if (ctmStack.length > 0) ctm = ctmStack.pop()!
    } else if (fn === OPS.transform && args.length >= 6) {
      ctm = multiplyCtm(ctm, args.slice(0, 6).map(Number))
    } else if (fn === OPS.setTextRenderingMode && args.length >= 1) {
      textRenderingMode = Number(args[0]) || 0
    } else if (fn === OPS.beginText) {
      textMatrixX = 0
      textMatrixY = 0
      textLineX = 0
      textLineY = 0
    } else if (fn === OPS.setTextMatrix && args.length >= 6) {
      textMatrixX = Number(args[4]) || 0
      textMatrixY = Number(args[5]) || 0
      textLineX = textMatrixX
      textLineY = textMatrixY
    } else if (fn === OPS.moveText && args.length >= 2) {
      textLineX += Number(args[0]) || 0
      textLineY += Number(args[1]) || 0
      textMatrixX = textLineX
      textMatrixY = textLineY
    } else if (fn === OPS.setLeadingMoveText && args.length >= 2) {
      leading = -(Number(args[1]) || 0)
      textLineX += Number(args[0]) || 0
      textLineY += Number(args[1]) || 0
      textMatrixX = textLineX
      textMatrixY = textLineY
    } else if (fn === OPS.setLeading && args.length >= 1) {
      leading = Number(args[0]) || 0
    } else if (fn === OPS.nextLine) {
      textLineY -= leading
      textMatrixX = textLineX
      textMatrixY = textLineY
    } else if (
      fn === OPS.showText ||
      fn === OPS.showSpacedText ||
      fn === OPS.nextLineShowText ||
      fn === OPS.nextLineSetSpacingShowText
    ) {
      // PDF Tr=2 (Fill + Stroke) is the standard way Word/WPS/Chrome simulate bold for CJK fonts
      if (textRenderingMode === 2 || textRenderingMode === 1) {
        const w = toWorld(textMatrixX, textMatrixY)
        fauxBoldSpans.push({ x: w.x, y: w.y })
      }
    } else if (fn === OPS.constructPath) {
      // pdfjs-dist v5: args = [op, [Float32Array], minMax = [minX, minY, maxX, maxY]]
      const minMax = args[2] as ArrayLike<number> | undefined
      if (minMax && minMax.length >= 4) {
        maybeAddBulletBox(minMax[0], minMax[1], minMax[2], minMax[3])
      }
    } else if (fn === OPS.rectangle && args.length >= 4) {
      const rx = Number(args[0])
      const ry = Number(args[1])
      const rw = Number(args[2])
      const rh = Number(args[3])
      if (Number.isFinite(rx) && Number.isFinite(ry) && Number.isFinite(rw) && Number.isFinite(rh)) {
        maybeAddBulletBox(
          Math.min(rx, rx + rw),
          Math.min(ry, ry + rh),
          Math.max(rx, rx + rw),
          Math.max(ry, ry + rh)
        )
      }
    }
  }

  return { fauxBoldSpans, bulletDots }
}

// =========================================================
// Faux Bold Detection Helpers
// =========================================================
function mergeDoubleStrikeBold(pieces: RawTextPiece[]): RawTextPiece[] {
  const result: RawTextPiece[] = []
  for (const curr of pieces) {
    const currTrim = curr.str.trim()
    let matchedDup = false
    for (let i = result.length - 1; i >= Math.max(0, result.length - 8); i--) {
      const prev = result[i]
      if (
        prev.str.trim() === currTrim &&
        Math.abs(prev.x - curr.x) <= 1.6 &&
        Math.abs(prev.y - curr.y) <= 1.6
      ) {
        prev.isBold = true
        matchedDup = true
        break
      }
    }
    if (!matchedDup) {
      result.push(curr)
    }
  }
  return result
}

function applyFontContrastBold(pieces: RawTextPiece[]): void {
  // Count serif vs non-serif characters on the page
  let serifChars = 0
  let sansChars = 0
  for (const p of pieces) {
    if (p.isSymbolFont) continue
    const len = p.str.trim().length
    if (p.isSerif) serifChars += len
    else sansChars += len
  }

  // If the resume body is overwhelmingly serif (e.g. SimSun 宋体) and <30% is non-serif (e.g. SimHei 黑体),
  // those contrasting sans-serif runs are visually bold headings/labels in Chinese resumes.
  const total = serifChars + sansChars
  if (total > 60 && serifChars / total >= 0.72 && sansChars / total >= 0.02 && sansChars / total <= 0.28) {
    for (const p of pieces) {
      if (!p.isSerif && !p.isSymbolFont && /[\u4e00-\u9fa5]/.test(p.str)) {
        p.isBold = true
      }
    }
  }
}

// =========================================================
// Two-Column Sidebar Detection & Visual Line Grouping
// =========================================================
function splitTwoColumnIfDetected(pieces: RawTextPiece[], pageWidth: number): RawTextPiece[][] {
  if (pieces.length < 30) return [pieces]

  // A true 2-column sidebar layout must have a clean >=20pt-wide empty vertical corridor
  // where almost NO characters overlap [gx - 10, gx + 10].
  const halfGutter = 10
  const minGutterX = pageWidth * 0.25
  const maxGutterX = pageWidth * 0.44
  let bestGutterX = -1
  let minOverlaps = Infinity

  for (let gx = minGutterX; gx <= maxGutterX; gx += 6) {
    let overlaps = 0
    let leftCount = 0
    let rightCount = 0
    for (const p of pieces) {
      const x1 = p.x
      const x2 = p.x + p.width
      // Proper interval overlap check: piece touches the vertical corridor [gx - halfGutter, gx + halfGutter]
      if (x1 < gx + halfGutter && x2 > gx - halfGutter) {
        overlaps++
      } else if (x2 <= gx - halfGutter) {
        leftCount++
      } else {
        rightCount++
      }
    }
    if (leftCount >= 12 && rightCount >= 18 && overlaps < minOverlaps) {
      minOverlaps = overlaps
      bestGutterX = gx
    }
  }

  // Strictly require an essentially empty vertical corridor (<= 2% overlapping pieces, e.g. only top full-width header)
  if (bestGutterX > 0 && minOverlaps <= Math.max(2, Math.floor(pieces.length * 0.02))) {
    const leftPieces: RawTextPiece[] = []
    const rightPieces: RawTextPiece[] = []
    const topFullWidthPieces: RawTextPiece[] = []

    const maxY = Math.max(...pieces.map((p) => p.y))
    for (const p of pieces) {
      const overlaps = p.x < bestGutterX + halfGutter && p.x + p.width > bestGutterX - halfGutter
      if (overlaps && p.y > maxY - 120) {
        topFullWidthPieces.push(p)
      } else if (p.x + p.width / 2 <= bestGutterX) {
        leftPieces.push(p)
      } else {
        rightPieces.push(p)
      }
    }

    if (leftPieces.length < 10 || rightPieces.length < 15) return [pieces]

    const leftMinY = Math.min(...leftPieces.map((p) => p.y))
    const leftMaxY = Math.max(...leftPieces.map((p) => p.y))
    const rightMinY = Math.min(...rightPieces.map((p) => p.y))
    const rightMaxY = Math.max(...rightPieces.map((p) => p.y))
    const overlap = Math.min(leftMaxY, rightMaxY) - Math.max(leftMinY, rightMinY)

    if (overlap > 220) {
      const groups: RawTextPiece[][] = []
      if (topFullWidthPieces.length > 0) groups.push(topFullWidthPieces)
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

/**
 * Inspect OpenType / TrueType binary SFNT font tables (`OS/2` usWeightClass and `head` macStyle)
 * to reliably detect bold/semibold/italic even when Chrome/Word strips weight suffixes from font names.
 */
function inspectSfntFontWeight(data: Uint8Array): { isBold: boolean; isItalic: boolean } {
  let isBold = false
  let isItalic = false
  try {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
    if (view.byteLength < 12) return { isBold, isItalic }
    const numTables = view.getUint16(4, false)
    if (numTables === 0 || numTables > 100 || 12 + numTables * 16 > view.byteLength) {
      return { isBold, isItalic }
    }
    for (let i = 0; i < numTables; i++) {
      const recordOffset = 12 + i * 16
      const tag = String.fromCharCode(
        view.getUint8(recordOffset),
        view.getUint8(recordOffset + 1),
        view.getUint8(recordOffset + 2),
        view.getUint8(recordOffset + 3)
      )
      const offset = view.getUint32(recordOffset + 8, false)
      const length = view.getUint32(recordOffset + 12, false)
      if (offset + length > view.byteLength) continue

      if (tag === 'OS/2' && length >= 64) {
        const usWeightClass = view.getUint16(offset + 4, false)
        const fsSelection = view.getUint16(offset + 62, false)
        if (usWeightClass >= 550 || (fsSelection & 0x20) !== 0) {
          isBold = true
        }
        if ((fsSelection & 0x01) !== 0) {
          isItalic = true
        }
      } else if (tag === 'head' && length >= 46) {
        const macStyle = view.getUint16(offset + 44, false)
        if ((macStyle & 0x01) !== 0) isBold = true
        if ((macStyle & 0x02) !== 0) isItalic = true
      }
    }
  } catch {
    // ignore malformed font bytes
  }
  return { isBold, isItalic }
}

function buildVisualLines(
  pieces: RawTextPiece[],
  pageNum: number,
  pageWidth: number,
  bulletDots: BulletDot[]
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
        hasVectorBullet: false,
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
    }
    const denom = totalChars || 1
    line.avgFontSize = weightedFont / denom
    line.boldRatio = boldChars / denom

    // Check if a small vector bullet dot sits to the left of this line
    if (bulletDots.length > 0) {
      const lineMidY = line.y + line.avgFontSize * 0.35
      line.hasVectorBullet = bulletDots.some(
        (dot) =>
          dot.x < line.xMin + 2 &&
          line.xMin - dot.x <= 32 &&
          Math.abs(dot.y - lineMidY) <= Math.max(5.5, line.avgFontSize * 0.65)
      )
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
// Markdown Reconstruction (Bold + Bullets + Clean Layout)
// =========================================================
function reconstructMarkdown(
  allLines: VisualLine[],
  bodyFontSize: number,
  normalLineGap: number
): string {
  const output: string[] = []
  let hasH1 = false
  let inContactZone = false
  let inBodySection = false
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
      !BULLET_PREFIX_RE.test(cleaned) &&
      !DATE_RANGE_RE.test(cleaned)

    if (isKnownSection || isLargeHeading) {
      flushContactIfNeeded()
      inBodySection = true
      if (output.length > 0 && output[output.length - 1] !== '') {
        output.push('')
      }
      output.push(`## ${cleaned.replace(/^#+\s*/, '')}`)
      output.push('')
      lastBlockKind = 'heading'
      continue
    }

    // 3. Contact lines directly below H1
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
    if (plainColumns.length === 3 && !BULLET_PREFIX_RE.test(plainColumns[0]) && cleaned.length <= 110) {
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
      !BULLET_PREFIX_RE.test(plainColumns[0]) &&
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

    // 6. Explicit bullet item: vector bullet dot, Unicode/PUA bullet char, or Symbol/Wingdings leading glyph
    const firstPiece = line.pieces[0]
    const firstPieceStr = firstPiece?.str.trim() || ''
    const isSymbolBulletPiece =
      Boolean(firstPiece?.isSymbolFont) && firstPieceStr.length <= 2 && line.pieces.length > 1
    const startsWithExplicitBullet =
      line.hasVectorBullet ||
      isSymbolBulletPiece ||
      BULLET_PREFIX_RE.test(cleaned) ||
      PURE_BULLET_TOKEN_RE.test(firstPieceStr)

    if (startsWithExplicitBullet) {
      flushContactIfNeeded()
      const bulletRich = formatLine(line, true).richText.trim()
      const stripped = bulletRich.replace(BULLET_PREFIX_RE, '').trim()
      if (stripped) {
        if (lastBlockKind !== 'list' && output.length > 0 && output[output.length - 1] !== '') {
          output.push('')
        }
        output.push(`- ${ensureLeadInBoldIfFormatted(stripped, line)}`)
        lastBlockKind = 'list'
      }
      continue
    }

    // 7. Numbered list item (`1.` / `1、` / `(1)`)
    const numMatch = cleaned.match(NUMBERED_PREFIX_RE)
    if (numMatch) {
      flushContactIfNeeded()
      const num = numMatch[1] || numMatch[2]
      const richStripped = richText
        .replace(/^(?:\*\*?)?(?:\d+[、.)）]|[(（]\d+[)）])\s*(?:\*\*?)?/, '')
        .trim()
      if (lastBlockKind !== 'list' && output.length > 0 && output[output.length - 1] !== '') {
        output.push('')
      }
      output.push(`${num}. ${richStripped}`)
      lastBlockKind = 'list'
      continue
    }

    // 8. Implicit Chinese resume bullet point: `短标题：具体工作/成果描述` inside body sections
    // (Catches PDFs where bullet dots were omitted or drawn as unsupported graphics)
    const labelMatch = cleaned.match(LABEL_COLON_RE)
    const labelPrefix = labelMatch?.[1]?.trim() || ''
    const isResumeBulletLeadIn =
      inBodySection &&
      Boolean(labelMatch) &&
      !META_LABEL_RE.test(labelPrefix) &&
      (labelMatch?.[2]?.trim().length || 0) >= 6

    if (isResumeBulletLeadIn) {
      flushContactIfNeeded()
      if (lastBlockKind !== 'list' && output.length > 0 && output[output.length - 1] !== '') {
        output.push('')
      }
      output.push(`- ${ensureLeadInBoldIfFormatted(richText, line)}`)
      lastBlockKind = 'list'
      continue
    }

    // 9. Standalone bold company/organization sub-header line (never merge into previous bullet!)
    const isBoldOrgLine =
      line.boldRatio >= 0.65 &&
      cleaned.length <= 55 &&
      !SENTENCE_END_RE.test(cleaned) &&
      !cleaned.includes('：') &&
      !cleaned.includes(':')

    if (isBoldOrgLine) {
      flushContactIfNeeded()
      if (output.length > 0 && output[output.length - 1] !== '') {
        output.push('')
      }
      output.push(richText)
      output.push('')
      lastBlockKind = 'heading'
      continue
    }

    // 10. Check if next line is a `###` role/date header -> current short line is likely Company/Org name!
    const nextLine = i + 1 < allLines.length ? allLines[i + 1] : null
    const nextHasDateRow = nextLine
      ? (() => {
          const nf = formatLine(nextLine, false)
          return nf.plainColumns.length >= 2 && DATE_RANGE_RE.test(nf.plainColumns[nf.plainColumns.length - 1])
        })()
      : false

    if (
      nextHasDateRow &&
      cleaned.length <= 45 &&
      !SENTENCE_END_RE.test(cleaned) &&
      !cleaned.includes('：')
    ) {
      flushContactIfNeeded()
      if (output.length > 0 && output[output.length - 1] !== '') {
        output.push('')
      }
      output.push(line.boldRatio >= 0.4 ? richText : `**${stripBoldWrappers(cleaned)}**`)
      output.push('')
      lastBlockKind = 'heading'
      continue
    }

    // 11. Safe line continuation merging (ONLY merge genuine wrapped lines!)
    flushContactIfNeeded()
    const isTightVerticalGap = yGap > 0 && yGap <= normalLineGap * 1.4
    const prevOut = output[output.length - 1] ?? ''
    const prevPlainEnd = prevLine ? formatLine(prevLine, false).plainText.trim() : ''
    const prevEndedSentence = SENTENCE_END_RE.test(prevPlainEnd)

    if (lastBlockKind === 'list' && isTightVerticalGap && prevOut && !prevEndedSentence) {
      output[output.length - 1] = `${prevOut}${needsSpaceBetween(prevOut, richText) ? ' ' : ''}${richText}`
      continue
    }

    // If a bullet wrapped right after a full-width line ending with `。` and next line has no bullet/label & same indent, merge it
    if (
      lastBlockKind === 'list' &&
      isTightVerticalGap &&
      prevOut &&
      prevLine &&
      Math.abs(line.xMin - prevLine.xMin) <= 6 &&
      prevLine.xMax >= prevLine.pageWidth * 0.8
    ) {
      output[output.length - 1] = `${prevOut}${needsSpaceBetween(prevOut, richText) ? ' ' : ''}${richText}`
      continue
    }

    if (
      lastBlockKind === 'paragraph' &&
      isTightVerticalGap &&
      prevOut &&
      !prevEndedSentence &&
      prevLine &&
      Math.abs(line.xMin - prevLine.xMin) <= 18
    ) {
      output[output.length - 1] = `${prevOut}${needsSpaceBetween(prevOut, richText) ? ' ' : ''}${richText}`
      continue
    }

    // Indented standalone line directly under a list/row (when bullet dot was completely absent)
    const isIndentedBulletFallback =
      inBodySection &&
      line.xMin >= baseLeftX + 10 &&
      line.xMin <= baseLeftX + 36 &&
      (lastBlockKind === 'list' || lastBlockKind === 'row') &&
      cleaned.length >= 10

    if (isIndentedBulletFallback) {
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

/**
 * If a bullet starts with `短标题：正文` and the PDF bold detection didn't catch the lead-in bold
 * (e.g. non-standard embedded CJK subset font), preserve existing bold if present or bold the short lead-in cleanly.
 */
function ensureLeadInBoldIfFormatted(richText: string, line: VisualLine): string {
  // Already has bold markup inside this line -> trust the exact PDF bold spans!
  if (richText.includes('**')) return richText
  // If the whole line wasn't detected as bold anywhere, bold a clean Chinese/English resume bullet lead-in (`标题：`)
  if (line.boldRatio === 0) {
    const m = richText.match(/^([\u4e00-\u9fa5A-Za-z0-9/（）()“”‘’""&·\s]{2,22})([：:])(?!\/\/)\s*(.+)$/)
    if (m && !META_LABEL_RE.test(m[1].trim())) {
      return `**${m[1].trim()}**${m[2]}${m[3]}`
    }
  }
  return richText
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
  if (skipLeadingBulletPiece && pieces.length > 1) {
    const firstStr = pieces[0].str.trim()
    if (PURE_BULLET_TOKEN_RE.test(firstStr) || (pieces[0].isSymbolFont && firstStr.length <= 2)) {
      pieces = pieces.slice(1)
    }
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
