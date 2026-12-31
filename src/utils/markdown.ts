import DOMPurify from 'dompurify'
import { marked } from 'marked'
import TurndownService from 'turndown'

marked.setOptions({
  gfm: true,
  breaks: true,
})

const turndownService = new TurndownService({
  headingStyle: 'atx',
  hr: '---',
  bulletListMarker: '-',
  codeBlockStyle: 'fenced',
  emDelimiter: '*',
  strongDelimiter: '**',
})

turndownService.addRule('underline', {
  filter: ['u'],
  replacement: (content) => `<u>${content}</u>`,
})

/**
 * Convert Markdown to sanitized HTML.
 * When `forPreview` is true, enhances resume-specific patterns:
 * - Splits `### Title | Date` into left/right flex layout
 * - Marks the first paragraph immediately following `<h1>` as `.resume-contact`
 */
export function markdownToHtml(markdown: string, forPreview = false): string {
  const rawHtml = marked.parse(markdown, { async: false }) as string
  const cleanHtml = DOMPurify.sanitize(rawHtml, {
    ADD_ATTR: ['target', 'rel'],
  })

  if (!forPreview || typeof window === 'undefined') {
    return cleanHtml
  }

  const container = document.createElement('div')
  container.innerHTML = cleanHtml

  // Mark contact bar paragraph directly below H1
  const firstH1 = container.querySelector('h1')
  if (firstH1 && firstH1.nextElementSibling?.tagName === 'P') {
    const contactP = firstH1.nextElementSibling
    contactP.classList.add('resume-contact')

    // Style pipe separators subtly inside contact line
    const html = contactP.innerHTML
    if (html.includes('|') || html.includes('｜')) {
      const parts = html
        .split(/\s*[|｜]\s*/)
        .map((part) => part.trim())
        .filter(Boolean)
      if (parts.length > 1) {
        contactP.innerHTML = parts
          .map((part) => `<span class="resume-contact-item">${part}</span>`)
          .join('<span class="resume-contact-sep">·</span>')
      }
    }
  }

  // Enhance H3 headings with `|` separator into 2-column or 3-column aligned rows
  container.querySelectorAll('h3').forEach((h3) => {
    const parts = splitPipeColumns(h3.innerHTML)
    if (parts.length === 2) {
      h3.classList.add('resume-entry-header')
      h3.innerHTML = `<span class="resume-entry-title">${parts[0]}</span><span class="resume-entry-meta">${parts[1]}</span>`
    } else if (parts.length >= 3) {
      const [left, middle, ...rest] = parts
      h3.classList.add('resume-entry-header-3')
      h3.innerHTML = `<span class="resume-entry-title">${left}</span><span class="resume-entry-middle">${middle}</span><span class="resume-entry-meta">${rest.join(' | ')}</span>`
    }
  })

  // Enhance single-line paragraphs (excluding contact bar) with `|` into 2-column or 3-column rows,
  // and split multi-line `<br>` paragraphs into line blocks so multi-page breaks happen line-by-line cleanly.
  container.querySelectorAll('p').forEach((p) => {
    if (p.classList.contains('resume-contact')) return
    if (p.closest('blockquote, li, td, th')) return
    if (p.querySelector('br')) {
      const group = document.createElement('div')
      group.className = 'resume-br-group'
      const segments = p.innerHTML.split(/<br\s*\/?>/i)
      segments.forEach((seg) => {
        const lineDiv = document.createElement('div')
        lineDiv.className = 'resume-br-line'
        lineDiv.innerHTML = seg.trim() || '&nbsp;'
        group.appendChild(lineDiv)
      })
      p.replaceWith(group)
      return
    }
    const parts = splitPipeColumns(p.innerHTML)
    if (parts.length === 2) {
      p.classList.add('resume-row-2')
      p.innerHTML = `<span class="resume-row-left">${parts[0]}</span><span class="resume-row-right">${parts[1]}</span>`
    } else if (parts.length >= 3) {
      const [left, middle, ...rest] = parts
      p.classList.add('resume-row-3')
      p.innerHTML = `<span class="resume-row-left">${left}</span><span class="resume-row-middle">${middle}</span><span class="resume-row-right">${rest.join(' | ')}</span>`
    }
  })

  // Open links safely in new tab
  container.querySelectorAll('a').forEach((a) => {
    a.setAttribute('target', '_blank')
    a.setAttribute('rel', 'noopener noreferrer')
  })

  return container.innerHTML
}

function splitPipeColumns(html: string): string[] {
  if (!html.includes('|') && !html.includes('｜')) return [html]
  const parts = html
    .split(/\s*[|｜]\s*/)
    .map((part) => part.trim())
    .filter(Boolean)
  return parts
}

/**
 * Convert TipTap HTML back to clean Markdown.
 */
export function htmlToMarkdown(html: string): string {
  const md = turndownService.turndown(html)
  // Normalize excessive blank lines
  return md.replace(/\n{3,}/g, '\n\n').trim() + '\n'
}

/**
 * Format a Date as YYYYMMDD (local time).
 */
export function formatDateYYYYMMDD(date = new Date()): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}${m}${d}`
}

/**
 * Generate a daily sequential resume title: `简历-YYYYMMDD-1`, `简历-YYYYMMDD-2`, ...
 */
export function generateDailyResumeTitle(existingTitles: string[], date = new Date()): string {
  const prefix = `简历-${formatDateYYYYMMDD(date)}-`
  const used = new Set(existingTitles.map((t) => t.trim()))
  let seq = 1
  while (used.has(`${prefix}${seq}`)) {
    seq++
  }
  return `${prefix}${seq}`
}

/**
 * Extract a clean filename base for exporting `.md` or `.pdf`.
 */
export function extractResumeFilename(markdown: string, preferredTitle?: string): string {
  const trimmedTitle = preferredTitle?.trim() || ''
  if (trimmedTitle) {
    const safeTitle = trimmedTitle.replace(/[\\/:*?"<>|]/g, '').trim()
    if (safeTitle) return safeTitle
  }
  const h1Match = markdown.match(/^#\s+(.+)$/m)
  if (h1Match?.[1]) {
    const cleaned = h1Match[1]
      .replace(/[*_`#[\]()]/g, '')
      .replace(/[\\/:*?"<>|]/g, '')
      .trim()
    if (cleaned) return `${cleaned}-简历`
  }
  return `简历-${formatDateYYYYMMDD()}-1`
}
