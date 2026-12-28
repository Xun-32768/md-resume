import { useCallback, useEffect, useRef, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { AuthPage } from './components/AuthPage'
import { EditorPane } from './components/EditorPane'
import { HomePage } from './components/HomePage'
import { ResumePreview } from './components/ResumePreview'
import { StyleBar } from './components/StyleBar'
import { TopBar } from './components/TopBar'
import {
  DEFAULT_STYLE,
  type EditorMode,
  type ResumePhoto,
  type ResumeStyle,
  type SavedResume,
} from './types/resume'
import {
  ApiError,
  createResumeApi,
  deleteResumeApi,
  fetchCurrentUser,
  fetchResumes,
  logoutAccount,
  updateResumeApi,
  type AuthUser,
} from './utils/api'
import { extractResumeFilename } from './utils/markdown'

const STORAGE_MODE_KEY = 'md-resume:mode:v1'
const MAX_HISTORY = 100
const HISTORY_COALESCE_MS = 500
const AUTOSAVE_DEBOUNCE_MS = 500

function loadStoredMode(): EditorMode {
  try {
    const saved = localStorage.getItem(STORAGE_MODE_KEY)
    return saved === 'code' ? 'code' : 'wysiwyg'
  } catch {
    return 'wysiwyg'
  }
}

export function App() {
  const [authLoading, setAuthLoading] = useState(true)
  const [user, setUser] = useState<AuthUser | null>(null)
  const [inviteRequired, setInviteRequired] = useState(false)

  const [resumes, setResumes] = useState<SavedResume[]>([])
  const [activeResumeId, setActiveResumeId] = useState<string | null>(null)
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'error'>('saved')

  const [editorMode, setEditorMode] = useState<EditorMode>(loadStoredMode)
  const [showStyleBar, setShowStyleBar] = useState<boolean>(true)
  const [splitPercent, setSplitPercent] = useState<number>(46)
  const [toast, setToast] = useState<string | null>(null)
  const isDraggingRef = useRef<boolean>(false)
  const workspaceRef = useRef<HTMLDivElement>(null)

  const pendingSaveTimerRef = useRef<number | null>(null)
  const pendingResumeRef = useRef<SavedResume | null>(null)

  const activeResume = activeResumeId
    ? resumes.find((r) => r.id === activeResumeId) ?? null
    : null

  const showToast = useCallback((msg: string) => {
    setToast(msg)
    window.setTimeout(() => {
      setToast((current) => (current === msg ? null : current))
    }, 2600)
  }, [])

  const loadUserResumes = useCallback(async () => {
    try {
      const list = await fetchResumes()
      setResumes(list)
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setUser(null)
        setResumes([])
        setActiveResumeId(null)
      } else {
        showToast('加载简历列表失败，请刷新重试')
      }
    }
  }, [showToast])

  // Check authentication on mount
  useEffect(() => {
    let cancelled = false
    fetchCurrentUser()
      .then(async ({ user: currentUser, inviteRequired: reqInvite }) => {
        if (cancelled) return
        setInviteRequired(reqInvite)
        setUser(currentUser)
        if (currentUser) {
          await loadUserResumes()
        }
      })
      .catch(() => {
        if (!cancelled) {
          showToast('无法连接服务器，请确认后端服务已启动')
        }
      })
      .finally(() => {
        if (!cancelled) setAuthLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [loadUserResumes, showToast])

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_MODE_KEY, editorMode)
    } catch {
      // ignore
    }
  }, [editorMode])

  const flushPendingSave = useCallback(async () => {
    if (pendingSaveTimerRef.current !== null) {
      window.clearTimeout(pendingSaveTimerRef.current)
      pendingSaveTimerRef.current = null
    }
    const toSave = pendingResumeRef.current
    if (!toSave) return
    pendingResumeRef.current = null
    try {
      setSaveStatus('saving')
      await updateResumeApi(toSave.id, {
        title: toSave.title,
        markdown: toSave.markdown,
        style: toSave.style,
        photo: toSave.photo ?? null,
      })
      setSaveStatus('saved')
    } catch (err) {
      setSaveStatus('error')
      if (err instanceof ApiError && err.status === 401) {
        setUser(null)
        setActiveResumeId(null)
        showToast('登录已过期，请重新登录')
      }
    }
  }, [showToast])

  const scheduleCloudSave = useCallback(
    (updated: SavedResume) => {
      pendingResumeRef.current = updated
      setSaveStatus('saving')
      if (pendingSaveTimerRef.current !== null) {
        window.clearTimeout(pendingSaveTimerRef.current)
      }
      pendingSaveTimerRef.current = window.setTimeout(() => {
        void flushPendingSave()
      }, AUTOSAVE_DEBOUNCE_MS)
    },
    [flushPendingSave]
  )

  // Shared undo/redo history for the currently opened resume
  const markdownRef = useRef<string>(activeResume?.markdown ?? '')
  const pastRef = useRef<string[]>([])
  const futureRef = useRef<string[]>([])
  const lastEditTimeRef = useRef<number>(0)
  const [historyVersion, setHistoryVersion] = useState<number>(0)

  useEffect(() => {
    markdownRef.current = activeResume?.markdown ?? ''
    pastRef.current = []
    futureRef.current = []
    lastEditTimeRef.current = 0
    setHistoryVersion((v) => v + 1)
  }, [activeResumeId])

  const updateActiveResume = useCallback(
    (updater: (resume: SavedResume) => SavedResume) => {
      if (!activeResumeId) return
      let nextRecord: SavedResume | null = null
      setResumes((prev) =>
        prev.map((item) => {
          if (item.id !== activeResumeId) return item
          nextRecord = { ...updater(item), updatedAt: Date.now() }
          return nextRecord
        })
      )
      if (nextRecord) {
        scheduleCloudSave(nextRecord)
      }
    },
    [activeResumeId, scheduleCloudSave]
  )

  const commitMarkdown = useCallback(
    (next: string, options?: { immediate?: boolean; skipHistory?: boolean }) => {
      const prev = markdownRef.current
      if (prev === next) return
      markdownRef.current = next
      updateActiveResume((r) => ({ ...r, markdown: next }))

      if (options?.skipHistory) return

      const now = Date.now()
      const immediate = options?.immediate ?? false
      const shouldPush =
        immediate ||
        now - lastEditTimeRef.current > HISTORY_COALESCE_MS ||
        pastRef.current.length === 0
      if (shouldPush) {
        pastRef.current = [...pastRef.current.slice(-(MAX_HISTORY - 1)), prev]
      }
      futureRef.current = []
      lastEditTimeRef.current = immediate ? 0 : now
      setHistoryVersion((v) => v + 1)
    },
    [updateActiveResume]
  )

  const handleGlobalUndo = useCallback((): boolean => {
    if (!activeResumeId || pastRef.current.length === 0) return false
    const previous = pastRef.current[pastRef.current.length - 1]
    const current = markdownRef.current
    pastRef.current = pastRef.current.slice(0, -1)
    futureRef.current = [current, ...futureRef.current.slice(0, MAX_HISTORY - 1)]
    markdownRef.current = previous
    updateActiveResume((r) => ({ ...r, markdown: previous }))
    lastEditTimeRef.current = 0
    setHistoryVersion((v) => v + 1)
    return true
  }, [activeResumeId, updateActiveResume])

  const handleGlobalRedo = useCallback((): boolean => {
    if (!activeResumeId || futureRef.current.length === 0) return false
    const next = futureRef.current[0]
    const current = markdownRef.current
    futureRef.current = futureRef.current.slice(1)
    pastRef.current = [...pastRef.current.slice(-(MAX_HISTORY - 1)), current]
    markdownRef.current = next
    updateActiveResume((r) => ({ ...r, markdown: next }))
    lastEditTimeRef.current = 0
    setHistoryVersion((v) => v + 1)
    return true
  }, [activeResumeId, updateActiveResume])

  const canGlobalUndo = historyVersion >= 0 && pastRef.current.length > 0
  const canGlobalRedo = historyVersion >= 0 && futureRef.current.length > 0

  // Global Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z when in editor view
  useEffect(() => {
    if (!activeResumeId) return
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey
      if (!mod) return
      const key = e.key.toLowerCase()
      const isUndo = key === 'z' && !e.shiftKey
      const isRedo = (key === 'z' && e.shiftKey) || key === 'y'
      if (!isUndo && !isRedo) return

      const active = document.activeElement as HTMLElement | null
      const inEditable =
        active &&
        (active.tagName === 'TEXTAREA' ||
          active.tagName === 'INPUT' ||
          active.isContentEditable)
      if (inEditable) return

      if (isUndo && handleGlobalUndo()) {
        e.preventDefault()
      } else if (isRedo && handleGlobalRedo()) {
        e.preventDefault()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [activeResumeId, handleGlobalUndo, handleGlobalRedo])

  // Auth handlers
  const handleAuthSuccess = useCallback(
    async (authedUser: AuthUser) => {
      setUser(authedUser)
      await loadUserResumes()
      showToast(`欢迎回来，${authedUser.username}`)
    },
    [loadUserResumes, showToast]
  )

  const handleLogout = useCallback(async () => {
    await flushPendingSave()
    try {
      await logoutAccount()
    } catch {
      // ignore network error on logout
    }
    setUser(null)
    setResumes([])
    setActiveResumeId(null)
    showToast('已退出登录')
  }, [flushPendingSave, showToast])

  // Home page handlers
  const handleCreateResume = useCallback(
    async (params?: { title?: string; markdown?: string }) => {
      try {
        const created = await createResumeApi({
          title: params?.title,
          markdown: params?.markdown,
        })
        setResumes((prev) => [created, ...prev])
        setActiveResumeId(created.id)
        showToast(`已创建「${created.title}」`)
      } catch (err) {
        showToast(err instanceof Error ? err.message : '创建失败')
      }
    },
    [showToast]
  )

  const handleDuplicateResume = useCallback(
    async (id: string) => {
      const source = resumes.find((r) => r.id === id)
      if (!source) return
      try {
        const copy = await createResumeApi({
          title: `${source.title}（副本）`,
          markdown: source.markdown,
          style: source.style,
          photo: source.photo,
        })
        setResumes((prev) => [copy, ...prev])
        showToast(`已复制「${copy.title}」`)
      } catch (err) {
        showToast(err instanceof Error ? err.message : '复制失败')
      }
    },
    [resumes, showToast]
  )

  const handleRenameResumeById = useCallback(
    async (id: string, title: string) => {
      setResumes((prev) =>
        prev.map((item) =>
          item.id === id ? { ...item, title, updatedAt: Date.now() } : item
        )
      )
      try {
        await updateResumeApi(id, { title })
      } catch (err) {
        showToast(err instanceof Error ? err.message : '重命名保存失败')
      }
    },
    [showToast]
  )

  const handleDeleteResume = useCallback(
    async (id: string) => {
      try {
        await deleteResumeApi(id)
        setResumes((prev) => prev.filter((item) => item.id !== id))
        if (activeResumeId === id) {
          setActiveResumeId(null)
        }
        showToast('已删除简历')
      } catch (err) {
        showToast(err instanceof Error ? err.message : '删除失败')
      }
    },
    [activeResumeId, showToast]
  )

  const handleImportMarkdownAsNew = useCallback(
    async (title: string, content: string) => {
      try {
        const created = await createResumeApi({ title, markdown: content })
        setResumes((prev) => [created, ...prev])
        setActiveResumeId(created.id)
        showToast(`已导入并创建「${created.title}」`)
      } catch (err) {
        showToast(err instanceof Error ? err.message : '导入失败')
      }
    },
    [showToast]
  )

  // Editor handlers
  const handleBackHome = useCallback(async () => {
    await flushPendingSave()
    setActiveResumeId(null)
  }, [flushPendingSave])

  const handleStylePatch = useCallback(
    (patch: Partial<ResumeStyle>) => {
      updateActiveResume((r) => ({ ...r, style: { ...r.style, ...patch } }))
    },
    [updateActiveResume]
  )

  const handlePhotoChange = useCallback(
    (photo: ResumePhoto | undefined) => {
      updateActiveResume((r) => ({ ...r, photo }))
    },
    [updateActiveResume]
  )

  const handleResetStyle = useCallback(() => {
    updateActiveResume((r) => ({ ...r, style: DEFAULT_STYLE }))
    showToast('已重置为默认排版样式')
  }, [updateActiveResume, showToast])

  const handleSelectTemplate = useCallback(
    (content: string) => {
      commitMarkdown(content, { immediate: true })
      showToast('已载入简历范例（可按 Ctrl+Z 撤回）')
    },
    [commitMarkdown, showToast]
  )

  const handleImportContent = useCallback(
    (content: string, sourceLabel: string) => {
      commitMarkdown(content, { immediate: true })
      showToast(`已成功导入 ${sourceLabel} 简历（可按 Ctrl+Z 撤回）`)
    },
    [commitMarkdown, showToast]
  )

  const handleExportMarkdown = useCallback(() => {
    if (!activeResume) return
    const baseName = activeResume.title.trim() || extractResumeFilename(activeResume.markdown)
    const filename = `${baseName.replace(/[\\/:*?"<>|]/g, '')}.md`
    const blob = new Blob([activeResume.markdown], { type: 'text/markdown;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
    showToast(`已导出 ${filename}`)
  }, [activeResume, showToast])

  const handleExportPdf = useCallback(() => {
    if (!activeResume) return
    const prevTitle = document.title
    document.title = activeResume.title.trim() || extractResumeFilename(activeResume.markdown)
    window.print()
    window.setTimeout(() => {
      document.title = prevTitle
    }, 500)
  }, [activeResume])

  // Split pane dragging
  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isDraggingRef.current || !workspaceRef.current) return
      const rect = workspaceRef.current.getBoundingClientRect()
      const percent = ((e.clientX - rect.left) / rect.width) * 100
      setSplitPercent(Math.min(68, Math.max(30, percent)))
    }
    const handleMouseUp = () => {
      if (!isDraggingRef.current) return
      isDraggingRef.current = false
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }
    window.addEventListener('mousemove', handleMouseMove)
    window.addEventListener('mouseup', handleMouseUp)
    return () => {
      window.removeEventListener('mousemove', handleMouseMove)
      window.removeEventListener('mouseup', handleMouseUp)
    }
  }, [])

  const startResizing = () => {
    isDraggingRef.current = true
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
  }

  if (authLoading) {
    return (
      <div className="flex h-screen items-center justify-center bg-slate-50 text-slate-500">
        <Loader2 className="mr-2 h-5 w-5 animate-spin text-slate-700" />
        <span className="text-sm">正在加载...</span>
      </div>
    )
  }

  if (!user) {
    return (
      <>
        <AuthPage inviteRequired={inviteRequired} onSuccess={handleAuthSuccess} />
        {toast && (
          <div className="no-print pointer-events-none fixed right-5 bottom-5 z-50 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white shadow-lg">
            {toast}
          </div>
        )}
      </>
    )
  }

  return (
    <>
      {!activeResume ? (
        <HomePage
          username={user.username}
          resumes={resumes}
          onLogout={handleLogout}
          onOpenResume={(id) => setActiveResumeId(id)}
          onCreateResume={handleCreateResume}
          onDuplicateResume={handleDuplicateResume}
          onRenameResume={handleRenameResumeById}
          onDeleteResume={handleDeleteResume}
          onImportMarkdownAsNew={handleImportMarkdownAsNew}
          onNotify={showToast}
        />
      ) : (
        <div className="app-shell flex h-screen flex-col overflow-hidden bg-slate-50">
          <TopBar
            resumeTitle={activeResume.title}
            saveStatus={saveStatus}
            onRenameResume={(title) => handleRenameResumeById(activeResume.id, title)}
            onBackHome={handleBackHome}
            showStyleBar={showStyleBar}
            onToggleStyleBar={() => setShowStyleBar((v) => !v)}
            onSelectTemplate={handleSelectTemplate}
            onImportContent={handleImportContent}
            onNotify={showToast}
            onExportMarkdown={handleExportMarkdown}
            onExportPdf={handleExportPdf}
          />

          {showStyleBar && (
            <StyleBar
              style={activeResume.style}
              photo={activeResume.photo}
              onChange={handleStylePatch}
              onPhotoChange={handlePhotoChange}
              onNotify={showToast}
              onReset={handleResetStyle}
            />
          )}

          <main
            ref={workspaceRef}
            className="workspace-main flex min-h-0 flex-1 flex-col lg:flex-row"
          >
            {/* Left: Markdown Editor (WYSIWYG / Code) */}
            <div
              className="editor-pane-wrapper min-h-[45vh] min-w-0 lg:h-full lg:min-h-0"
              style={{ flexBasis: `${splitPercent}%`, flexShrink: 0 }}
            >
              <EditorPane
                key={activeResume.id}
                mode={editorMode}
                onModeChange={setEditorMode}
                markdown={activeResume.markdown}
                onChange={(val, skipHistory) => commitMarkdown(val, { skipHistory })}
                canGlobalUndo={canGlobalUndo}
                canGlobalRedo={canGlobalRedo}
                onGlobalUndo={handleGlobalUndo}
                onGlobalRedo={handleGlobalRedo}
              />
            </div>

            {/* Draggable Divider (desktop) */}
            <div
              role="separator"
              aria-orientation="vertical"
              title="拖动调整左右宽度"
              onMouseDown={startResizing}
              className="split-resizer hidden w-1.5 shrink-0 cursor-col-resize bg-slate-200/70 transition hover:bg-blue-400 lg:block"
            />

            {/* Right: A4 Resume Preview */}
            <div className="min-h-[55vh] min-w-0 flex-1 lg:h-full lg:min-h-0">
              <ResumePreview
                markdown={activeResume.markdown}
                style={activeResume.style}
                photo={activeResume.photo}
              />
            </div>
          </main>
        </div>
      )}

      {/* Toast notification */}
      {toast && (
        <div className="no-print pointer-events-none fixed right-5 bottom-5 z-50 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white shadow-lg">
          {toast}
        </div>
      )}
    </>
  )
}

export default App
