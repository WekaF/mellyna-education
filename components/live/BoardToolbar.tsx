'use client'

import {
  Pen,
  Highlighter,
  Type,
  Eraser,
  RotateCcw,
  Trash2,
  Lock,
  Unlock,
  X,
} from 'lucide-react'
import {
  BOARD_COLORS,
  BRUSH_WIDTHS,
  type DrawTool,
} from '@/lib/live-board'

interface BoardToolbarProps {
  tool: DrawTool
  color: string
  width: number
  canUndo: boolean
  hasItems: boolean
  isHost: boolean
  allowStudentDraw: boolean
  onSelectTool: (tool: DrawTool) => void
  onSelectColor: (hex: string) => void
  onSelectWidth: (width: number) => void
  onUndo: () => void
  onClearAll: () => void
  onToggleStudentLock?: () => void
  onClose?: () => void
  closeLabel?: string
}

const TOOL_OPTIONS: Array<{
  id: DrawTool
  label: string
  icon: typeof Pen
}> = [
  { id: 'pen', label: 'Pena', icon: Pen },
  { id: 'highlighter', label: 'Stabilo', icon: Highlighter },
  { id: 'text', label: 'Teks', icon: Type },
  { id: 'eraser', label: 'Hapus', icon: Eraser },
]

export default function BoardToolbar({
  tool,
  color,
  width,
  canUndo,
  hasItems,
  isHost,
  allowStudentDraw,
  onSelectTool,
  onSelectColor,
  onSelectWidth,
  onUndo,
  onClearAll,
  onToggleStudentLock,
  onClose,
  closeLabel = 'Selesai',
}: BoardToolbarProps) {
  return (
    <div
      role="toolbar"
      aria-label="Alat gambar dan anotasi"
      className="flex max-w-full flex-wrap items-center gap-1.5 rounded-xl border border-neutral-700/80 bg-neutral-900/95 px-2.5 py-1.5 text-neutral-100 shadow-lg backdrop-blur"
    >
      {/* Alat tulis & penghapus */}
      <div className="flex items-center gap-1">
        {TOOL_OPTIONS.map((item) => {
          const Icon = item.icon
          const active = tool === item.id
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTool(item.id)}
              aria-pressed={active}
              title={item.label}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                active
                  ? 'bg-[#1A56DB] text-white'
                  : 'text-neutral-300 hover:bg-neutral-800 hover:text-white'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{item.label}</span>
            </button>
          )
        })}
      </div>

      <div className="h-5 w-px bg-neutral-700" aria-hidden="true" />

      {/* Pilihan warna */}
      <div className="flex items-center gap-1.5 px-0.5" role="group" aria-label="Warna pena">
        {BOARD_COLORS.map((swatch) => {
          const selected = color === swatch.hex && tool !== 'eraser'
          return (
            <button
              key={swatch.id}
              type="button"
              onClick={() => {
                onSelectColor(swatch.hex)
                if (tool === 'eraser') onSelectTool('pen')
              }}
              title={swatch.label}
              aria-label={`Warna ${swatch.label}`}
              aria-pressed={selected}
              className={`h-5 w-5 rounded-full border transition-transform cursor-pointer ${
                selected
                  ? 'scale-110 ring-2 ring-[#60A5FA] ring-offset-1 ring-offset-neutral-900 border-white'
                  : 'border-neutral-500/80 hover:scale-105'
              }`}
              style={{ backgroundColor: swatch.hex }}
            />
          )
        })}
      </div>

      <div className="h-5 w-px bg-neutral-700" aria-hidden="true" />

      {/* Ukuran kuas */}
      <div className="flex items-center gap-1" role="group" aria-label="Ketebalan garis">
        {BRUSH_WIDTHS.map((opt) => {
          const active = width === opt.value
          const dotPx = opt.value === 2 ? 4 : opt.value === 4 ? 7 : 10
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => onSelectWidth(opt.value)}
              title={`Ukuran ${opt.label}`}
              aria-label={`Ukuran ${opt.label}`}
              aria-pressed={active}
              className={`flex h-7 w-7 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                active
                  ? 'bg-neutral-700 text-white'
                  : 'text-neutral-400 hover:bg-neutral-800 hover:text-white'
              }`}
            >
              <span
                className="rounded-full bg-current"
                style={{ width: dotPx, height: dotPx }}
              />
            </button>
          )
        })}
      </div>

      <div className="h-5 w-px bg-neutral-700" aria-hidden="true" />

      {/* Undo & Hapus semua */}
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={onUndo}
          disabled={!canUndo}
          title="Batalkan goresan terakhir"
          aria-label="Batalkan goresan terakhir"
          className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-neutral-300 transition-colors hover:bg-neutral-800 hover:text-white disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span className="hidden md:inline">Undo</span>
        </button>

        <button
          type="button"
          onClick={onClearAll}
          disabled={!hasItems}
          title="Hapus semua coretan"
          aria-label="Hapus semua coretan"
          className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-rose-300 transition-colors hover:bg-rose-950/70 hover:text-rose-200 disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
        >
          <Trash2 className="h-3.5 w-3.5" />
          <span className="hidden md:inline">Hapus Semua</span>
        </button>

        {isHost && onToggleStudentLock && (
          <button
            type="button"
            onClick={onToggleStudentLock}
            aria-pressed={!allowStudentDraw}
            title={
              allowStudentDraw
                ? 'Peserta bisa ikut menulis (klik untuk mengunci)'
                : 'Coretan peserta dikunci (klik untuk membuka)'
            }
            className={`inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
              allowStudentDraw
                ? 'text-neutral-300 hover:bg-neutral-800 hover:text-white'
                : 'bg-amber-950/80 text-amber-300 hover:bg-amber-900/80'
            }`}
          >
            {allowStudentDraw ? <Unlock className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
            <span className="hidden lg:inline">
              {allowStudentDraw ? 'Peserta Bebas' : 'Terkunci'}
            </span>
          </button>
        )}

        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="ml-1 inline-flex items-center gap-1 rounded-lg border border-neutral-700 bg-neutral-800 px-2.5 py-1.5 text-xs font-medium text-neutral-200 transition-colors hover:bg-neutral-700 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
            <span>{closeLabel}</span>
          </button>
        )}
      </div>
    </div>
  )
}
