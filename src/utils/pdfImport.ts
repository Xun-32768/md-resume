import * as pdfjsLib from 'pdfjs-dist'
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl

interface RawTextPiece {
  str: string
  x: number
  y: number
  width: number
  fontSize: number
}

interface VisualLine {
  y: number
  page: number
  pieces: RawTextPiece[]
  avgFontSize: number
  maxFontSize: number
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
  '教育背景',
  '教育经历',
  '专业技能',
  '个人技能',
  '技能特长',
  '核心能力',
  '技术栈',
  '荣誉奖项',
  '获奖情况',
  '证书与奖项',
  '开源项目',
  '作品集',
  '语言能力',
  '兴趣爱好',
  'summary',
  'profile',
  'about',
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
])

const BULLET_PREFIX_RE = /^[•·▪▫●○■□◆◇➢➤▸▹–—\-*]\s+/
const DATE_RANGE_RE =
  /(19|20)\d{2}\s*[./年-]\s*\d{1,2}\s*(月)?\s*([-~至–—到]+\s*((19|20)\d{2}\s*[./年-]\s*\d{1,2}\s*(月)?|至今|现在|present|now))?/i

/**
 * Parse a local PDF file in the browser and convert its text layout into structured Resume Markdown.
 */
export async function parsePdfToMarkdown(file: File): Promise<string> {
  const arrayBuffer = await file.arrayBuffer()
  const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer })
  const pdf = await loadingTask.promise

  const allLines: VisualLine[] = []

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    const page = await pdf.getPage(pageNum)
    const textContent = await page.getTextContent()

    const pieces: RawTextPiece[] = []
    for (const item of textContent.items) {
      if (!('str' in item)) continue
      const str = item.str
      if (!str || !str.trim()) continue
      const transform = item.transform as number[]
      const fontSize = Math.max(6, Math.hypot(transform[0] || 0, transform[1] || 0))
      pieces.push({
        str,
        x: transform[4] || 0,
        y: transform[5] || 0,
        width: item.width || 0,
        fontSize,
      })
    }

    // Sort top-to-bottom (y descending), then left-to-right (x ascending)
    pieces.sort((a, b) => {
      const dy = b.y - a.y
      if (Math.abs(dy) > Math.max(3, Math.min(a.fontSize, b.fontSize) * 0.45)) {
        return dy
      }
      return a.x - b.x
    })

    // Group pieces into visual lines
    const pageLines: VisualLine[] = []
    for (const piece of pieces) {
      const tolerance = Math.max(3, piece.fontSize * 0.45)
      let matchedLine: VisualLine | undefined
      for (let i = pageLines.length - 1; i >= Math.max(0, pageLines.length - 5); i--) {
        if (Math.abs(pageLines[i].y - piece.y) <= tolerance) {
          matchedLine = pageLines[i]
          break
        }
      }
      if (matchedLine) {
        matchedLine.pieces.push(piece)
        matchedLine.maxFontSize = Math.max(matchedLine.maxFontSize, piece.fontSize)
      } else {
        pageLines.push({
          y: piece.y,
          page: pageNum,
          pieces: [piece],
          avgFontSize: piece.fontSize,
          maxFontSize: piece.fontSize,
        })
      }
    }

    // Finalize sort within each line and compute weighted average font size
    pageLines.sort((a, b) => b.y - a.y)
    for (const line of pageLines) {
      line.pieces.sort((a, b) => a.x - b.x)
      const totalChars = line.pieces.reduce((sum, p) => sum + p.str.trim().length, 0) || 1
      const weighted = line.pieces.reduce((sum, p) => sum + p.fontSize * p.str.trim().length, 0)
      line.avgFontSize = weighted / totalChars
      allLines.push(line)
    }
  }

  if (allLines.length === 0) {
    throw new Error('未能从该 PDF 中提取到文字内容（可能是纯图片或扫描件 PDF）。')
  }

  // Estimate body font size using weighted mode (rounded to 0.5pt)
  const sizeBuckets = new Map<number, number>()
  for (const line of allLines) {
    const bucket = Math.round(line.avgFontSize * 2) / 2
    const charWeight = line.pieces.reduce((s, p) => s + p.str.trim().length, 0)
    sizeBuckets.set(bucket, (sizeBuckets.get(bucket) || 0) + charWeight)
  }
  let bodyFontSize = 11
  let maxWeight = -1
  for (const [size, weight] of sizeBuckets.entries()) {
    if (weight > maxWeight) {
      maxWeight = weight
      bodyFontSize = size
    }
  }

  const output: string[] = []
  let hasH1 = false

  for (let i = 0; i < allLines.length; i++) {
    const line = allLines[i]
    const { text, hasLargeGap, leftPart, rightPart } = joinLinePieces(line)
    const cleaned = text.trim()
    if (!cleaned) continue

    const normalizedKey = cleaned.replace(/[:：\s]+/g, '').toLowerCase()
    const normalizedEn = cleaned.replace(/[:：]+/g, '').trim().toLowerCase()

    // 1. Detect top H1 (Name)
    if (
      !hasH1 &&
      i <= 2 &&
      line.page === 1 &&
      cleaned.length <= 30 &&
      (line.maxFontSize >= bodyFontSize * 1.35 || i === 0)
    ) {
      hasH1 = true
      output.push(`# ${cleaned}`)
      output.push('')
      continue
    }

    // 2. Detect H2 (Section Headings)
    const isKnownSection =
      SECTION_KEYWORDS.has(normalizedKey) || SECTION_KEYWORDS.has(normalizedEn)
    const isLargeHeading =
      line.avgFontSize >= bodyFontSize * 1.18 &&
      cleaned.length <= 24 &&
      !BULLET_PREFIX_RE.test(cleaned) &&
      !DATE_RANGE_RE.test(cleaned)

    if (isKnownSection || isLargeHeading) {
      if (output.length > 0 && output[output.length - 1] !== '') {
        output.push('')
      }
      output.push(`## ${cleaned.replace(/^#+\s*/, '')}`)
      output.push('')
      continue
    }

    // 3. Detect H3 (Experience / Education / Project header with right-aligned date)
    if (
      hasLargeGap &&
      leftPart &&
      rightPart &&
      DATE_RANGE_RE.test(rightPart) &&
      !BULLET_PREFIX_RE.test(leftPart) &&
      cleaned.length <= 90
    ) {
      if (output.length > 0 && output[output.length - 1] !== '') {
        output.push('')
      }
      output.push(`### ${leftPart} | ${rightPart}`)
      output.push('')
      continue
    }

    // 4. Detect bullet list items
    if (BULLET_PREFIX_RE.test(cleaned)) {
      const bulletText = cleaned.replace(BULLET_PREFIX_RE, '').trim()
      output.push(`- ${bulletText}`)
      continue
    }

    // 5. Detect numbered list items (e.g. "1、" -> "1. ")
    const numberedMatch = cleaned.match(/^(\d+)[、.)]\s*(.+)$/)
    if (numberedMatch) {
      output.push(`${numberedMatch[1]}. ${numberedMatch[2].trim()}`)
      continue
    }

    // 6. Regular paragraph (or contact info right after H1)
    const prevLine = output[output.length - 1] ?? ''
    const isPrevList = prevLine.startsWith('- ') || /^\d+\.\s/.test(prevLine)
    // Merge wrapped continuation lines of a bullet item if y-gap is small
    if (isPrevList && i > 0 && line.page === allLines[i - 1].page) {
      const yGap = allLines[i - 1].y - line.y
      if (yGap > 0 && yGap <= bodyFontSize * 1.85) {
        output[output.length - 1] = `${prevLine}${needsSpaceBetween(prevLine, cleaned) ? ' ' : ''}${cleaned}`
        continue
      }
    }

    output.push(cleaned)
    output.push('')
  }

  return output.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n'
}

function joinLinePieces(line: VisualLine): {
  text: string
  hasLargeGap: boolean
  leftPart: string
  rightPart: string
} {
  if (line.pieces.length === 0) {
    return { text: '', hasLargeGap: false, leftPart: '', rightPart: '' }
  }

  let result = ''
  let maxGap = 0
  let maxGapIndex = -1

  for (let i = 0; i < line.pieces.length; i++) {
    const curr = line.pieces[i]
    if (i > 0) {
      const prev = line.pieces[i - 1]
      const gap = curr.x - (prev.x + prev.width)
      if (gap > maxGap) {
        maxGap = gap
        maxGapIndex = i
      }
      if (gap > Math.max(4, curr.fontSize * 0.32)) {
        if (!result.endsWith(' ') && !curr.str.startsWith(' ')) {
          result += ' '
        }
      }
    }
    result += curr.str
  }

  const hasLargeGap = maxGap >= Math.max(28, line.avgFontSize * 2.5) && maxGapIndex > 0
  let leftPart = ''
  let rightPart = ''
  if (hasLargeGap) {
    leftPart = joinSimple(line.pieces.slice(0, maxGapIndex)).trim()
    rightPart = joinSimple(line.pieces.slice(maxGapIndex)).trim()
  }

  return {
    text: result.replace(/[ \t]{2,}/g, ' ').trim(),
    hasLargeGap,
    leftPart,
    rightPart,
  }
}

function joinSimple(pieces: RawTextPiece[]): string {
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

function needsSpaceBetween(a: string, b: string): boolean {
  if (!a || !b) return false
  const lastChar = a[a.length - 1]
  const firstChar = b[0]
  return /[A-Za-z0-9]/.test(lastChar) && /[A-Za-z0-9]/.test(firstChar)
}
