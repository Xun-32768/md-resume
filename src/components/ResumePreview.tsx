import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Maximize2, ZoomIn, ZoomOut } from 'lucide-react'
import { getFontStack, type ResumePhoto, type ResumeStyle } from '../types/resume'
import { markdownToHtml } from '../utils/markdown'

interface ResumePreviewProps {
  markdown: string
  style: ResumeStyle
  photo?: ResumePhoto
}

const A4_WIDTH_PX = 794 // 210mm at 96dpi
const A4_HEIGHT_PX = 1123 // 297mm at 96dpi

export const ResumePreview: React.FC<ResumePreviewProps> = ({ markdown, style, photo }) => {
  const containerRef = useRef<HTMLDivElement>(null)
  const paperRef = useRef<HTMLDivElement>(null)
  const [zoom, setZoom] = useState<number>(0.85)
  const [autoFit, setAutoFit] = useState<boolean>(true)
  const [pageCount, setPageCount] = useState<number>(1)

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

  // Estimate page count for visual page-break indicators
  useEffect(() => {
    const el = paperRef.current
    if (!el) return
    const measure = () => {
      const height = el.scrollHeight
      setPageCount(Math.max(1, Math.ceil((height - 8) / A4_HEIGHT_PX)))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [html, style])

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
      {/* Preview sub-header */}
      <div className="no-print flex h-11 shrink-0 items-center justify-between border-b border-slate-200 bg-white/90 px-4 backdrop-blur-xs">
        <div className="flex items-center gap-2.5">
          <span className="text-xs font-semibold tracking-wide text-slate-500">实时预览</span>
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 tabular-nums">
            A4 · 约 {pageCount} 页
          </span>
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
              marginBottom: `${Math.round((pageCount * A4_HEIGHT_PX) * (zoom - 1))}px`,
            }}
          >
            <article
              ref={paperRef}
              style={cssVars}
              className={`resume-paper resume-template-${style.template} relative bg-white shadow-[0_8px_30px_rgb(15,23,42,0.08)] ring-1 ring-slate-900/5`}
            >
              {photo && (
                <div
                  className={`resume-photo-wrapper resume-photo-${photo.position} resume-photo-${photo.shape}`}
                  style={{ width: `${photo.width}px` }}
                >
                  <img src={photo.dataUrl} alt="个人照片" className="resume-photo-img" />
                </div>
              )}
              <div
                className="resume-content"
                dangerouslySetInnerHTML={{ __html: html }}
              />

              {/* Screen-only page break indicators */}
              {pageCount > 1 &&
                Array.from({ length: pageCount - 1 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="no-print pointer-events-none absolute right-0 left-0 flex items-center justify-end border-t border-dashed border-slate-300 pr-3"
                    style={{ top: `${(idx + 1) * A4_HEIGHT_PX}px` }}
                  >
                    <span className="-mt-5 rounded bg-slate-200/90 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                      第 {idx + 1} 页结束 / 第 {idx + 2} 页开始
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
