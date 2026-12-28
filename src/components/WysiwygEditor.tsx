import React, { useEffect, useRef } from 'react'
import Link from '@tiptap/extension-link'
import Placeholder from '@tiptap/extension-placeholder'
import Underline from '@tiptap/extension-underline'
import { EditorContent, useEditor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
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
  Underline as UnderlineIcon,
  Undo2,
} from 'lucide-react'
import { htmlToMarkdown, markdownToHtml } from '../utils/markdown'

interface WysiwygEditorProps {
  value: string
  onChange: (value: string) => void
  canGlobalUndo?: boolean
  canGlobalRedo?: boolean
  onGlobalUndo?: () => boolean
  onGlobalRedo?: () => boolean
}

export const WysiwygEditor: React.FC<WysiwygEditorProps> = ({
  value,
  onChange,
  canGlobalUndo = false,
  canGlobalRedo = false,
  onGlobalUndo,
  onGlobalRedo,
}) => {
  const lastEmittedRef = useRef<string>(value)

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
      }),
      Underline,
      Link.configure({
        openOnClick: false,
        autolink: true,
      }),
      Placeholder.configure({
        placeholder: '直接输入内容，支持 # 标题、- 列表、**加粗** 等 Markdown 快捷输入...',
      }),
    ],
    content: markdownToHtml(value, false),
    editorProps: {
      attributes: {
        class: 'wysiwyg-editor-content focus:outline-none',
      },
    },
    onUpdate: ({ editor: currentEditor }) => {
      const md = htmlToMarkdown(currentEditor.getHTML())
      lastEmittedRef.current = md
      onChange(md)
    },
  })

  // Sync external changes (e.g., template switch, .md import, or switching back from code mode)
  useEffect(() => {
    if (!editor) return
    if (value === lastEmittedRef.current) return
    lastEmittedRef.current = value
    const html = markdownToHtml(value, false)
    editor.commands.setContent(html, { emitUpdate: false })
  }, [value, editor])

  const handleUndo = () => {
    if (!editor) return
    if (editor.can().undo()) {
      editor.chain().focus().undo().run()
      return
    }
    onGlobalUndo?.()
  }

  const handleRedo = () => {
    if (!editor) return
    if (editor.can().redo()) {
      editor.chain().focus().redo().run()
      return
    }
    onGlobalRedo?.()
  }

  const handleContainerKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!editor) return
    const mod = e.ctrlKey || e.metaKey
    if (!mod) return
    const key = e.key.toLowerCase()
    if (key === 'z' && !e.shiftKey && !editor.can().undo() && canGlobalUndo) {
      e.preventDefault()
      onGlobalUndo?.()
    } else if (((key === 'z' && e.shiftKey) || key === 'y') && !editor.can().redo() && canGlobalRedo) {
      e.preventDefault()
      onGlobalRedo?.()
    }
  }

  const handleSetLink = () => {
    if (!editor) return
    const prevUrl = editor.getAttributes('link').href as string | undefined
    const url = window.prompt('请输入链接地址（留空则取消链接）：', prevUrl ?? 'https://')
    if (url === null) return
    if (url.trim() === '') {
      editor.chain().focus().extendMarkRange('link').unsetLink().run()
      return
    }
    editor.chain().focus().extendMarkRange('link').setLink({ href: url.trim() }).run()
  }

  const handleInsertExperience = () => {
    if (!editor) return
    editor
      .chain()
      .focus()
      .insertContent([
        {
          type: 'heading',
          attrs: { level: 3 },
          content: [{ type: 'text', text: '公司名称 · 职位名称 | 2023.01 - 至今' }],
        },
        {
          type: 'bulletList',
          content: [
            {
              type: 'listItem',
              content: [
                {
                  type: 'paragraph',
                  content: [{ type: 'text', text: '负责核心模块设计与开发，带来量化业务成果。' }],
                },
              ],
            },
          ],
        },
      ])
      .run()
  }

  const handleInsertThreeColRow = () => {
    if (!editor) return
    editor
      .chain()
      .focus()
      .insertContent({
        type: 'paragraph',
        content: [{ type: 'text', text: '项目或竞赛名称 | 角色/部门 | 2024/3' }],
      })
      .run()
  }

  if (!editor) {
    return (
      <div className="flex h-full items-center justify-center bg-white text-sm text-slate-400">
        正在加载可视化编辑器...
      </div>
    )
  }

  const charCount = value.replace(/\s/g, '').length
  const canUndo = editor.can().undo() || canGlobalUndo
  const canRedo = editor.can().redo() || canGlobalRedo

  return (
    <div className="flex h-full flex-col bg-white" onKeyDown={handleContainerKeyDown}>
      {/* Rich formatting toolbar */}
      <div className="flex flex-wrap items-center gap-0.5 border-b border-slate-200 bg-slate-50/70 px-3 py-1.5">
        <Btn
          title="一级标题（姓名）"
          active={editor.isActive('heading', { level: 1 })}
          onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}
        >
          <Heading1 className="h-4 w-4" />
        </Btn>
        <Btn
          title="二级标题（章节）"
          active={editor.isActive('heading', { level: 2 })}
          onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
        >
          <Heading2 className="h-4 w-4" />
        </Btn>
        <Btn
          title="三级标题（经历/项目）"
          active={editor.isActive('heading', { level: 3 })}
          onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}
        >
          <Heading3 className="h-4 w-4" />
        </Btn>
        <Sep />
        <Btn
          title="加粗 (Ctrl+B)"
          active={editor.isActive('bold')}
          onClick={() => editor.chain().focus().toggleBold().run()}
        >
          <Bold className="h-4 w-4" />
        </Btn>
        <Btn
          title="斜体 (Ctrl+I)"
          active={editor.isActive('italic')}
          onClick={() => editor.chain().focus().toggleItalic().run()}
        >
          <Italic className="h-4 w-4" />
        </Btn>
        <Btn
          title="下划线 (Ctrl+U)"
          active={editor.isActive('underline')}
          onClick={() => editor.chain().focus().toggleUnderline().run()}
        >
          <UnderlineIcon className="h-4 w-4" />
        </Btn>
        <Btn
          title="技能标签 / 行内代码"
          active={editor.isActive('code')}
          onClick={() => editor.chain().focus().toggleCode().run()}
        >
          <Code className="h-4 w-4" />
        </Btn>
        <Btn title="添加/编辑链接" active={editor.isActive('link')} onClick={handleSetLink}>
          <Link2 className="h-4 w-4" />
        </Btn>
        <Sep />
        <Btn
          title="无序列表"
          active={editor.isActive('bulletList')}
          onClick={() => editor.chain().focus().toggleBulletList().run()}
        >
          <List className="h-4 w-4" />
        </Btn>
        <Btn
          title="有序列表"
          active={editor.isActive('orderedList')}
          onClick={() => editor.chain().focus().toggleOrderedList().run()}
        >
          <ListOrdered className="h-4 w-4" />
        </Btn>
        <Btn
          title="引用"
          active={editor.isActive('blockquote')}
          onClick={() => editor.chain().focus().toggleBlockquote().run()}
        >
          <Quote className="h-4 w-4" />
        </Btn>
        <Btn
          title="分割线"
          onClick={() => editor.chain().focus().setHorizontalRule().run()}
        >
          <Minus className="h-4 w-4" />
        </Btn>
        <Sep />
        <Btn title="撤销 (Ctrl+Z)" disabled={!canUndo} onClick={handleUndo}>
          <Undo2 className="h-4 w-4" />
        </Btn>
        <Btn title="重做 (Ctrl+Y / Ctrl+Shift+Z)" disabled={!canRedo} onClick={handleRedo}>
          <Redo2 className="h-4 w-4" />
        </Btn>
        <Sep />
        <button
          type="button"
          onClick={handleInsertExperience}
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-slate-600 transition hover:bg-slate-200/70 hover:text-slate-900"
          title="插入带右对齐日期的经历模板"
        >
          <CalendarRange className="h-3.5 w-3.5" />
          <span>插入经历</span>
        </button>
        <button
          type="button"
          onClick={handleInsertThreeColRow}
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-slate-600 transition hover:bg-slate-200/70 hover:text-slate-900"
          title="插入左-中-右三栏对齐行（用 | 分隔三列）"
        >
          <Columns3 className="h-3.5 w-3.5" />
          <span>三栏行</span>
        </button>
      </div>

      {/* Editable visual canvas */}
      <div className="flex-1 overflow-y-auto px-6 py-5">
        <EditorContent editor={editor} />
      </div>

      {/* Status bar */}
      <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50/80 px-4 py-1.5 text-[11px] text-slate-500">
        <span>所见即所得模式：支持 Ctrl+Z 撤回 / Ctrl+Y 重做，也支持 `# `、`- `、`**加粗**` 自动转换</span>
        <span className="shrink-0 tabular-nums">{charCount} 字</span>
      </div>
    </div>
  )
}

const Btn: React.FC<{
  title: string
  active?: boolean
  disabled?: boolean
  onClick: () => void
  children: React.ReactNode
}> = ({ title, active, disabled, onClick, children }) => (
  <button
    type="button"
    title={title}
    disabled={disabled}
    onClick={onClick}
    className={`flex h-7 w-7 items-center justify-center rounded-md transition ${
      active
        ? 'bg-blue-100 text-blue-700'
        : 'text-slate-600 hover:bg-slate-200/70 hover:text-slate-900'
    } ${disabled ? 'cursor-not-allowed opacity-40' : ''}`}
  >
    {children}
  </button>
)

const Sep = () => <span className="mx-1 h-4 w-px bg-slate-200" />
