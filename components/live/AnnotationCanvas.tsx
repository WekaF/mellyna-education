'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  compactPoints,
  findHitItemIds,
  type BoardItem,
  type BoardScope,
  type DrawTool,
  type StrokeItem,
  type TextItem,
} from '@/lib/live-board'

interface AnnotationCanvasProps {
  scope: BoardScope
  items: BoardItem[]
  drafts: StrokeItem[]
  interactive: boolean
  tool: DrawTool
  color: string
  width: number
  authorId: string
  surface: 'light' | 'transparent'
  onAddItem: (item: BoardItem) => void
  onDraftStroke: (item: StrokeItem) => void
  onEraseIds: (ids: string[]) => void
}

interface PendingTextInput {
  x: number
  y: number
  value: string
}

function makeItemId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
}

function drawStroke(
  ctx: CanvasRenderingContext2D,
  stroke: StrokeItem,
  canvasWidth: number,
  canvasHeight: number,
) {
  const pts = stroke.points
  if (pts.length === 0) return

  const scale = Math.max(0.45, canvasWidth / 960)
  const isHighlighter = stroke.tool === 'highlighter'
  const lineWidth = Math.max(1.5, stroke.width * scale * (isHighlighter ? 3.5 : 1))

  ctx.save()
  ctx.strokeStyle = stroke.color
  ctx.fillStyle = stroke.color
  ctx.lineWidth = lineWidth
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.globalAlpha = isHighlighter ? 0.34 : 1

  if (pts.length === 1) {
    const [nx, ny] = pts[0]
    ctx.beginPath()
    ctx.arc(nx * canvasWidth, ny * canvasHeight, lineWidth / 2, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
    return
  }

  ctx.beginPath()
  ctx.moveTo(pts[0][0] * canvasWidth, pts[0][1] * canvasHeight)

  for (let i = 1; i < pts.length - 1; i++) {
    const midX = ((pts[i][0] + pts[i + 1][0]) / 2) * canvasWidth
    const midY = ((pts[i][1] + pts[i + 1][1]) / 2) * canvasHeight
    ctx.quadraticCurveTo(
      pts[i][0] * canvasWidth,
      pts[i][1] * canvasHeight,
      midX,
      midY,
    )
  }

  const last = pts[pts.length - 1]
  ctx.lineTo(last[0] * canvasWidth, last[1] * canvasHeight)
  ctx.stroke()
  ctx.restore()
}

function drawTextItem(
  ctx: CanvasRenderingContext2D,
  item: TextItem,
  canvasWidth: number,
  canvasHeight: number,
  surface: 'light' | 'transparent',
) {
  const scaledFont = Math.max(12, Math.round((item.fontSize / 960) * canvasWidth))
  const px = item.x * canvasWidth
  const py = item.y * canvasHeight

  ctx.save()
  ctx.font = `600 ${scaledFont}px system-ui, -apple-system, sans-serif`
  ctx.textBaseline = 'top'

  if (surface === 'transparent') {
    // Tipis kontras halo agar teks tetap terbaca di atas latar share screen warna apa pun
    ctx.lineWidth = 3.5
    ctx.strokeStyle =
      item.color.toUpperCase() === '#FFFFFF' ? 'rgba(15, 23, 42, 0.85)' : 'rgba(255, 255, 255, 0.92)'
    ctx.strokeText(item.text, px, py)
  }

  ctx.fillStyle = item.color
  ctx.fillText(item.text, px, py)
  ctx.restore()
}

export default function AnnotationCanvas({
  scope,
  items,
  drafts,
  interactive,
  tool,
  color,
  width,
  authorId,
  surface,
  onAddItem,
  onDraftStroke,
  onEraseIds,
}: AnnotationCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [textInput, setTextInput] = useState<PendingTextInput | null>(null)
  const textInputRef = useRef<PendingTextInput | null>(null)
  textInputRef.current = textInput

  const activeStrokeRef = useRef<StrokeItem | null>(null)
  const lastDraftSentAtRef = useRef(0)
  const erasingRef = useRef(false)
  const erasedInDragRef = useRef<Set<string>>(new Set())
  const itemsRef = useRef(items)
  itemsRef.current = items

  useEffect(() => {
    const el = containerRef.current
    if (!el) return

    const updateSize = () => {
      const rect = el.getBoundingClientRect()
      setSize((prev) =>
        Math.abs(prev.width - rect.width) < 0.5 && Math.abs(prev.height - rect.height) < 0.5
          ? prev
          : { width: rect.width, height: rect.height },
      )
    }

    updateSize()
    const observer = new ResizeObserver(updateSize)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const renderCanvas = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas || size.width <= 0 || size.height <= 0) return

    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1
    const targetW = Math.round(size.width * dpr)
    const targetH = Math.round(size.height * dpr)

    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW
      canvas.height = targetH
    }

    const ctx = canvas.getContext('2d')
    if (!ctx) return

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, size.width, size.height)

    for (const item of items) {
      if (item.kind === 'stroke') {
        drawStroke(ctx, item, size.width, size.height)
      } else {
        drawTextItem(ctx, item, size.width, size.height, surface)
      }
    }

    for (const draft of drafts) {
      drawStroke(ctx, draft, size.width, size.height)
    }

    if (activeStrokeRef.current) {
      drawStroke(ctx, activeStrokeRef.current, size.width, size.height)
    }
  }, [items, drafts, size.width, size.height, surface])

  useEffect(() => {
    renderCanvas()
  }, [renderCanvas])

  useEffect(() => {
    if (!interactive) {
      setTextInput(null)
    }
  }, [interactive])

  const getNormalizedPoint = (e: React.PointerEvent<HTMLCanvasElement>): [number, number] | null => {
    const canvas = canvasRef.current
    if (!canvas) return null
    const rect = canvas.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return null
    const nx = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width))
    const ny = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height))
    return [nx, ny]
  }

  const commitTextInput = () => {
    const current = textInputRef.current
    if (!current) return
    textInputRef.current = null
    setTextInput(null)
    const trimmed = current.value.trim()
    if (trimmed) {
      const fontSize = width >= 8 ? 24 : width >= 4 ? 19 : 15
      onAddItem({
        id: makeItemId('txt'),
        kind: 'text',
        scope,
        authorId,
        color,
        fontSize,
        x: Math.round(current.x * 10000) / 10000,
        y: Math.round(current.y * 10000) / 10000,
        text: trimmed,
      })
    }
  }

  const eraseAtPoint = (nx: number, ny: number) => {
    const hits = findHitItemIds(itemsRef.current, nx, ny).filter(
      (id) => !erasedInDragRef.current.has(id),
    )
    if (hits.length > 0) {
      hits.forEach((id) => erasedInDragRef.current.add(id))
      onEraseIds(hits)
    }
  }

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!interactive) return
    if (e.button !== 0 && e.pointerType === 'mouse') return

    const pt = getNormalizedPoint(e)
    if (!pt) return

    if (tool === 'text') {
      if (textInputRef.current) {
        commitTextInput()
        return
      }
      setTextInput({ x: Math.min(0.82, pt[0]), y: Math.min(0.88, pt[1]), value: '' })
      return
    }

    e.currentTarget.setPointerCapture(e.pointerId)

    if (tool === 'eraser') {
      erasingRef.current = true
      erasedInDragRef.current.clear()
      eraseAtPoint(pt[0], pt[1])
      return
    }

    const stroke: StrokeItem = {
      id: makeItemId('str'),
      kind: 'stroke',
      scope,
      authorId,
      tool,
      color,
      width,
      points: [pt],
    }
    activeStrokeRef.current = stroke
    renderCanvas()
  }

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!interactive) return
    const pt = getNormalizedPoint(e)
    if (!pt) return

    if (tool === 'eraser' && erasingRef.current) {
      eraseAtPoint(pt[0], pt[1])
      return
    }

    const active = activeStrokeRef.current
    if (!active) return

    const prev = active.points[active.points.length - 1]
    if (prev && Math.hypot(pt[0] - prev[0], pt[1] - prev[1]) < 0.0015) {
      return
    }

    active.points.push(pt)
    renderCanvas()

    const now = Date.now()
    if (now - lastDraftSentAtRef.current >= 45) {
      lastDraftSentAtRef.current = now
      onDraftStroke({
        ...active,
        points: compactPoints(active.points),
      })
    }
  }

  const finishPointerAction = () => {
    if (erasingRef.current) {
      erasingRef.current = false
      erasedInDragRef.current.clear()
      return
    }

    const active = activeStrokeRef.current
    if (!active) return

    activeStrokeRef.current = null
    onAddItem({
      ...active,
      points: compactPoints(active.points),
    })
    renderCanvas()
  }

  const cursorClass = !interactive
    ? 'pointer-events-none'
    : tool === 'text'
      ? 'cursor-text touch-none'
      : tool === 'eraser'
        ? 'cursor-cell touch-none'
        : 'cursor-crosshair touch-none'

  return (
    <div
      ref={containerRef}
      className={`relative h-full w-full overflow-hidden ${
        surface === 'light'
          ? 'bg-white rounded-xl border border-neutral-300 shadow-lg'
          : ''
      } ${!interactive ? 'pointer-events-none' : ''}`}
      style={
        surface === 'light'
          ? {
              backgroundImage:
                'radial-gradient(circle, rgba(148, 163, 184, 0.25) 1px, transparent 1px)',
              backgroundSize: '20px 20px',
            }
          : undefined
      }
    >
      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishPointerAction}
        onPointerCancel={finishPointerAction}
        className={`block h-full w-full ${cursorClass}`}
      />

      {interactive && textInput && (
        <div
          className="absolute z-20"
          style={{
            left: `${textInput.x * 100}%`,
            top: `${textInput.y * 100}%`,
          }}
        >
          <input
            type="text"
            autoFocus
            value={textInput.value}
            placeholder="Ketik lalu Enter..."
            onChange={(e) => setTextInput((prev) => (prev ? { ...prev, value: e.target.value } : null))}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                commitTextInput()
              } else if (e.key === 'Escape') {
                e.preventDefault()
                setTextInput(null)
              }
            }}
            onBlur={commitTextInput}
            className="min-w-[160px] rounded-lg border-2 border-[#1A56DB] bg-white/95 px-2.5 py-1 text-sm font-semibold shadow-md outline-none"
            style={{
              color: color.toUpperCase() === '#FFFFFF' ? '#111827' : color,
            }}
          />
        </div>
      )}
    </div>
  )
}
