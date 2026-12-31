import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { AuthPage } from './components/AuthPage'
import { ChangelogModal } from './components/ChangelogModal'
import { HomePage } from './components/HomePage'
import { ResumePreview } from './components/ResumePreview'
import { StyleBar } from './components/StyleBar'
import { TopBar } from './components/TopBar'
import { CURRENT_VERSION } from './data/changelog'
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
import { extractResumeFilename, generateDailyResumeTitle } from './utils/markdown'

const EditorPane = lazy(() =>
  import('./components/EditorPane').then((m) => ({ default: m.EditorPane }))
)

const STORAGE_MODE_KEY = 'md-resume:mode:v1'
const STORAGE_SEEN_VERSION_KEY = 'md-resume:seen-version:v1'
const MAX_HISTORY = 100
const HISTORY_COALESCE_MS = 500
const AUTOSAVE_DEBOUNCE_MS = 500

function hasUnseenVersion(): boolean {
  try {
    return localStorage.getItem(STORAGE_SEEN_VERSION_KEY) !== CURRENT_VERSION
  } catch {
    return false
  }
}

function markVersionAsSeen(): void {
  try {
    localStorage.setItem(STORAGE_SEEN_VERSION_KEY, CURRENT_VERSION)
  } catch {
    // ignore
  }
}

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
  const resumesRef = useRef<SavedResume[]>([])
  const [activeResumeId, setActiveResumeId] = useState<string | null>(null)
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'error'>('saved')

  const [editorMode, setEditorMode] = useState<EditorMode>(loadStoredMode)
  const [showStyleBar, setShowStyleBar] = useState<boolean>(true)
  const [splitPercent, setSplitPercent] = useState<number>(46)
  const [toast, setToast] = useState<string | null>(null)
  const [changelogOpen, setChangelogOpen] = useState<boolean>(hasUnseenVersion)
  const [isAutoChangelog, setIsAutoChangelog] = useState<boolean>(hasUnseenVersion)
  const [hasUnreadChangelog, setHasUnreadChangelog] = useState<boolean>(hasUnseenVersion)
  const isDraggingRef = useRef<boolean>(false)
  const workspaceRef = useRef<HTMLDivElement>(null)

  const pendingSaveTimerRef = useRef<number | null>(null)
  const pendingResumeRef = useRef<SavedResume | null>(null)
  const lastFailedResumeRef = useRef<SavedResume | null>(null)

  // Shared undo/redo history for the currently opened resume
  const markdownRef = useRef<string>('')
  const pastRef = useRef<string[]>([])
  const futureRef = useRef<string[]>([])
  const lastEditTimeRef = useRef<number>(0)
  const [globalHistory, setGlobalHistory] = useState({ canUndo: false, canRedo: false })

  const syncGlobalHistory = useCallback(() => {
    setGlobalHistory({
      canUndo: pastRef.current.length > 0,
      canRedo: futureRef.current.length > 0,
    })
  }, [])

  const resetHistoryForResume = useCallback((markdown: string) => {
    markdownRef.current = markdown
    pastRef.current = []
    futureRef.current = []
    lastEditTimeRef.current = 0
    setGlobalHistory({ canUndo: false, canRedo: false })
  }, [])

  const setResumesSynced = useCallback(
    (updater: SavedResume[] | ((prev: SavedResume[]) => SavedResume[])) => {
      const next = typeof updater === 'function' ? updater(resumesRef.current) : updater
      resumesRef.current = next
      setResumes(next)
      return next
    },
    []
  )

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
      setResumesSynced(list)
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setUser(null)
        setResumesSynced([])
        setActiveResumeId(null)
      } else {
        showToast('加载简历列表失败，请刷新重试')
      }
    }
  }, [setResumesSynced, showToast])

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

  const flushPendingSave = useCallback(
    async (options?: { keepalive?: boolean; showSuccessToast?: boolean }) => {
      if (pendingSaveTimerRef.current !== null) {
        window.clearTimeout(pendingSaveTimerRef.current)
        pendingSaveTimerRef.current = null
      }
      const toSave = pendingResumeRef.current || lastFailedResumeRef.current
      if (!toSave) {
        if (options?.showSuccessToast) showToast('当前内容已是最新状态')
        return
      }
      pendingResumeRef.current = null
      try {
        setSaveStatus('saving')
        await updateResumeApi(
          toSave.id,
          {
            title: toSave.title,
            markdown: toSave.markdown,
            style: toSave.style,
            photo: toSave.photo ?? null,
          },
          { keepalive: options?.keepalive }
        )
        lastFailedResumeRef.current = null
        setSaveStatus('saved')
        if (options?.showSuccessToast) showToast('已保存到云端')
      } catch (err) {
        lastFailedResumeRef.current = toSave
        setSaveStatus('error')
        if (err instanceof ApiError && err.status === 401) {
          setUser(null)
          setActiveResumeId(null)
          showToast('登录已过期，请重新登录')
        }
      }
    },
    [showToast]
  )

  // Flush unsaved edits cleanly if the user closes or refreshes the tab
  useEffect(() => {
    const handleBeforeUnload = () => {
      if (pendingResumeRef.current) {
        void flushPendingSave({ keepalive: true })
      }
    }
    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [flushPendingSave])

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

  const openResumeById = useCallback(
    (id: string) => {
      const target = resumesRef.current.find((r) => r.id === id)
      if (!target) return
      resetHistoryForResume(target.markdown)
      setSaveStatus('saved')
      setActiveResumeId(id)
    },
    [resetHistoryForResume]
  )

  const updateActiveResume = useCallback(
    (updater: (resume: SavedResume) => SavedResume) => {
      if (!activeResumeId) return
      const current = resumesRef.current.find((item) => item.id === activeResumeId)
      if (!current) return
      const nextRecord: SavedResume = { ...updater(current), updatedAt: Date.now() }
      setResumesSynced((prev) =>
        prev.map((item) => (item.id === activeResumeId ? nextRecord : item))
      )
      scheduleCloudSave(nextRecord)
    },
    [activeResumeId, scheduleCloudSave, setResumesSynced]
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
      syncGlobalHistory()
    },
    [updateActiveResume, syncGlobalHistory]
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
    syncGlobalHistory()
    return true
  }, [activeResumeId, updateActiveResume, syncGlobalHistory])

  const handleGlobalRedo = useCallback((): boolean => {
    if (!activeResumeId || futureRef.current.length === 0) return false
    const next = futureRef.current[0]
    const current = markdownRef.current
    futureRef.current = futureRef.current.slice(1)
    pastRef.current = [...pastRef.current.slice(-(MAX_HISTORY - 1)), current]
    markdownRef.current = next
    updateActiveResume((r) => ({ ...r, markdown: next }))
    lastEditTimeRef.current = 0
    syncGlobalHistory()
    return true
  }, [activeResumeId, updateActiveResume, syncGlobalHistory])

  // Global shortcuts in editor view: Ctrl+S (save immediately), Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z
  useEffect(() => {
    if (!activeResumeId) return
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey
      if (!mod) return
      const key = e.key.toLowerCase()

      if (key === 's') {
        e.preventDefault()
        void flushPendingSave({ showSuccessToast: true })
        return
      }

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
  }, [activeResumeId, flushPendingSave, handleGlobalUndo, handleGlobalRedo])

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
    setResumesSynced([])
    setActiveResumeId(null)
    resetHistoryForResume('')
    showToast('已退出登录')
  }, [flushPendingSave, resetHistoryForResume, setResumesSynced, showToast])

  // Home page handlers
  const handleCreateResume = useCallback(
    async (params?: { title?: string; markdown?: string }) => {
      try {
        const autoTitle = generateDailyResumeTitle(resumesRef.current.map((r) => r.title))
        const created = await createResumeApi({
          title: autoTitle,
          markdown: params?.markdown,
        })
        setResumesSynced((prev) => [created, ...prev])
        resetHistoryForResume(created.markdown)
        setSaveStatus('saved')
        setActiveResumeId(created.id)
        showToast(`已创建「${created.title}」`)
      } catch (err) {
        showToast(err instanceof Error ? err.message : '创建失败')
      }
    },
    [resetHistoryForResume, setResumesSynced, showToast]
  )

  const handleDuplicateResume = useCallback(
    async (id: string) => {
      const source = resumesRef.current.find((r) => r.id === id)
      if (!source) return
      try {
        const autoTitle = generateDailyResumeTitle(resumesRef.current.map((r) => r.title))
        const copy = await createResumeApi({
          title: autoTitle,
          markdown: source.markdown,
          style: source.style,
          photo: source.photo,
        })
        setResumesSynced((prev) => [copy, ...prev])
        showToast(`已复制「${copy.title}」`)
      } catch (err) {
        showToast(err instanceof Error ? err.message : '复制失败')
      }
    },
    [setResumesSynced, showToast]
  )

  const handleRenameResumeById = useCallback(
    async (id: string, title: string) => {
      setResumesSynced((prev) =>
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
    [setResumesSynced, showToast]
  )

  const handleDeleteResume = useCallback(
    async (id: string) => {
      try {
        await deleteResumeApi(id)
        setResumesSynced((prev) => prev.filter((item) => item.id !== id))
        if (activeResumeId === id) {
          setActiveResumeId(null)
          resetHistoryForResume('')
        }
        showToast('已删除简历')
      } catch (err) {
        showToast(err instanceof Error ? err.message : '删除失败')
      }
    },
    [activeResumeId, resetHistoryForResume, setResumesSynced, showToast]
  )

  const handleImportAsNew = useCallback(
    async (payload: {
      title: string
      markdown: string
      style?: Partial<ResumeStyle>
      photo?: ResumePhoto
      toastMessage?: string
    }) => {
      try {
        const autoTitle = generateDailyResumeTitle(resumesRef.current.map((r) => r.title))
        const created = await createResumeApi({
          title: autoTitle,
          markdown: payload.markdown,
          style: payload.style,
          photo: payload.photo,
        })
        setResumesSynced((prev) => [created, ...prev])
        resetHistoryForResume(created.markdown)
        setSaveStatus('saved')
        setActiveResumeId(created.id)
        showToast(payload.toastMessage || `已导入并命名为「${created.title}」`)
      } catch (err) {
        showToast(err instanceof Error ? err.message : '导入失败')
      }
    },
    [resetHistoryForResume, setResumesSynced, showToast]
  )

  const handleMigrateLocalResumes = useCallback(
    async (localList: SavedResume[]) => {
      let importedCount = 0
      for (const item of localList) {
        try {
          const created = await createResumeApi({
            title: item.title,
            markdown: item.markdown,
            style: item.style,
            photo: item.photo,
          })
          setResumesSynced((prev) => [created, ...prev])
          importedCount++
        } catch {
          // continue importing remaining items
        }
      }
      if (importedCount > 0) {
        showToast(`已成功将 ${importedCount} 份本地简历迁移到当前账号`)
      } else {
        showToast('迁移失败，请稍后重试')
      }
    },
    [setResumesSynced, showToast]
  )

  // Editor handlers
  const handleBackHome = useCallback(async () => {
    await flushPendingSave()
    setActiveResumeId(null)
    resetHistoryForResume('')
  }, [flushPendingSave, resetHistoryForResume])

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
    (payload: {
      markdown: string
      sourceLabel: string
      style?: Partial<ResumeStyle>
      photo?: ResumePhoto
      toastMessage?: string
    }) => {
      commitMarkdown(payload.markdown, { immediate: true })
      if (payload.style || payload.photo) {
        updateActiveResume((r) => ({
          ...r,
          style: payload.style ? { ...r.style, ...payload.style } : r.style,
          photo: payload.photo ?? r.photo,
        }))
      }
      showToast(
        payload.toastMessage || `已成功导入 ${payload.sourceLabel} 简历（可按 Ctrl+Z 撤回）`
      )
    },
    [commitMarkdown, showToast, updateActiveResume]
  )

  const handleExportMarkdown = useCallback(() => {
    if (!activeResume) return
    const filename = `${extractResumeFilename(activeResume.markdown, activeResume.title)}.md`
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
    document.title = extractResumeFilename(activeResume.markdown, activeResume.title)
    window.print()
    window.setTimeout(() => {
      document.title = prevTitle
    }, 500)
  }, [activeResume])

  const handleOpenChangelog = useCallback(() => {
    setIsAutoChangelog(false)
    setChangelogOpen(true)
  }, [])

  const handleCloseChangelog = useCallback(() => {
    markVersionAsSeen()
    setHasUnreadChangelog(false)
    setChangelogOpen(false)
  }, [])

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
          securityQuestion={user.securityQuestion}
          resumes={resumes}
          onLogout={handleLogout}
          onSecurityQuestionUpdated={(q) =>
            setUser((prev) => (prev ? { ...prev, securityQuestion: q } : prev))
          }
          onOpenResume={openResumeById}
          onCreateResume={handleCreateResume}
          onDuplicateResume={handleDuplicateResume}
          onRenameResume={handleRenameResumeById}
          onDeleteResume={handleDeleteResume}
          onImportAsNew={handleImportAsNew}
          onMigrateLocalResumes={handleMigrateLocalResumes}
          hasUnreadChangelog={hasUnreadChangelog}
          onOpenChangelog={handleOpenChangelog}
          onNotify={showToast}
        />
      ) : (
        <div className="app-shell flex h-screen flex-col overflow-hidden bg-slate-50">
          <TopBar
            resumeTitle={activeResume.title}
            saveStatus={saveStatus}
            onRetrySave={() => void flushPendingSave({ showSuccessToast: true })}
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
              <Suspense
                fallback={
                  <div className="flex h-full items-center justify-center border-r border-slate-200 bg-white text-xs text-slate-400">
                    <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                    <span>正在加载编辑器...</span>
                  </div>
                }
              >
                <EditorPane
                  key={activeResume.id}
                  mode={editorMode}
                  onModeChange={setEditorMode}
                  markdown={activeResume.markdown}
                  onChange={(val, skipHistory) => commitMarkdown(val, { skipHistory })}
                  canGlobalUndo={globalHistory.canUndo}
                  canGlobalRedo={globalHistory.canRedo}
                  onGlobalUndo={handleGlobalUndo}
                  onGlobalRedo={handleGlobalRedo}
                />
              </Suspense>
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
                onPhotoChange={handlePhotoChange}
              />
            </div>
          </main>
        </div>
      )}

      {/* Update Changelog Modal */}
      {changelogOpen && (
        <ChangelogModal
          isAutoPopup={isAutoChangelog}
          onClose={handleCloseChangelog}
        />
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
