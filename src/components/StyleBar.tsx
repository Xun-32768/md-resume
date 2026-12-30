import React, { useRef } from 'react'
import {
  AlignJustify,
  ImagePlus,
  LayoutTemplate,
  Palette,
  RotateCcw,
  Trash2,
  Type,
} from 'lucide-react'
import {
  A4_WIDTH_PX,
  ACCENT_SWATCHES,
  FONT_OPTIONS,
  TEXT_SWATCHES,
  type FontOptionId,
  type PhotoShape,
  type ResumePhoto,
  type ResumeStyle,
  type ResumeTemplateId,
} from '../types/resume'
import { MAX_PHOTO_SIZE_MB, processUploadedPhoto } from '../utils/photo'

interface StyleBarProps {
  style: ResumeStyle
  photo?: ResumePhoto
  onChange: (patch: Partial<ResumeStyle>) => void
  onPhotoChange: (photo: ResumePhoto | undefined) => void
  onNotify: (message: string) => void
  onReset: () => void
}

const TEMPLATES: { id: ResumeTemplateId; label: string }[] = [
  { id: 'modern', label: '现代简约' },
  { id: 'classic', label: '经典商务' },
  { id: 'minimal', label: '极简留白' },
]

export const StyleBar: React.FC<StyleBarProps> = ({
  style,
  photo,
  onChange,
  onPhotoChange,
  onNotify,
  onReset,
}) => {
  const photoInputRef = useRef<HTMLInputElement>(null)

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      const dataUrl = await processUploadedPhoto(file)
      const width = photo?.width ?? 92
      onPhotoChange({
        dataUrl,
        width,
        shape: photo?.shape ?? 'rounded',
        position: photo?.position ?? 'right',
        x: photo?.x ?? Math.max(0, A4_WIDTH_PX - style.pagePadding - width),
        y: photo?.y ?? style.pagePadding,
      })
      onNotify('个人照片已添加，可在右侧预览区直接拖动位置和缩放')
    } catch (err) {
      const msg = err instanceof Error ? err.message : '图片上传失败，请重试。'
      onNotify(msg)
    }
  }

  return (
    <div className="no-print flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-slate-200 bg-white px-4 py-2 text-xs text-slate-700">
      {/* Template style */}
      <div className="flex items-center gap-1.5">
        <LayoutTemplate className="h-3.5 w-3.5 text-slate-400" />
        <span className="font-medium text-slate-500">风格</span>
        <div className="inline-flex rounded-md bg-slate-100 p-0.5">
          {TEMPLATES.map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              onClick={() => onChange({ template: tpl.id })}
              className={`rounded px-2 py-0.5 text-xs font-medium transition ${
                style.template === tpl.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tpl.label}
            </button>
          ))}
        </div>
      </div>

      <Sep />

      {/* Font family */}
      <label className="flex items-center gap-1.5">
        <Type className="h-3.5 w-3.5 text-slate-400" />
        <span className="font-medium text-slate-500">字体</span>
        <select
          value={style.fontFamily}
          onChange={(e) => onChange({ fontFamily: e.target.value as FontOptionId })}
          className="h-7 rounded-md border border-slate-200 bg-white px-2 text-xs font-medium text-slate-800 outline-none transition hover:border-slate-300 focus:border-blue-500"
        >
          {FONT_OPTIONS.map((font) => (
            <option key={font.id} value={font.id}>
              {font.label}（{font.previewLabel}）
            </option>
          ))}
        </select>
      </label>

      <Sep />

      {/* Font size */}
      <div className="flex items-center gap-2">
        <span className="font-medium text-slate-500">字号</span>
        <input
          type="range"
          min={12}
          max={18}
          step={0.5}
          value={style.fontSize}
          onChange={(e) => onChange({ fontSize: Number(e.target.value) })}
          className="h-1.5 w-20 cursor-pointer accent-blue-600"
          aria-label="正文字号"
        />
        <span className="w-10 text-right font-medium text-slate-700 tabular-nums">
          {style.fontSize}px
        </span>
      </div>

      <Sep />

      {/* Line height */}
      <div className="flex items-center gap-2">
        <AlignJustify className="h-3.5 w-3.5 text-slate-400" />
        <span className="font-medium text-slate-500">行距</span>
        <input
          type="range"
          min={1.2}
          max={2.2}
          step={0.05}
          value={style.lineHeight}
          onChange={(e) => onChange({ lineHeight: Number(e.target.value) })}
          className="h-1.5 w-20 cursor-pointer accent-blue-600"
          aria-label="行间距"
        />
        <span className="w-8 text-right font-medium text-slate-700 tabular-nums">
          {style.lineHeight.toFixed(2)}
        </span>
      </div>

      <Sep />

      {/* Accent color */}
      <div className="flex items-center gap-1.5">
        <Palette className="h-3.5 w-3.5 text-slate-400" />
        <span className="font-medium text-slate-500">主题色</span>
        <div className="flex items-center gap-1">
          {ACCENT_SWATCHES.map((swatch) => (
            <button
              key={swatch.value}
              type="button"
              title={swatch.label}
              onClick={() => onChange({ accentColor: swatch.value })}
              className={`h-4.5 w-4.5 rounded-full border transition ${
                style.accentColor.toLowerCase() === swatch.value.toLowerCase()
                  ? 'scale-110 ring-2 ring-blue-500 ring-offset-1'
                  : 'border-slate-300/80 hover:scale-110'
              }`}
              style={{ backgroundColor: swatch.value }}
            />
          ))}
          <label
            title="自定义主题色"
            className="relative ml-0.5 flex h-5 w-5 cursor-pointer items-center justify-center overflow-hidden rounded-full border border-slate-300 bg-gradient-to-tr from-rose-500 via-amber-400 to-blue-500"
          >
            <input
              type="color"
              value={style.accentColor}
              onChange={(e) => onChange({ accentColor: e.target.value })}
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              aria-label="自定义主题色"
            />
          </label>
        </div>
      </div>

      <Sep />

      {/* Text color */}
      <div className="flex items-center gap-1.5">
        <span className="font-medium text-slate-500">字色</span>
        <div className="flex items-center gap-1">
          {TEXT_SWATCHES.map((swatch) => (
            <button
              key={swatch.value}
              type="button"
              title={swatch.label}
              onClick={() => onChange({ textColor: swatch.value })}
              className={`h-4.5 w-4.5 rounded-full border transition ${
                style.textColor.toLowerCase() === swatch.value.toLowerCase()
                  ? 'scale-110 ring-2 ring-blue-500 ring-offset-1'
                  : 'border-slate-300/80 hover:scale-110'
              }`}
              style={{ backgroundColor: swatch.value }}
            />
          ))}
          <label
            title="自定义正文字色"
            className="relative ml-0.5 flex h-5 w-5 cursor-pointer items-center justify-center overflow-hidden rounded-full border border-slate-300"
            style={{ backgroundColor: style.textColor }}
          >
            <input
              type="color"
              value={style.textColor}
              onChange={(e) => onChange({ textColor: e.target.value })}
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              aria-label="自定义正文字色"
            />
          </label>
        </div>
      </div>

      <Sep />

      {/* Page padding */}
      <div className="flex items-center gap-2">
        <span className="font-medium text-slate-500">边距</span>
        <input
          type="range"
          min={24}
          max={56}
          step={2}
          value={style.pagePadding}
          onChange={(e) => onChange({ pagePadding: Number(e.target.value) })}
          className="h-1.5 w-16 cursor-pointer accent-blue-600"
          aria-label="页边距"
        />
        <span className="w-8 text-right font-medium text-slate-700 tabular-nums">
          {style.pagePadding}
        </span>
      </div>

      <Sep />

      {/* Personal photo */}
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={photoInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={handlePhotoUpload}
          className="hidden"
        />

        {!photo ? (
          <button
            type="button"
            onClick={() => photoInputRef.current?.click()}
            title={`上传个人证件照或头像（支持 JPG/PNG/WebP，最大 ${MAX_PHOTO_SIZE_MB}MB）`}
            className="inline-flex h-7 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 hover:text-slate-900"
          >
            <ImagePlus className="h-3.5 w-3.5 text-blue-600" />
            <span>添加照片（≤{MAX_PHOTO_SIZE_MB}MB）</span>
          </button>
        ) : (
          <>
            <img
              src={photo.dataUrl}
              alt="个人照片缩略图"
              className="h-6 w-6 rounded object-cover ring-1 ring-slate-200"
            />
            <button
              type="button"
              onClick={() => photoInputRef.current?.click()}
              className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
            >
              更换
            </button>

            <div className="flex items-center gap-1.5">
              <span className="font-medium text-slate-500">照片大小</span>
              <input
                type="range"
                min={48}
                max={240}
                step={2}
                value={photo.width}
                onChange={(e) => {
                  const nextW = Number(e.target.value)
                  const clampedX =
                    typeof photo.x === 'number'
                      ? Math.min(A4_WIDTH_PX - nextW, photo.x)
                      : undefined
                  onPhotoChange({ ...photo, width: nextW, x: clampedX })
                }}
                className="h-1.5 w-20 cursor-pointer accent-blue-600"
                aria-label="照片宽度"
              />
              <span className="w-10 text-right font-medium text-slate-700 tabular-nums">
                {photo.width}px
              </span>
            </div>

            <div className="inline-flex rounded-md bg-slate-100 p-0.5">
              {(
                [
                  { id: 'rect', label: '矩形' },
                  { id: 'rounded', label: '圆角' },
                  { id: 'circle', label: '圆形' },
                ] as { id: PhotoShape; label: string }[]
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onPhotoChange({ ...photo, shape: item.id })}
                  className={`rounded px-1.5 py-0.5 text-[11px] font-medium transition ${
                    photo.shape === item.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div className="inline-flex rounded-md bg-slate-100 p-0.5" title="快捷吸附位置（也可在右侧自由拖动）">
              <button
                type="button"
                onClick={() =>
                  onPhotoChange({
                    ...photo,
                    position: 'left',
                    x: style.pagePadding,
                    y: style.pagePadding,
                  })
                }
                className="rounded px-1.5 py-0.5 text-[11px] font-medium text-slate-600 transition hover:bg-white hover:text-slate-900"
              >
                左上
              </button>
              <button
                type="button"
                onClick={() =>
                  onPhotoChange({
                    ...photo,
                    position: 'right',
                    x: Math.max(0, A4_WIDTH_PX - style.pagePadding - photo.width),
                    y: style.pagePadding,
                  })
                }
                className="rounded px-1.5 py-0.5 text-[11px] font-medium text-slate-600 transition hover:bg-white hover:text-slate-900"
              >
                右上
              </button>
            </div>

            <button
              type="button"
              title="移除照片"
              onClick={() => {
                onPhotoChange(undefined)
                onNotify('已移除个人照片')
              }}
              className="flex h-6.5 w-6.5 items-center justify-center rounded-md text-slate-500 transition hover:bg-rose-50 hover:text-rose-600"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </>
        )}
      </div>

      {/* Reset button */}
      <button
        type="button"
        onClick={onReset}
        title="重置为默认样式"
        className="ml-auto inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
      >
        <RotateCcw className="h-3.5 w-3.5" />
        <span>重置样式</span>
      </button>
    </div>
  )
}

const Sep = () => <span className="hidden h-4 w-px bg-slate-200 sm:inline-block" />
