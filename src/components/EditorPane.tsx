import React, { Suspense, lazy } from 'react'
import { Code2, Eye, Loader2 } from 'lucide-react'
import type { EditorMode } from '../types/resume'
import { MarkdownCodeEditor } from './MarkdownCodeEditor'

const WysiwygEditor = lazy(() =>
  import('./WysiwygEditor').then((m) => ({ default: m.WysiwygEditor }))
)

interface EditorPaneProps {
  mode: EditorMode
  onModeChange: (mode: EditorMode) => void
  markdown: string
  onChange: (value: string, skipHistory?: boolean) => void
  canGlobalUndo: boolean
  canGlobalRedo: boolean
  onGlobalUndo: () => boolean
  onGlobalRedo: () => boolean
}

export const EditorPane: React.FC<EditorPaneProps> = ({
  mode,
  onModeChange,
  markdown,
  onChange,
  canGlobalUndo,
  canGlobalRedo,
  onGlobalUndo,
  onGlobalRedo,
}) => {
  return (
    <section className="flex h-full flex-col overflow-hidden border-r border-slate-200 bg-white">
      {/* Editor mode switcher header */}
      <div className="flex h-11 shrink-0 items-center justify-between border-b border-slate-200 bg-white px-4">
        <span className="text-xs font-semibold tracking-wide text-slate-500">内容编辑</span>
        <div
          className="inline-flex rounded-lg bg-slate-100 p-0.5"
          role="tablist"
          aria-label="编辑模式切换"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'wysiwyg'}
            onClick={() => onModeChange('wysiwyg')}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition ${
              mode === 'wysiwyg'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Eye className="h-3.5 w-3.5" />
            <span>预览模式编辑</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'code'}
            onClick={() => onModeChange('code')}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition ${
              mode === 'code'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Code2 className="h-3.5 w-3.5" />
            <span>代码模式编辑</span>
          </button>
        </div>
      </div>

      {/* Active editor */}
      <div className="min-h-0 flex-1">
        {mode === 'wysiwyg' ? (
          <Suspense
            fallback={
              <div className="flex h-full items-center justify-center bg-white text-xs text-slate-400">
                <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                <span>正在加载可视化编辑器...</span>
              </div>
            }
          >
            <WysiwygEditor
              value={markdown}
              onChange={onChange}
              canGlobalUndo={canGlobalUndo}
              canGlobalRedo={canGlobalRedo}
              onGlobalUndo={onGlobalUndo}
              onGlobalRedo={onGlobalRedo}
            />
          </Suspense>
        ) : (
          <MarkdownCodeEditor
            value={markdown}
            onChange={onChange}
            canGlobalUndo={canGlobalUndo}
            canGlobalRedo={canGlobalRedo}
            onGlobalUndo={onGlobalUndo}
            onGlobalRedo={onGlobalRedo}
          />
        )}
      </div>
    </section>
  )
}
