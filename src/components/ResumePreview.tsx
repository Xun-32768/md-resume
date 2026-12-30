import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Maximize2, Move, ZoomIn, ZoomOut } from 'lucide-react'
import {
  A4_HEIGHT_PX,
  A4_WIDTH_PX,
  getFontStack,
  resolvePhotoCoords,
  type ResumePhoto,
  type ResumeStyle,
} from '../types/resume'
import { markdownToHtml } from '../utils/markdown'

interface ResumePreviewProps {
  markdown: string
  style: ResumeStyle
  photo?: ResumePhoto
  onPhotoChange?: (photo: ResumePhoto) => void
}

function getOffsetTopRelativeTo(el: HTMLElement, ancestor: HTMLElement): number {
  let top = 0
  let curr: HTMLElement | null = el
  while (curr && curr !== ancestor) {
    top += curr.offsetTop
    curr = curr.offsetParent as HTMLElement | null
  }
  return top
}

export const ResumePreview: React.FC<ResumePreviewProps> = ({
  markdown,
  style,
  photo,
  onPhotoChange,
}) => {
  const containerRef = useRef<HTMLDivElement>(null)
  const paperRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const [zoom, setZoom] = useState<number>(0.85)
  const [autoFit, setAutoFit] = useState<boolean>(true)
  const [pageCount, setPageCount] = useState<number>(1)

  // Smooth local state while dragging/resizing the personal photo
  const [photoDraft, setPhotoDraft] = useState<{ x: number; y: number; width: number } | null>(null)
  const [isInteractingPhoto, setIsInteractingPhoto] = useState(false)

  const html = useMemo(() => markdownToHtml(markdown, true), [markdown])

  // Auto-fit zoom to container width
  useEffect(() => {
    if (!autoFit) return
    const updateZoom = () => {
      const container = containerRef.current
      if (!container) return
      const available = container.clientWidth - 48
      if (available <= 0) return
      const next = Math.min(1, Math.max(0.5, available / A4_WIDTH_PX))
      setZoom(Number(next.toFixed(2)))
    }
    updateZoom()
    const observer = new ResizeObserver(updateZoom)
    if (containerRef.current) observer.observe(containerRef.current)
    return () => observer.disconnect()
  }, [autoFit])

  // Multi-page layout pagination pass:
  // Ensures Page 1 bottom and Page 2+ top/bottom all maintain clean `style.pagePadding` margins on screen
  useLayoutEffect(() => {
    const paperEl = paperRef.current
    const contentEl = contentRef.current
    if (!paperEl || !contentEl) return

    const pad = style.pagePadding
    const printableHeight = A4_HEIGHT_PX - pad * 2

    const runPagination = () => {
      // 1. Clear any previous screen pagination spacers
      const prevSpacers = contentEl.querySelectorAll<HTMLElement>('[data-page-break-pad="1"]')
      prevSpacers.forEach((el) => {
        el.style.marginTop = ''
        el.removeAttribute('data-page-break-pad')
      })

      // 2. Collect atomic blocks in document order (avoiding nested duplicates)
      const blocks = Array.from(
        contentEl.querySelectorAll<HTMLElement>(
          ':scope > h1, :scope > h2, :scope > h3, :scope > p, :scope > blockquote, :scope > hr, :scope > table, :scope > ul > li, :scope > ol > li, :scope > .resume-br-group > .resume-br-line'
        )
      )

      for (let i = 0; i < blocks.length; i++) {
        const el = blocks[i]
        const elTop = getOffsetTopRelativeTo(el, paperEl)
        const elHeight = el.offsetHeight
        if (elHeight <= 0 || elHeight > printableHeight) continue

        const pageIndex = Math.floor(elTop / A4_HEIGHT_PX)
        const pageContentBottom = (pageIndex + 1) * A4_HEIGHT_PX - pad

        if (elTop + elHeight > pageContentBottom) {
          // If the immediately preceding block is an H2/H3 heading, push the heading too so it isn't orphaned
          let targetEl = el
          let targetTop = elTop
          if (i > 0) {
            const prev = blocks[i - 1]
            if (prev.tagName === 'H2' || prev.tagName === 'H3') {
              const prevTop = getOffsetTopRelativeTo(prev, paperEl)
              if (Math.floor(prevTop / A4_HEIGHT_PX) === pageIndex) {
                targetEl = prev
                targetTop = prevTop
              }
            }
          }

          const nextPageContentTop = (pageIndex + 1) * A4_HEIGHT_PX + pad
          const extraSpace = Math.ceil(nextPageContentTop - targetTop)
          if (extraSpace > 0) {
            const baseMargin = parseFloat(window.getComputedStyle(targetEl).marginTop) || 0
            targetEl.style.marginTop = `${baseMargin + extraSpace}px`
            targetEl.setAttribute('data-page-break-pad', '1')
          }
        }
      }

      // 3. Recompute total pages cleanly (snap paper min-height to full pages)
      const contentBottom = paperEl.scrollHeight
      const nextPages = Math.max(1, Math.ceil((contentBottom - 4) / A4_HEIGHT_PX))
      setPageCount(nextPages)
    }

    runPagination()
    // Re-run once fonts finish loading in case CJK metrics shift slightly
    let cancelled = false
    document.fonts?.ready.then(() => {
      if (!cancelled) runPagination()
    })
    return () => {
      cancelled = true
    }
  }, [html, style])

  const basePhotoCoords = photo ? resolvePhotoCoords(photo, style.pagePadding) : null
  const activePhotoX = photoDraft?.x ?? basePhotoCoords?.x ?? 0
  const activePhotoY = photoDraft?.y ?? basePhotoCoords?.y ?? 0
  const activePhotoWidth = photoDraft?.width ?? photo?.width ?? 92

  const handlePhotoDragStart = (e: React.MouseEvent) => {
    if (!photo || !onPhotoChange) return
    e.preventDefault()
    e.stopPropagation()

    const startClientX = e.clientX
    const startClientY = e.clientY
    const startX = activePhotoX
    const startY = activePhotoY
    const width = activePhotoWidth
    const maxY = Math.max(A4_HEIGHT_PX, pageCount * A4_HEIGHT_PX) - 40

    setIsInteractingPhoto(true)
    let latest = { x: startX, y: startY, width }
    setPhotoDraft(latest)

    const onMove = (ev: MouseEvent) => {
      const dx = (ev.clientX - startClientX) / zoom
      const dy = (ev.clientY - startClientY) / zoom
      const nextX = Math.round(Math.min(A4_WIDTH_PX - width, Math.max(0, startX + dx)))
      const nextY = Math.round(Math.min(maxY, Math.max(0, startY + dy)))
      latest = { x: nextX, y: nextY, width }
      setPhotoDraft(latest)
    }

    const onUp = () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      setIsInteractingPhoto(false)
      setPhotoDraft(null)
      onPhotoChange({
        ...photo,
        x: latest.x,
        y: latest.y,
        position: latest.x + latest.width / 2 < A4_WIDTH_PX / 2 ? 'left' : 'right',
      })
    }

    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }

  const handlePhotoResizeStart = (e: React.MouseEvent) => {
    if (!photo || !onPhotoChange) return
    e.preventDefault()
    e.stopPropagation()

    const startClientX = e.clientX
    const startWidth = activePhotoWidth
    const startX = activePhotoX
    const startY = activePhotoY

    setIsInteractingPhoto(true)
    let latest = { x: startX, y: startY, width: startWidth }
    setPhotoDraft(latest)

    const onMove = (ev: MouseEvent) => {
      const dx = (ev.clientX - startClientX) / zoom
      const maxWidth = Math.min(240, A4_WIDTH_PX - startX)
      const nextWidth = Math.round(Math.min(maxWidth, Math.max(48, startWidth + dx)))
      latest = { x: startX, y: startY, width: nextWidth }
      setPhotoDraft(latest)
    }

    const onUp = () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      setIsInteractingPhoto(false)
      setPhotoDraft(null)
      onPhotoChange({
        ...photo,
        x: latest.x,
        y: latest.y,
        width: latest.width,
      })
    }

    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }

  const cssVars = {
    '--resume-font': getFontStack(style.fontFamily),
    '--resume-size': `${style.fontSize}px`,
    '--resume-line-height': String(style.lineHeight),
    '--resume-accent': style.accentColor,
    '--resume-text': style.textColor,
    '--resume-padding': `${style.pagePadding}px`,
  } as React.CSSProperties

  const handleZoomOut = () => {
    setAutoFit(false)
    setZoom((z) => Math.max(0.45, Number((z - 0.1).toFixed(2))))
  }

  const handleZoomIn = () => {
    setAutoFit(false)
    setZoom((z) => Math.min(1.4, Number((z + 0.1).toFixed(2))))
  }

  const handleFit = () => {
    setAutoFit(true)
  }

  return (
    <section className="resume-preview-pane flex h-full flex-col overflow-hidden bg-slate-100/90">
      {/* Dynamic @page print margins matching current style.pagePadding on EVERY page */}
      <style>{`@media print { @page { size: A4 portrait; margin: ${style.pagePadding}px 0; } }`}</style>

      {/* Preview sub-header */}
      <div className="no-print flex h-11 shrink-0 items-center justify-between border-b border-slate-200 bg-white/90 px-4 backdrop-blur-xs">
        <div className="flex items-center gap-2.5">
          <span className="text-xs font-semibold tracking-wide text-slate-500">实时预览</span>
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 tabular-nums">
            A4 · {pageCount} 页
          </span>
          {photo && (
            <span className="hidden text-[11px] text-slate-400 xl:inline">
              提示：可直接拖动照片调整位置，拖动右下角调整大小
            </span>
          )}
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={handleZoomOut}
            title="缩小"
            className="flex h-7 w-7 items-center justify-center rounded-md text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <span className="w-11 text-center text-xs font-medium text-slate-600 tabular-nums">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={handleZoomIn}
            title="放大"
            className="flex h-7 w-7 items-center justify-center rounded-md text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={handleFit}
            title="适应窗口宽度"
            className={`ml-1 inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition ${
              autoFit
                ? 'bg-blue-50 text-blue-700'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <Maximize2 className="h-3 w-3" />
            <span>适应</span>
          </button>
        </div>
      </div>

      {/* Scrollable A4 stage */}
      <div
        ref={containerRef}
        className="resume-stage flex-1 overflow-auto px-6 py-6"
      >
        <div
          className="resume-scale-outer mx-auto"
          style={{
            width: `${Math.round(A4_WIDTH_PX * zoom)}px`,
          }}
        >
          <div
            className="resume-scale-wrapper origin-top-left transition-transform duration-150"
            style={{
              width: `${A4_WIDTH_PX}px`,
              transform: `scale(${zoom})`,
              marginBottom: `${Math.round(pageCount * A4_HEIGHT_PX * (zoom - 1))}px`,
            }}
          >
            <article
              ref={paperRef}
              style={{
                ...cssVars,
                minHeight: `${pageCount * A4_HEIGHT_PX}px`,
              }}
              className={`resume-paper resume-template-${style.template} relative bg-white shadow-[0_8px_30px_rgb(15,23,42,0.08)] ring-1 ring-slate-900/5`}
            >
              {photo && (
                <div
                  onMouseDown={handlePhotoDragStart}
                  title="拖动调整照片位置，拖动右下角调整大小"
                  className={`resume-photo-wrapper group resume-photo-${photo.shape} ${
                    onPhotoChange ? 'cursor-move' : ''
                  } ${
                    isInteractingPhoto
                      ? 'outline-2 outline-blue-500'
                      : 'hover:outline-1 hover:outline-dashed hover:outline-blue-400'
                  }`}
                  style={
                    {
                      width: `${activePhotoWidth}px`,
                      '--photo-x': `${activePhotoX}px`,
                      '--photo-y': `${activePhotoY}px`,
                    } as React.CSSProperties
                  }
                >
                  <div className="resume-photo-frame">
                    <img
                      src={photo.dataUrl}
                      alt="个人照片"
                      draggable={false}
                      className="resume-photo-img"
                    />
                  </div>

                  {/* Screen-only drag hint & bottom-right resize handle */}
                  {onPhotoChange && (
                    <>
                      <div className="no-print pointer-events-none absolute top-1 left-1 flex items-center gap-0.5 rounded bg-slate-900/65 px-1 py-0.5 text-[9px] text-white opacity-0 transition group-hover:opacity-100">
                        <Move className="h-2.5 w-2.5" />
                        <span>拖动</span>
                      </div>
                      <button
                        type="button"
                        aria-label="拖动调整照片大小"
                        onMouseDown={handlePhotoResizeStart}
                        className="no-print absolute -right-1.5 -bottom-1.5 h-3.5 w-3.5 cursor-nwse-resize rounded-full border-2 border-white bg-blue-600 opacity-0 shadow-xs transition group-hover:opacity-100"
                      />
                    </>
                  )}
                </div>
              )}

              <div
                ref={contentRef}
                className="resume-content"
                dangerouslySetInnerHTML={{ __html: html }}
              />

              {/* Screen-only page break bands (sitting cleanly inside the page margin gap) */}
              {pageCount > 1 &&
                Array.from({ length: pageCount - 1 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="no-print pointer-events-none absolute right-0 left-0 flex items-center justify-center"
                    style={{ top: `${(idx + 1) * A4_HEIGHT_PX - 1}px` }}
                  >
                    <div className="h-[2px] w-full bg-slate-200/90" />
                    <span className="absolute rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[10px] font-medium text-slate-500 shadow-2xs">
                      第 {idx + 1} 页结束 · 第 {idx + 2} 页开始
                    </span>
                  </div>
                ))}
            </article>
          </div>
        </div>
      </div>
    </section>
  )
}
