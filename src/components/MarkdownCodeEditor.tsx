import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  Bold,
  CalendarRange,
  Code,
  Columns3,
  Heading1,
  Heading2,
  Heading3,
  Italic,
  Link2,
  List,
  ListOrdered,
  Minus,
  Quote,
  Redo2,
  Undo2,
} from 'lucide-react'

interface Snapshot {
  value: string
  start: number
  end: number
}

interface MarkdownCodeEditorProps {
  value: string
  onChange: (value: string, skipHistory?: boolean) => void
  canGlobalUndo?: boolean
  canGlobalRedo?: boolean
  onGlobalUndo?: () => boolean
  onGlobalRedo?: () => boolean
}

const MAX_LOCAL_HISTORY = 100
const TYPING_COALESCE_MS = 400

export const MarkdownCodeEditor: React.FC<MarkdownCodeEditorProps> = ({
  value,
  onChange,
  canGlobalUndo = false,
  canGlobalRedo = false,
  onGlobalUndo,
  onGlobalRedo,
}) => {
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const pastRef = useRef<Snapshot[]>([])
  const futureRef = useRef<Snapshot[]>([])
  const lastTypingRef = useRef<number>(0)
  const lastValueRef = useRef<string>(value)
  const [localHistory, setLocalHistory] = useState({ canUndo: false, canRedo: false })

  const syncHistoryState = useCallback(() => {
    setLocalHistory({
      canUndo: pastRef.current.length > 0,
      canRedo: futureRef.current.length > 0,
    })
  }, [])

  // Keep lastValueRef synced when value changes externally (e.g. template load)
  useEffect(() => {
    lastValueRef.current = value
  }, [value])

  const pushSnapshot = useCallback((snapshot: Snapshot, immediate: boolean) => {
    const now = Date.now()
    const shouldPush =
      immediate ||
      pastRef.current.length === 0 ||
      now - lastTypingRef.current > TYPING_COALESCE_MS

    if (shouldPush) {
      pastRef.current = [...pastRef.current.slice(-(MAX_LOCAL_HISTORY - 1)), snapshot]
    }
    futureRef.current = []
    lastTypingRef.current = immediate ? 0 : now
    syncHistoryState()
  }, [syncHistoryState])

  const applyEdit = useCallback(
    (nextValue: string, nextStart: number, nextEnd: number, immediate = true) => {
      const el = textareaRef.current
      const prevStart = el?.selectionStart ?? value.length
      const prevEnd = el?.selectionEnd ?? value.length
      pushSnapshot({ value, start: prevStart, end: prevEnd }, immediate)
      lastValueRef.current = nextValue
      onChange(nextValue)
      requestAnimationFrame(() => {
        if (!el) return
        el.focus()
        el.setSelectionRange(nextStart, nextEnd)
      })
    },
    [value, onChange, pushSnapshot]
  )

  const handleUndo = useCallback(() => {
    const el = textareaRef.current
    if (pastRef.current.length > 0) {
      const previous = pastRef.current[pastRef.current.length - 1]
      pastRef.current = pastRef.current.slice(0, -1)
      futureRef.current = [
        {
          value,
          start: el?.selectionStart ?? value.length,
          end: el?.selectionEnd ?? value.length,
        },
        ...futureRef.current.slice(0, MAX_LOCAL_HISTORY - 1),
      ]
      lastTypingRef.current = 0
      lastValueRef.current = previous.value
      syncHistoryState()
      onChange(previous.value, true)
      requestAnimationFrame(() => {
        if (!el) return
        el.focus()
        el.setSelectionRange(previous.start, previous.end)
      })
      return
    }
    onGlobalUndo?.()
  }, [value, onChange, onGlobalUndo, syncHistoryState])

  const handleRedo = useCallback(() => {
    const el = textareaRef.current
    if (futureRef.current.length > 0) {
      const next = futureRef.current[0]
      futureRef.current = futureRef.current.slice(1)
      pastRef.current = [
        ...pastRef.current.slice(-(MAX_LOCAL_HISTORY - 1)),
        {
          value,
          start: el?.selectionStart ?? value.length,
          end: el?.selectionEnd ?? value.length,
        },
      ]
      lastTypingRef.current = 0
      lastValueRef.current = next.value
      syncHistoryState()
      onChange(next.value, true)
      requestAnimationFrame(() => {
        if (!el) return
        el.focus()
        el.setSelectionRange(next.start, next.end)
      })
      return
    }
    onGlobalRedo?.()
  }, [value, onChange, onGlobalRedo, syncHistoryState])

  const handleTextChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const el = e.target
    const prevValue = lastValueRef.current
    const cursorPos = Math.min(el.selectionStart, prevValue.length)
    pushSnapshot({ value: prevValue, start: cursorPos, end: cursorPos }, false)
    lastValueRef.current = el.value
    onChange(el.value)
  }

  const wrapSelection = (before: string, after = '', placeholder = '') => {
    const el = textareaRef.current
    if (!el) return
    const start = el.selectionStart
    const end = el.selectionEnd
    const selected = value.slice(start, end)
    const content = selected || placeholder
    const next = value.slice(0, start) + before + content + after + value.slice(end)
    const cursorStart = start + before.length
    const cursorEnd = cursorStart + content.length
    applyEdit(next, cursorStart, cursorEnd, true)
  }

  const prefixLine = (prefix: string) => {
    const el = textareaRef.current
    if (!el) return
    const start = el.selectionStart
    const lineStart = value.lastIndexOf('\n', start - 1) + 1
    const next = value.slice(0, lineStart) + prefix + value.slice(lineStart)
    const nextPos = start + prefix.length
    applyEdit(next, nextPos, nextPos, true)
  }

  const insertBlock = (block: string) => {
    const el = textareaRef.current
    if (!el) return
    const start = el.selectionStart
    const end = el.selectionEnd
    const prefix = start > 0 && value[start - 1] !== '\n' ? '\n\n' : ''
    const next = value.slice(0, start) + prefix + block + value.slice(end)
    const pos = start + prefix.length + block.length
    applyEdit(next, pos, pos, true)
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const mod = e.ctrlKey || e.metaKey
    const key = e.key.toLowerCase()

    if (mod && key === 'z' && !e.shiftKey) {
      e.preventDefault()
      handleUndo()
      return
    }
    if (mod && ((key === 'z' && e.shiftKey) || key === 'y')) {
      e.preventDefault()
      handleRedo()
      return
    }
    if (e.key === 'Tab') {
      e.preventDefault()
      wrapSelection('  ', '')
      return
    }
    if (mod && key === 'b') {
      e.preventDefault()
      wrapSelection('**', '**', '加粗文字')
      return
    }
    if (mod && key === 'i') {
      e.preventDefault()
      wrapSelection('*', '*', '斜体文字')
    }
  }

  const canUndo = localHistory.canUndo || canGlobalUndo
  const canRedo = localHistory.canRedo || canGlobalRedo
  const lineCount = value.split('\n').length
  const charCount = value.replace(/\s/g, '').length

  return (
    <div className="flex h-full flex-col bg-white">
      {/* Formatting toolbar */}
      <div className="flex flex-wrap items-center gap-0.5 border-b border-slate-200 bg-slate-50/70 px-3 py-1.5">
        <ToolbarBtn title="一级标题（姓名）" onClick={() => prefixLine('# ')}>
          <Heading1 className="h-4 w-4" />
        </ToolbarBtn>
        <ToolbarBtn title="二级标题（章节）" onClick={() => prefixLine('## ')}>
          <Heading2 className="h-4 w-4" />
        </ToolbarBtn>
        <ToolbarBtn title="三级标题（经历/项目）" onClick={() => prefixLine('### ')}>
          <Heading3 className="h-4 w-4" />
        </ToolbarBtn>
        <Divider />
        <ToolbarBtn title="加粗 (Ctrl+B)" onClick={() => wrapSelection('**', '**', '重点内容')}>
          <Bold className="h-4 w-4" />
        </ToolbarBtn>
        <ToolbarBtn title="斜体 (Ctrl+I)" onClick={() => wrapSelection('*', '*', '斜体内容')}>
          <Italic className="h-4 w-4" />
        </ToolbarBtn>
        <ToolbarBtn title="技能标签 / 行内代码" onClick={() => wrapSelection('`', '`', 'React')}>
          <Code className="h-4 w-4" />
        </ToolbarBtn>
        <ToolbarBtn title="链接" onClick={() => wrapSelection('[', '](https://)', '链接文字')}>
          <Link2 className="h-4 w-4" />
        </ToolbarBtn>
        <Divider />
        <ToolbarBtn title="无序列表" onClick={() => prefixLine('- ')}>
          <List className="h-4 w-4" />
        </ToolbarBtn>
        <ToolbarBtn title="有序列表" onClick={() => prefixLine('1. ')}>
          <ListOrdered className="h-4 w-4" />
        </ToolbarBtn>
        <ToolbarBtn title="引用" onClick={() => prefixLine('> ')}>
          <Quote className="h-4 w-4" />
        </ToolbarBtn>
        <ToolbarBtn title="分割线" onClick={() => insertBlock('---\n\n')}>
          <Minus className="h-4 w-4" />
        </ToolbarBtn>
        <Divider />
        <ToolbarBtn title="撤销 (Ctrl+Z)" disabled={!canUndo} onClick={handleUndo}>
          <Undo2 className="h-4 w-4" />
        </ToolbarBtn>
        <ToolbarBtn title="重做 (Ctrl+Y / Ctrl+Shift+Z)" disabled={!canRedo} onClick={handleRedo}>
          <Redo2 className="h-4 w-4" />
        </ToolbarBtn>
        <Divider />
        <button
          type="button"
          onClick={() =>
            insertBlock('### 公司名称 · 职位名称 | 2023.01 - 至今\n\n- 负责核心模块设计与开发，带来量化业务成果。\n')
          }
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-slate-600 transition hover:bg-slate-200/70 hover:text-slate-900"
          title="插入带右对齐日期的经历模板"
        >
          <CalendarRange className="h-3.5 w-3.5" />
          <span>插入经历</span>
        </button>
        <button
          type="button"
          onClick={() => insertBlock('项目或竞赛名称 | 角色/部门 | 2024/3\n')}
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-slate-600 transition hover:bg-slate-200/70 hover:text-slate-900"
          title="插入左-中-右三栏对齐行（用 | 分隔三列）"
        >
          <Columns3 className="h-3.5 w-3.5" />
          <span>三栏行</span>
        </button>
      </div>

      {/* Textarea */}
      <textarea
        ref={textareaRef}
        value={value}
        onChange={handleTextChange}
        onKeyDown={handleKeyDown}
        spellCheck={false}
        placeholder="在此使用 Markdown 语法编写简历内容..."
        className="flex-1 resize-none bg-white px-5 py-4 font-mono text-[13.5px] leading-relaxed text-slate-800 outline-none selection:bg-blue-100"
      />

      {/* Status bar */}
      <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50/80 px-4 py-1.5 text-[11px] text-slate-500">
        <span>提示：支持 Ctrl+Z 撤回 / Ctrl+Y 重做；三级标题用 `|` 可自动左右对齐</span>
        <span className="shrink-0 tabular-nums">
          {lineCount} 行 · {charCount} 字
        </span>
      </div>
    </div>
  )
}

const ToolbarBtn: React.FC<{
  title: string
  disabled?: boolean
  onClick: () => void
  children: React.ReactNode
}> = ({ title, disabled, onClick, children }) => (
  <button
    type="button"
    title={title}
    disabled={disabled}
    onClick={onClick}
    className={`flex h-7 w-7 items-center justify-center rounded-md text-slate-600 transition hover:bg-slate-200/70 hover:text-slate-900 ${
      disabled ? 'cursor-not-allowed opacity-40' : ''
    }`}
  >
    {children}
  </button>
)

const Divider = () => <span className="mx-1 h-4 w-px bg-slate-200" />
