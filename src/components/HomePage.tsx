import React, { useMemo, useRef, useState } from 'react'
import {
  ChevronDown,
  Copy,
  FilePlus2,
  FileText,
  FileUp,
  Loader2,
  LogOut,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
  User,
} from 'lucide-react'
import { SAMPLE_TEMPLATES } from '../data/templates'
import { getFontStack, type ResumeTemplateId, type SavedResume } from '../types/resume'
import { markdownToHtml } from '../utils/markdown'
import { parsePdfToMarkdown } from '../utils/pdfImport'
import { formatRelativeTime } from '../utils/storage'

interface HomePageProps {
  username: string
  resumes: SavedResume[]
  onLogout: () => void
  onOpenResume: (id: string) => void
  onCreateResume: (params?: { title?: string; markdown?: string }) => void
  onDuplicateResume: (id: string) => void
  onRenameResume: (id: string, title: string) => void
  onDeleteResume: (id: string) => void
  onImportMarkdownAsNew: (title: string, content: string) => void
  onNotify: (message: string) => void
}

const TEMPLATE_LABELS: Record<ResumeTemplateId, string> = {
  modern: '现代简约',
  classic: '经典商务',
  minimal: '极简留白',
}

const BLANK_RESUME_MD = `# 你的姓名

求职意向：目标岗位 | 手机：138-0000-0000 | 邮箱：name@example.com | 城市：上海

## 个人简介

简要概括你的核心优势、工作年限与擅长方向。

## 工作经历

### 公司名称 · 职位名称 | 2023.01 - 至今

- 负责核心业务设计与开发，用数据量化你的成果。

## 教育背景

### 学校名称 · 专业（学历） | 2019.09 - 2023.06
`

export const HomePage: React.FC<HomePageProps> = ({
  username,
  resumes,
  onLogout,
  onOpenResume,
  onCreateResume,
  onDuplicateResume,
  onRenameResume,
  onDeleteResume,
  onImportMarkdownAsNew,
  onNotify,
}) => {
  const [query, setQuery] = useState('')
  const [createMenuOpen, setCreateMenuOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingTitle, setEditingTitle] = useState('')
  const [importingPdf, setImportingPdf] = useState(false)
  const mdInputRef = useRef<HTMLInputElement>(null)
  const pdfInputRef = useRef<HTMLInputElement>(null)

  const filteredResumes = useMemo(() => {
    const q = query.trim().toLowerCase()
    const sorted = [...resumes].sort((a, b) => b.updatedAt - a.updatedAt)
    if (!q) return sorted
    return sorted.filter(
      (r) => r.title.toLowerCase().includes(q) || r.markdown.toLowerCase().includes(q)
    )
  }, [resumes, query])

  const startRename = (resume: SavedResume, e: React.MouseEvent) => {
    e.stopPropagation()
    setEditingId(resume.id)
    setEditingTitle(resume.title)
  }

  const commitRename = () => {
    if (!editingId) return
    const trimmed = editingTitle.trim()
    if (trimmed) {
      onRenameResume(editingId, trimmed)
    }
    setEditingId(null)
  }

  const handleImportMdFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        const baseName = file.name.replace(/\.(md|markdown|txt)$/i, '').trim()
        onImportMarkdownAsNew(baseName || '导入的简历', reader.result)
      }
    }
    reader.readAsText(file, 'utf-8')
    e.target.value = ''
  }

  const handleImportPdfFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setImportingPdf(true)
    try {
      const md = await parsePdfToMarkdown(file)
      const baseName = file.name.replace(/\.pdf$/i, '').trim()
      onImportMarkdownAsNew(baseName || 'PDF 导入简历', md)
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'PDF 解析失败，请确认文件未加密且包含可选中文本。'
      onNotify(msg)
    } finally {
      setImportingPdf(false)
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      {/* Top Navigation */}
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur-xs">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-5 sm:px-8">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-900 text-white shadow-xs">
              <FileText className="h-5 w-5" />
            </div>
            <div className="leading-tight">
              <h1 className="text-base font-bold tracking-tight text-slate-900">MD 简历工坊</h1>
              <p className="text-xs text-slate-500">云端账号隔离存储 · 跨设备同步</p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {/* Search */}
            <div className="relative hidden sm:block">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索简历标题或内容..."
                className="h-9 w-56 rounded-lg border border-slate-200 bg-slate-50/70 pr-3 pl-8.5 text-xs text-slate-800 outline-none transition placeholder:text-slate-400 focus:w-64 focus:border-blue-500 focus:bg-white"
              />
            </div>

            {/* Import MD */}
            <input
              ref={mdInputRef}
              type="file"
              accept=".md,.markdown,.txt"
              onChange={handleImportMdFile}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => mdInputRef.current?.click()}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition hover:bg-slate-50 hover:text-slate-900"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>导入 MD</span>
            </button>

            {/* Import PDF */}
            <input
              ref={pdfInputRef}
              type="file"
              accept=".pdf,application/pdf"
              onChange={handleImportPdfFile}
              className="hidden"
            />
            <button
              type="button"
              disabled={importingPdf}
              onClick={() => pdfInputRef.current?.click()}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition hover:bg-slate-50 hover:text-slate-900 disabled:cursor-wait disabled:opacity-60"
            >
              {importingPdf ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600" />
              ) : (
                <FileUp className="h-3.5 w-3.5" />
              )}
              <span>{importingPdf ? '解析中...' : '导入 PDF'}</span>
            </button>

            {/* Create Resume Dropdown */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setCreateMenuOpen((v) => !v)}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 text-xs font-semibold text-white shadow-xs transition hover:bg-slate-800"
              >
                <Plus className="h-4 w-4" />
                <span>新建简历</span>
                <ChevronDown className="h-3.5 w-3.5 opacity-75" />
              </button>

              {createMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-20"
                    onClick={() => setCreateMenuOpen(false)}
                  />
                  <div className="absolute right-0 z-30 mt-2 w-60 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl">
                    <button
                      type="button"
                      onClick={() => {
                        setCreateMenuOpen(false)
                        onCreateResume({ title: '未命名简历', markdown: BLANK_RESUME_MD })
                      }}
                      className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left transition hover:bg-slate-100"
                    >
                      <FilePlus2 className="h-4 w-4 text-slate-500" />
                      <div>
                        <div className="text-xs font-semibold text-slate-800">空白简历</div>
                        <div className="text-[11px] text-slate-500">从简洁骨架开始自由编写</div>
                      </div>
                    </button>

                    <div className="my-1.5 border-t border-slate-100" />
                    <div className="flex items-center gap-1 px-3 py-1 text-[11px] font-medium text-slate-400">
                      <Sparkles className="h-3 w-3 text-amber-500" />
                      <span>从范例模板创建</span>
                    </div>

                    {SAMPLE_TEMPLATES.map((tpl) => (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => {
                          setCreateMenuOpen(false)
                          onCreateResume({
                            title: `${tpl.name}简历`,
                            markdown: tpl.content,
                          })
                        }}
                        className="flex w-full flex-col items-start rounded-lg px-3 py-2 text-left transition hover:bg-slate-100"
                      >
                        <span className="text-xs font-semibold text-slate-800">{tpl.name}</span>
                        <span className="text-[11px] text-slate-500">{tpl.description}</span>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>

            {/* Current user & Logout */}
            <div className="ml-1 flex items-center gap-1.5 border-l border-slate-200 pl-2.5">
              <span
                className="hidden items-center gap-1.5 rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs font-medium text-slate-700 md:inline-flex"
                title={`当前登录账号：${username}`}
              >
                <User className="h-3.5 w-3.5 text-slate-500" />
                <span className="max-w-[96px] truncate">{username}</span>
              </span>
              <button
                type="button"
                onClick={onLogout}
                title="退出登录"
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:bg-rose-50 hover:text-rose-600"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-7xl flex-1 px-5 py-8 sm:px-8">
        {/* Section title */}
        <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold tracking-tight text-slate-900">我的简历</h2>
            <p className="mt-1 text-xs text-slate-500">
              共保存 <span className="font-semibold text-slate-700">{resumes.length}</span> 份简历，每份独立保存排版样式与内容
            </p>
          </div>

          {/* Mobile search */}
          <div className="relative w-full sm:hidden">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索简历..."
              className="h-9 w-full rounded-lg border border-slate-200 bg-white pr-3 pl-8.5 text-xs text-slate-800 outline-none focus:border-blue-500"
            />
          </div>
        </div>

        {/* Resume Cards Grid */}
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {/* Quick-create card */}
          {!query.trim() && (
            <button
              type="button"
              onClick={() => onCreateResume({ title: '未命名简历', markdown: BLANK_RESUME_MD })}
              className="group flex min-h-[340px] flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-300/90 bg-white/60 p-6 text-center transition hover:border-blue-400 hover:bg-blue-50/30"
            >
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-600 transition group-hover:scale-105 group-hover:bg-blue-600 group-hover:text-white">
                <Plus className="h-6 w-6" />
              </div>
              <span className="mt-3.5 text-sm font-semibold text-slate-800">新建空白简历</span>
              <span className="mt-1 text-xs text-slate-500">或点击右上角从范例创建</span>
            </button>
          )}

          {/* Saved resume cards */}
          {filteredResumes.map((resume) => (
            <ResumeCard
              key={resume.id}
              resume={resume}
              isEditing={editingId === resume.id}
              editingTitle={editingTitle}
              onEditingTitleChange={setEditingTitle}
              onCommitRename={commitRename}
              onCancelRename={() => setEditingId(null)}
              onStartRename={(e) => startRename(resume, e)}
              onOpen={() => onOpenResume(resume.id)}
              onDuplicate={(e) => {
                e.stopPropagation()
                onDuplicateResume(resume.id)
              }}
              onDelete={(e) => {
                e.stopPropagation()
                if (window.confirm(`确定要删除「${resume.title}」吗？删除后无法恢复。`)) {
                  onDeleteResume(resume.id)
                }
              }}
            />
          ))}
        </div>

        {filteredResumes.length === 0 && query.trim() && (
          <div className="mt-12 rounded-2xl border border-slate-200 bg-white py-14 text-center">
            <p className="text-sm font-medium text-slate-600">未找到包含「{query}」的简历</p>
            <button
              type="button"
              onClick={() => setQuery('')}
              className="mt-3 text-xs font-medium text-blue-600 hover:underline"
            >
              清除搜索条件
            </button>
          </div>
        )}
      </main>
    </div>
  )
}

interface ResumeCardProps {
  resume: SavedResume
  isEditing: boolean
  editingTitle: string
  onEditingTitleChange: (val: string) => void
  onCommitRename: () => void
  onCancelRename: () => void
  onStartRename: (e: React.MouseEvent) => void
  onOpen: () => void
  onDuplicate: (e: React.MouseEvent) => void
  onDelete: (e: React.MouseEvent) => void
}

const ResumeCard: React.FC<ResumeCardProps> = ({
  resume,
  isEditing,
  editingTitle,
  onEditingTitleChange,
  onCommitRename,
  onCancelRename,
  onStartRename,
  onOpen,
  onDuplicate,
  onDelete,
}) => {
  const html = useMemo(() => markdownToHtml(resume.markdown, true), [resume.markdown])

  const cssVars = {
    '--resume-font': getFontStack(resume.style.fontFamily),
    '--resume-size': `${resume.style.fontSize}px`,
    '--resume-line-height': String(resume.style.lineHeight),
    '--resume-accent': resume.style.accentColor,
    '--resume-text': resume.style.textColor,
    '--resume-padding': `${resume.style.pagePadding}px`,
  } as React.CSSProperties

  return (
    <div
      onClick={onOpen}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !isEditing) onOpen()
      }}
      className="group flex cursor-pointer flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs transition hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-md"
    >
      {/* Live A4 Miniature Thumbnail */}
      <div className="relative aspect-[210/250] w-full overflow-hidden border-b border-slate-100 bg-slate-100/80 p-3">
        <div className="relative h-full w-full overflow-hidden rounded-lg bg-white shadow-xs ring-1 ring-slate-900/5">
          <div
            className="pointer-events-none origin-top-left select-none"
            style={{
              width: '794px',
              transform: 'scale(0.31)',
            }}
          >
            <article
              style={cssVars}
              className={`resume-paper resume-template-${resume.style.template} bg-white`}
            >
              {resume.photo && (
                <div
                  className={`resume-photo-wrapper resume-photo-${resume.photo.position} resume-photo-${resume.photo.shape}`}
                  style={{ width: `${resume.photo.width}px` }}
                >
                  <img src={resume.photo.dataUrl} alt="个人照片" className="resume-photo-img" />
                </div>
              )}
              <div
                className="resume-content"
                dangerouslySetInnerHTML={{ __html: html }}
              />
            </article>
          </div>
          {/* Subtle bottom fade */}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-white/95 to-transparent" />
        </div>

        {/* Hover action overlay badge */}
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-slate-900/0 opacity-0 transition group-hover:bg-slate-900/8 group-hover:opacity-100">
          <span className="rounded-full bg-slate-900/90 px-3.5 py-1.5 text-xs font-medium text-white shadow-sm">
            进入编辑
          </span>
        </div>
      </div>

      {/* Card Footer */}
      <div className="flex flex-1 flex-col justify-between p-3.5">
        <div>
          {isEditing ? (
            <input
              type="text"
              autoFocus
              value={editingTitle}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => onEditingTitleChange(e.target.value)}
              onBlur={onCommitRename}
              onKeyDown={(e) => {
                e.stopPropagation()
                if (e.key === 'Enter') onCommitRename()
                if (e.key === 'Escape') onCancelRename()
              }}
              className="w-full rounded-md border border-blue-500 bg-white px-2 py-0.5 text-sm font-semibold text-slate-900 outline-none"
            />
          ) : (
            <h3
              className="truncate text-sm font-semibold text-slate-900"
              title={resume.title}
            >
              {resume.title}
            </h3>
          )}

          <div className="mt-1.5 flex items-center gap-2 text-[11px] text-slate-500">
            <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 font-medium text-slate-600">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: resume.style.accentColor }}
              />
              {TEMPLATE_LABELS[resume.style.template]}
            </span>
            <span>·</span>
            <span>{formatRelativeTime(resume.updatedAt)}</span>
          </div>
        </div>

        {/* Actions */}
        <div className="mt-3 flex items-center justify-end gap-1 border-t border-slate-100 pt-2.5">
          <button
            type="button"
            title="重命名"
            onClick={onStartRename}
            className="flex h-7 w-7 items-center justify-center rounded-md text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
          >
            <Pencil className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="复制副本"
            onClick={onDuplicate}
            className="flex h-7 w-7 items-center justify-center rounded-md text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
          >
            <Copy className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="删除简历"
            onClick={onDelete}
            className="flex h-7 w-7 items-center justify-center rounded-md text-slate-500 transition hover:bg-rose-50 hover:text-rose-600"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  )
}
