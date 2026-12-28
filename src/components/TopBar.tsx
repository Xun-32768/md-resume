import React, { useRef, useState } from 'react'
import {
  ArrowLeft,
  Check,
  ChevronDown,
  Download,
  FileDown,
  Loader2,
  Printer,
  SlidersHorizontal,
  Sparkles,
  Upload,
} from 'lucide-react'
import { SAMPLE_TEMPLATES } from '../data/templates'
import type { ResumePhoto, ResumeStyle } from '../types/resume'

interface TopBarProps {
  resumeTitle: string
  saveStatus: 'saved' | 'saving' | 'error'
  onRetrySave: () => void
  onRenameResume: (title: string) => void
  onBackHome: () => void
  showStyleBar: boolean
  onToggleStyleBar: () => void
  onSelectTemplate: (content: string) => void
  onImportContent: (payload: {
    markdown: string
    sourceLabel: string
    style?: Partial<ResumeStyle>
    photo?: ResumePhoto
    toastMessage?: string
  }) => void
  onNotify: (message: string) => void
  onExportMarkdown: () => void
  onExportPdf: () => void
}

export const TopBar: React.FC<TopBarProps> = ({
  resumeTitle,
  saveStatus,
  onRetrySave,
  onRenameResume,
  onBackHome,
  showStyleBar,
  onToggleStyleBar,
  onSelectTemplate,
  onImportContent,
  onNotify,
  onExportMarkdown,
  onExportPdf,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [editingTitle, setEditingTitle] = useState(false)
  const [draftTitle, setDraftTitle] = useState(resumeTitle)
  const [importingPdf, setImportingPdf] = useState(false)

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return

    const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name)
    if (isPdf) {
      setImportingPdf(true)
      try {
        const { parsePdfResume } = await import('../utils/pdfImport')
        const parsed = await parsePdfResume(file)
        const restored: string[] = ['结构排版']
        if (parsed.summary.hasBold) restored.push('加粗')
        if (parsed.summary.hasLinks) restored.push('链接')
        if (parsed.summary.hasAccentColor) restored.push('主题色')
        if (parsed.summary.hasPhoto) restored.push('个人照片')
        onImportContent({
          markdown: parsed.markdown,
          sourceLabel: 'PDF',
          style: parsed.style,
          photo: parsed.photo,
          toastMessage: `已导入 PDF（还原：${restored.join(' / ')}，可按 Ctrl+Z 撤回）`,
        })
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'PDF 解析失败，请确认文件未加密且包含可选中文本。'
        onNotify(msg)
      } finally {
        setImportingPdf(false)
      }
      return
    }

    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onImportContent({ markdown: reader.result, sourceLabel: 'Markdown' })
      }
    }
    reader.readAsText(file, 'utf-8')
  }

  const startTitleEdit = () => {
    setDraftTitle(resumeTitle)
    setEditingTitle(true)
  }

  const commitTitleEdit = () => {
    const trimmed = draftTitle.trim()
    if (trimmed && trimmed !== resumeTitle) {
      onRenameResume(trimmed)
    }
    setEditingTitle(false)
  }

  return (
    <header className="no-print flex h-14 shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4">
      {/* Left: Back to Home + Editable Resume Title */}
      <div className="flex min-w-0 items-center gap-2.5">
        <button
          type="button"
          onClick={onBackHome}
          className="inline-flex h-8.5 shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 hover:text-slate-900"
          title="返回我的简历首页"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>我的简历</span>
        </button>

        <span className="h-4 w-px shrink-0 bg-slate-200" />

        <div className="flex min-w-0 items-center gap-2">
          {editingTitle ? (
            <input
              type="text"
              autoFocus
              value={draftTitle}
              onChange={(e) => setDraftTitle(e.target.value)}
              onBlur={commitTitleEdit}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitTitleEdit()
                if (e.key === 'Escape') setEditingTitle(false)
              }}
              className="h-8 w-52 rounded-md border border-blue-500 bg-white px-2 text-sm font-semibold text-slate-900 outline-none"
            />
          ) : (
            <button
              type="button"
              onClick={startTitleEdit}
              title="点击修改简历名称"
              className="max-w-[220px] truncate rounded-md px-1.5 py-1 text-left text-sm font-bold tracking-tight text-slate-900 transition hover:bg-slate-100"
            >
              {resumeTitle}
            </button>
          )}
          <span className="hidden items-center gap-1 text-[11px] text-slate-400 md:inline-flex">
            {saveStatus === 'saving' ? (
              <>
                <Loader2 className="h-3 w-3 animate-spin text-blue-500" />
                <span>保存中...</span>
              </>
            ) : saveStatus === 'error' ? (
              <button
                type="button"
                onClick={onRetrySave}
                className="text-rose-600 underline underline-offset-2 hover:text-rose-700"
              >
                保存失败，点击重试
              </button>
            ) : (
              <>
                <Check className="h-3 w-3 text-emerald-500" />
                <span>已云端保存</span>
              </>
            )}
          </span>
        </div>
      </div>

      {/* Right: Actions */}
      <div className="flex shrink-0 items-center gap-2">
        {/* Starter templates dropdown */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            className="inline-flex h-8.5 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition hover:bg-slate-50 hover:text-slate-900"
          >
            <Sparkles className="h-3.5 w-3.5 text-amber-500" />
            <span>简历范例</span>
            <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
          </button>

          {menuOpen && (
            <>
              <div
                className="fixed inset-0 z-20"
                onClick={() => setMenuOpen(false)}
              />
              <div className="absolute right-0 z-30 mt-1.5 w-56 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg">
                <div className="px-2.5 py-1.5 text-[11px] font-medium text-slate-400">
                  载入范例（将替换当前内容）
                </div>
                {SAMPLE_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => {
                      onSelectTemplate(tpl.content)
                      setMenuOpen(false)
                    }}
                    className="flex w-full flex-col items-start rounded-lg px-2.5 py-2 text-left transition hover:bg-slate-100"
                  >
                    <span className="text-xs font-semibold text-slate-800">{tpl.name}</span>
                    <span className="text-[11px] text-slate-500">{tpl.description}</span>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>

        {/* Toggle Style Bar */}
        <button
          type="button"
          onClick={onToggleStyleBar}
          className={`inline-flex h-8.5 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition ${
            showStyleBar
              ? 'border-blue-200 bg-blue-50 text-blue-700'
              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
          }`}
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
          <span>排版样式</span>
        </button>

        {/* Import .md / .pdf */}
        <input
          ref={fileInputRef}
          type="file"
          accept=".md,.markdown,.txt,.pdf,application/pdf"
          onChange={handleFileChange}
          className="hidden"
        />
        <button
          type="button"
          disabled={importingPdf}
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex h-8.5 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition hover:bg-slate-50 hover:text-slate-900 disabled:cursor-wait disabled:opacity-60"
          title="导入本地 Markdown 或 PDF 简历文件"
        >
          {importingPdf ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600" />
          ) : (
            <Upload className="h-3.5 w-3.5" />
          )}
          <span className="hidden sm:inline">{importingPdf ? '解析中...' : '导入 MD / PDF'}</span>
        </button>

        {/* Export Markdown */}
        <button
          type="button"
          onClick={onExportMarkdown}
          className="inline-flex h-8.5 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition hover:bg-slate-50 hover:text-slate-900"
          title="导出为 .md 文件"
        >
          <FileDown className="h-3.5 w-3.5" />
          <span>导出 Markdown</span>
        </button>

        {/* Export PDF */}
        <button
          type="button"
          onClick={onExportPdf}
          className="inline-flex h-8.5 items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 text-xs font-semibold text-white shadow-xs transition hover:bg-slate-800 active:scale-[0.99]"
          title="导出矢量高清 PDF（在打印弹窗中选择「另存为 PDF」）"
        >
          <Printer className="h-3.5 w-3.5" />
          <span>导出 PDF</span>
          <Download className="hidden h-3 w-3 opacity-70 sm:inline" />
        </button>
      </div>
    </header>
  )
}
