import React, { useState } from 'react'
import { CheckCircle2, ChevronDown, ChevronUp, Sparkles, Wrench, X } from 'lucide-react'
import { CHANGELOG, LATEST_CHANGELOG } from '../data/changelog'

interface ChangelogModalProps {
  isAutoPopup?: boolean
  onClose: () => void
}

export const ChangelogModal: React.FC<ChangelogModalProps> = ({
  isAutoPopup = false,
  onClose,
}) => {
  const [showHistory, setShowHistory] = useState(false)
  const historyEntries = CHANGELOG.slice(1)

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 bg-gradient-to-r from-slate-50 to-blue-50/40 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white shadow-xs">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-slate-900">
                  {isAutoPopup ? '版本已更新' : '更新公告'}
                </h2>
                <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[11px] font-semibold text-blue-700">
                  v{LATEST_CHANGELOG.version}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                {LATEST_CHANGELOG.title} · {LATEST_CHANGELOG.date}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="关闭更新公告"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-200/60 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5 text-sm">
          {/* Latest Features */}
          {LATEST_CHANGELOG.features.length > 0 && (
            <div>
              <div className="mb-2.5 flex items-center gap-1.5 text-xs font-bold tracking-wide text-blue-700">
                <Sparkles className="h-3.5 w-3.5" />
                <span>新增功能</span>
              </div>
              <ul className="space-y-2 text-[13px] leading-relaxed text-slate-700">
                {LATEST_CHANGELOG.features.map((item, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-blue-500" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Latest Fixes */}
          {LATEST_CHANGELOG.fixes.length > 0 && (
            <div>
              <div className="mb-2.5 flex items-center gap-1.5 text-xs font-bold tracking-wide text-emerald-700">
                <Wrench className="h-3.5 w-3.5" />
                <span>问题修复</span>
              </div>
              <ul className="space-y-2 text-[13px] leading-relaxed text-slate-700">
                {LATEST_CHANGELOG.fixes.map((item, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Collapsible History */}
          {historyEntries.length > 0 && (
            <div className="border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={() => setShowHistory((v) => !v)}
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 transition hover:text-slate-800"
              >
                {showHistory ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
                <span>
                  {showHistory ? '收起历史版本' : `查看历史版本（共 ${historyEntries.length} 个）`}
                </span>
              </button>

              {showHistory && (
                <div className="mt-3 space-y-4">
                  {historyEntries.map((entry) => (
                    <div
                      key={entry.version}
                      className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5"
                    >
                      <div className="mb-2 flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="rounded bg-slate-200/80 px-1.5 py-0.5 text-[11px] font-semibold text-slate-700">
                            v{entry.version}
                          </span>
                          <span className="text-xs font-semibold text-slate-800">
                            {entry.title}
                          </span>
                        </div>
                        <span className="text-[11px] text-slate-400">{entry.date}</span>
                      </div>

                      {entry.features.length > 0 && (
                        <ul className="space-y-1 text-xs leading-relaxed text-slate-600">
                          {entry.features.map((f, i) => (
                            <li key={`f-${i}`} className="flex items-start gap-1.5">
                              <span className="shrink-0 font-semibold text-blue-600">[新增]</span>
                              <span>{f}</span>
                            </li>
                          ))}
                        </ul>
                      )}

                      {entry.fixes.length > 0 && (
                        <ul className="mt-1.5 space-y-1 text-xs leading-relaxed text-slate-600">
                          {entry.fixes.map((fix, i) => (
                            <li key={`x-${i}`} className="flex items-start gap-1.5">
                              <span className="shrink-0 font-semibold text-emerald-600">[修复]</span>
                              <span>{fix}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end border-t border-slate-100 bg-slate-50/60 px-6 py-3">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-9 items-center rounded-lg bg-slate-900 px-5 text-xs font-semibold text-white shadow-xs transition hover:bg-slate-800"
          >
            我知道了
          </button>
        </div>
      </div>
    </div>
  )
}
