export const LIVE_BOARD_TOPIC = 'live-board-v1'

export type BoardScope = 'whiteboard' | 'screenshare'
export type DrawTool = 'pen' | 'highlighter' | 'text' | 'eraser'

export interface BoardColor {
  id: string
  label: string
  hex: string
}

export const BOARD_COLORS: readonly BoardColor[] = [
  { id: 'black', label: 'Hitam', hex: '#111827' },
  { id: 'red', label: 'Merah', hex: '#DC2626' },
  { id: 'blue', label: 'Biru', hex: '#2563EB' },
  { id: 'green', label: 'Hijau', hex: '#16A34A' },
  { id: 'orange', label: 'Oranye', hex: '#EA580C' },
  { id: 'purple', label: 'Ungu', hex: '#9333EA' },
  { id: 'white', label: 'Putih', hex: '#FFFFFF' },
] as const

export interface BrushWidthOption {
  id: string
  label: string
  value: number
}

export const BRUSH_WIDTHS: readonly BrushWidthOption[] = [
  { id: 'thin', label: 'Tipis', value: 2 },
  { id: 'medium', label: 'Sedang', value: 4 },
  { id: 'thick', label: 'Tebal', value: 8 },
] as const

export interface StrokeItem {
  id: string
  kind: 'stroke'
  scope: BoardScope
  authorId: string
  tool: 'pen' | 'highlighter'
  color: string
  width: number
  points: Array<[number, number]>
}

export interface TextItem {
  id: string
  kind: 'text'
  scope: BoardScope
  authorId: string
  color: string
  fontSize: number
  x: number
  y: number
  text: string
}

export type BoardItem = StrokeItem | TextItem

export interface BoardState {
  whiteboardOpen: boolean
  allowStudentDraw: boolean
  items: Record<BoardScope, BoardItem[]>
}

export type BoardMessage =
  | { type: 'item-add'; item: BoardItem }
  | { type: 'item-draft'; item: StrokeItem }
  | { type: 'item-erase'; scope: BoardScope; ids: string[] }
  | { type: 'board-clear'; scope: BoardScope }
  | { type: 'board-toggle'; open: boolean }
  | { type: 'lock-toggle'; allowStudentDraw: boolean }
  | { type: 'sync-request' }
  | {
      type: 'sync-batch'
      scope: BoardScope
      items: BoardItem[]
      whiteboardOpen?: boolean
      allowStudentDraw?: boolean
      reset?: boolean
    }

export interface FitRect {
  left: number
  top: number
  width: number
  height: number
}

export function createInitialBoardState(): BoardState {
  return {
    whiteboardOpen: false,
    allowStudentDraw: true,
    items: {
      whiteboard: [],
      screenshare: [],
    },
  }
}

/**
 * Menghitung ukuran dan posisi aktual media berdasar aspect ratio (object-contain)
 * sehingga koordinat anotasi [0..1] selaras persis di atas piksel video, bukan area letterbox.
 */
export function computeMediaFitRect(
  containerWidth: number,
  containerHeight: number,
  mediaWidth: number,
  mediaHeight: number,
): FitRect {
  if (
    containerWidth <= 0 ||
    containerHeight <= 0 ||
    mediaWidth <= 0 ||
    mediaHeight <= 0
  ) {
    return {
      left: 0,
      top: 0,
      width: Math.max(0, containerWidth),
      height: Math.max(0, containerHeight),
    }
  }

  const scale = Math.min(containerWidth / mediaWidth, containerHeight / mediaHeight)
  const width = mediaWidth * scale
  const height = mediaHeight * scale

  return {
    left: (containerWidth - width) / 2,
    top: (containerHeight - height) / 2,
    width,
    height,
  }
}

function roundCoord(value: number): number {
  const clamped = Math.min(1, Math.max(0, value))
  return Math.round(clamped * 10000) / 10000
}

/**
 * Memperkecil payload goresan sebelum dikirim lewat DataChannel tanpa mengubah bentuk kurva.
 */
export function compactPoints(
  points: Array<[number, number]>,
  minDistance = 0.0025,
): Array<[number, number]> {
  if (points.length === 0) return []
  const compacted: Array<[number, number]> = [[roundCoord(points[0][0]), roundCoord(points[0][1])]]

  for (let i = 1; i < points.length - 1; i++) {
    const [rawX, rawY] = points[i]
    const x = roundCoord(rawX)
    const y = roundCoord(rawY)
    const prev = compacted[compacted.length - 1]
    const dist = Math.hypot(x - prev[0], y - prev[1])
    if (dist >= minDistance) {
      compacted.push([x, y])
    }
  }

  if (points.length > 1) {
    const last = points[points.length - 1]
    compacted.push([roundCoord(last[0]), roundCoord(last[1])])
  }

  return compacted
}

function distanceToSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax
  const dy = by - ay
  const lenSq = dx * dx + dy * dy
  if (lenSq === 0) {
    return Math.hypot(px - ax, py - ay)
  }
  const t = Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / lenSq))
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
}

/**
 * Menemukan ID objek goresan atau teks yang disentuh oleh penghapus di koordinat ternormalisasi.
 */
export function findHitItemIds(
  items: BoardItem[],
  x: number,
  y: number,
  radius = 0.018,
): string[] {
  const hitIds: string[] = []

  for (const item of items) {
    if (item.kind === 'stroke') {
      const effectiveRadius =
        radius + (item.tool === 'highlighter' ? 0.012 : 0.004) + Math.min(0.02, item.width / 1000)

      if (item.points.length === 1) {
        const [px, py] = item.points[0]
        if (Math.hypot(x - px, y - py) <= effectiveRadius) {
          hitIds.push(item.id)
        }
        continue
      }

      for (let i = 0; i < item.points.length - 1; i++) {
        const [ax, ay] = item.points[i]
        const [bx, by] = item.points[i + 1]
        if (distanceToSegment(x, y, ax, ay, bx, by) <= effectiveRadius) {
          hitIds.push(item.id)
          break
        }
      }
      continue
    }

    // Text item: textBaseline 'top'
    const approxWidth = Math.max(0.05, item.text.length * (item.fontSize / 1100))
    const approxHeight = Math.max(0.035, item.fontSize / 520)
    if (
      x >= item.x - radius &&
      x <= item.x + approxWidth + radius &&
      y >= item.y - radius &&
      y <= item.y + approxHeight + radius
    ) {
      hitIds.push(item.id)
    }
  }

  return hitIds
}

function isBoardScope(val: unknown): val is BoardScope {
  return val === 'whiteboard' || val === 'screenshare'
}

function isPointPair(val: unknown): val is [number, number] {
  return (
    Array.isArray(val) &&
    val.length === 2 &&
    typeof val[0] === 'number' &&
    Number.isFinite(val[0]) &&
    typeof val[1] === 'number' &&
    Number.isFinite(val[1])
  )
}

function isBoardItem(val: unknown): val is BoardItem {
  if (!val || typeof val !== 'object') return false
  const obj = val as Record<string, unknown>

  if (
    typeof obj.id !== 'string' ||
    !obj.id ||
    !isBoardScope(obj.scope) ||
    typeof obj.authorId !== 'string' ||
    typeof obj.color !== 'string'
  ) {
    return false
  }

  if (obj.kind === 'stroke') {
    return (
      (obj.tool === 'pen' || obj.tool === 'highlighter') &&
      typeof obj.width === 'number' &&
      Number.isFinite(obj.width) &&
      Array.isArray(obj.points) &&
      obj.points.length > 0 &&
      obj.points.every(isPointPair)
    )
  }

  if (obj.kind === 'text') {
    return (
      typeof obj.fontSize === 'number' &&
      Number.isFinite(obj.fontSize) &&
      typeof obj.x === 'number' &&
      Number.isFinite(obj.x) &&
      typeof obj.y === 'number' &&
      Number.isFinite(obj.y) &&
      typeof obj.text === 'string' &&
      obj.text.length > 0
    )
  }

  return false
}

const textEncoder = new TextEncoder()
const textDecoder = new TextDecoder()

export function encodeBoardMessage(message: BoardMessage): Uint8Array {
  return textEncoder.encode(JSON.stringify(message))
}

export function decodeBoardMessage(payload: Uint8Array): BoardMessage | null {
  try {
    const raw = JSON.parse(textDecoder.decode(payload)) as Record<string, unknown>
    if (!raw || typeof raw !== 'object') return null

    switch (raw.type) {
      case 'item-add':
        return isBoardItem(raw.item) ? { type: 'item-add', item: raw.item } : null

      case 'item-draft':
        return isBoardItem(raw.item) && raw.item.kind === 'stroke'
          ? { type: 'item-draft', item: raw.item }
          : null

      case 'item-erase':
        return isBoardScope(raw.scope) &&
          Array.isArray(raw.ids) &&
          raw.ids.every((id) => typeof id === 'string')
          ? { type: 'item-erase', scope: raw.scope, ids: raw.ids }
          : null

      case 'board-clear':
        return isBoardScope(raw.scope) ? { type: 'board-clear', scope: raw.scope } : null

      case 'board-toggle':
        return typeof raw.open === 'boolean' ? { type: 'board-toggle', open: raw.open } : null

      case 'lock-toggle':
        return typeof raw.allowStudentDraw === 'boolean'
          ? { type: 'lock-toggle', allowStudentDraw: raw.allowStudentDraw }
          : null

      case 'sync-request':
        return { type: 'sync-request' }

      case 'sync-batch':
        return isBoardScope(raw.scope) &&
          Array.isArray(raw.items) &&
          raw.items.every(isBoardItem)
          ? {
              type: 'sync-batch',
              scope: raw.scope,
              items: raw.items,
              ...(typeof raw.whiteboardOpen === 'boolean'
                ? { whiteboardOpen: raw.whiteboardOpen }
                : {}),
              ...(typeof raw.allowStudentDraw === 'boolean'
                ? { allowStudentDraw: raw.allowStudentDraw }
                : {}),
              ...(typeof raw.reset === 'boolean' ? { reset: raw.reset } : {}),
            }
          : null

      default:
        return null
    }
  } catch {
    return null
  }
}

export function chunkBoardItems(items: BoardItem[], chunkSize = 20): BoardItem[][] {
  if (items.length === 0) return []
  const chunks: BoardItem[][] = []
  for (let i = 0; i < items.length; i += chunkSize) {
    chunks.push(items.slice(i, i + chunkSize))
  }
  return chunks
}

function mergeUniqueItems(existing: BoardItem[], incoming: BoardItem[]): BoardItem[] {
  if (incoming.length === 0) return existing
  const seen = new Set(existing.map((item) => item.id))
  const additions = incoming.filter((item) => {
    if (seen.has(item.id)) return false
    seen.add(item.id)
    return true
  })
  return additions.length > 0 ? [...existing, ...additions] : existing
}

export function applyBoardMessage(
  state: BoardState,
  message: BoardMessage,
  options?: { senderIsHost?: boolean },
): BoardState {
  const senderIsHost = options?.senderIsHost ?? true

  switch (message.type) {
    case 'board-toggle':
      if (!senderIsHost) return state
      return { ...state, whiteboardOpen: message.open }

    case 'lock-toggle':
      if (!senderIsHost) return state
      return { ...state, allowStudentDraw: message.allowStudentDraw }

    case 'item-add': {
      if (!state.allowStudentDraw && !senderIsHost) return state
      const scope = message.item.scope
      return {
        ...state,
        items: {
          ...state.items,
          [scope]: mergeUniqueItems(state.items[scope], [message.item]),
        },
      }
    }

    case 'item-erase': {
      if (!state.allowStudentDraw && !senderIsHost) return state
      if (message.ids.length === 0) return state
      const removeSet = new Set(message.ids)
      const current = state.items[message.scope]
      const filtered = current.filter((item) => !removeSet.has(item.id))
      if (filtered.length === current.length) return state
      return {
        ...state,
        items: {
          ...state.items,
          [message.scope]: filtered,
        },
      }
    }

    case 'board-clear': {
      if (!state.allowStudentDraw && !senderIsHost) return state
      if (state.items[message.scope].length === 0) return state
      return {
        ...state,
        items: {
          ...state.items,
          [message.scope]: [],
        },
      }
    }

    case 'sync-batch': {
      const baseItems = message.reset ? [] : state.items[message.scope]
      return {
        whiteboardOpen:
          typeof message.whiteboardOpen === 'boolean'
            ? message.whiteboardOpen
            : state.whiteboardOpen,
        allowStudentDraw:
          typeof message.allowStudentDraw === 'boolean'
            ? message.allowStudentDraw
            : state.allowStudentDraw,
        items: {
          ...state.items,
          [message.scope]: mergeUniqueItems(baseItems, message.items),
        },
      }
    }

    case 'item-draft':
    case 'sync-request':
    default:
      return state
  }
}
