import {
  BOARD_COLORS,
  BRUSH_WIDTHS,
  LIVE_BOARD_TOPIC,
  applyBoardMessage,
  chunkBoardItems,
  compactPoints,
  computeMediaFitRect,
  createInitialBoardState,
  decodeBoardMessage,
  encodeBoardMessage,
  findHitItemIds,
  type BoardItem,
  type StrokeItem,
  type TextItem,
} from '@/lib/live-board'

describe('lib/live-board', () => {
  it('exposes topic, multiple colors, and brush widths', () => {
    expect(LIVE_BOARD_TOPIC).toBe('live-board-v1')
    expect(BOARD_COLORS.length).toBeGreaterThanOrEqual(6)
    expect(new Set(BOARD_COLORS.map((c) => c.hex)).size).toBe(BOARD_COLORS.length)
    expect(BRUSH_WIDTHS.length).toBeGreaterThanOrEqual(3)
  })

  describe('computeMediaFitRect', () => {
    it('letterboxes landscape media inside portrait container', () => {
      const rect = computeMediaFitRect(400, 800, 1920, 1080)
      expect(rect.width).toBeCloseTo(400, 2)
      expect(rect.height).toBeCloseTo(225, 2)
      expect(rect.left).toBeCloseTo(0, 2)
      expect(rect.top).toBeCloseTo(287.5, 2)
    })

    it('pillarboxes portrait media inside wide container', () => {
      const rect = computeMediaFitRect(1000, 500, 500, 1000)
      expect(rect.width).toBeCloseTo(250, 2)
      expect(rect.height).toBeCloseTo(500, 2)
      expect(rect.left).toBeCloseTo(375, 2)
      expect(rect.top).toBeCloseTo(0, 2)
    })

    it('falls back safely when media dimensions are zero', () => {
      const rect = computeMediaFitRect(640, 360, 0, 0)
      expect(rect).toEqual({ left: 0, top: 0, width: 640, height: 360 })
    })
  })

  describe('compactPoints', () => {
    it('rounds coordinates to 4 decimals and removes near-duplicate points while keeping last point', () => {
      const result = compactPoints(
        [
          [0.123456, 0.234567],
          [0.1239, 0.2349], // very close, dropped
          [0.3, 0.4],
          [0.3005, 0.4005], // final endpoint always retained if >1 input points
        ],
        0.003
      )
      expect(result[0]).toEqual([0.1235, 0.2346])
      expect(result).toContainEqual([0.3, 0.4])
      expect(result[result.length - 1]).toEqual([0.3005, 0.4005])
    })

    it('preserves a single point dot', () => {
      expect(compactPoints([[0.5, 0.5]])).toEqual([[0.5, 0.5]])
    })
  })

  describe('findHitItemIds', () => {
    const stroke: StrokeItem = {
      id: 's1',
      kind: 'stroke',
      scope: 'whiteboard',
      authorId: 'u1',
      tool: 'pen',
      color: '#DC2626',
      width: 4,
      points: [
        [0.1, 0.1],
        [0.5, 0.1],
      ],
    }

    const label: TextItem = {
      id: 't1',
      kind: 'text',
      scope: 'whiteboard',
      authorId: 'u1',
      color: '#2563EB',
      fontSize: 18,
      x: 0.7,
      y: 0.7,
      text: '2 + 2 = 4',
    }

    const items: BoardItem[] = [stroke, label]

    it('detects hits near stroke segments', () => {
      expect(findHitItemIds(items, 0.3, 0.11, 0.02)).toEqual(['s1'])
      expect(findHitItemIds(items, 0.3, 0.3, 0.02)).toEqual([])
    })

    it('detects hits on text annotations', () => {
      expect(findHitItemIds(items, 0.74, 0.71, 0.02)).toEqual(['t1'])
    })
  })

  describe('encodeBoardMessage & decodeBoardMessage', () => {
    it('round-trips valid board messages', () => {
      const encoded = encodeBoardMessage({
        type: 'item-add',
        item: {
          id: 'item-1',
          kind: 'stroke',
          scope: 'screenshare',
          authorId: 'tutor-1',
          tool: 'highlighter',
          color: '#EA580C',
          width: 12,
          points: [
            [0.2, 0.2],
            [0.8, 0.2],
          ],
        },
      })

      expect(encoded).toBeInstanceOf(Uint8Array)
      const decoded = decodeBoardMessage(encoded)
      expect(decoded).toEqual({
        type: 'item-add',
        item: {
          id: 'item-1',
          kind: 'stroke',
          scope: 'screenshare',
          authorId: 'tutor-1',
          tool: 'highlighter',
          color: '#EA580C',
          width: 12,
          points: [
            [0.2, 0.2],
            [0.8, 0.2],
          ],
        },
      })
    })

    it('returns null for malformed or unknown payloads', () => {
      const invalidBytes = new TextEncoder().encode('{"type":"unknown"}')
      expect(decodeBoardMessage(invalidBytes)).toBeNull()
      expect(decodeBoardMessage(new TextEncoder().encode('not-json'))).toBeNull()
    })
  })

  describe('applyBoardMessage', () => {
    const sampleStroke: StrokeItem = {
      id: 'stroke-1',
      kind: 'stroke',
      scope: 'whiteboard',
      authorId: 'user-1',
      tool: 'pen',
      color: '#111827',
      width: 4,
      points: [
        [0.1, 0.1],
        [0.2, 0.2],
      ],
    }

    it('adds, deduplicates by id, erases, and clears items within scope only', () => {
      let state = createInitialBoardState()
      const screenText: TextItem = {
        id: 'screen-1',
        kind: 'text',
        scope: 'screenshare',
        authorId: 'user-1',
        color: '#2563EB',
        fontSize: 18,
        x: 0.5,
        y: 0.5,
        text: 'Catatan',
      }

      state = applyBoardMessage(state, { type: 'item-add', item: sampleStroke })
      state = applyBoardMessage(state, { type: 'item-add', item: sampleStroke }) // idempotent
      state = applyBoardMessage(state, { type: 'item-add', item: screenText })

      expect(state.items.whiteboard).toHaveLength(1)
      expect(state.items.screenshare).toHaveLength(1)

      state = applyBoardMessage(state, {
        type: 'item-erase',
        scope: 'whiteboard',
        ids: ['stroke-1'],
      })
      expect(state.items.whiteboard).toHaveLength(0)
      expect(state.items.screenshare).toHaveLength(1)

      state = applyBoardMessage(state, { type: 'item-add', item: sampleStroke })
      state = applyBoardMessage(state, { type: 'board-clear', scope: 'whiteboard' })
      expect(state.items.whiteboard).toHaveLength(0)
      expect(state.items.screenshare).toHaveLength(1)
    })

    it('enforces host-only lock/board toggles and drops non-host draws when locked', () => {
      let state = createInitialBoardState()

      state = applyBoardMessage(
        state,
        { type: 'lock-toggle', allowStudentDraw: false },
        { senderIsHost: true }
      )
      expect(state.allowStudentDraw).toBe(false)

      // Non-host trying to unlock is ignored
      state = applyBoardMessage(
        state,
        { type: 'lock-toggle', allowStudentDraw: true },
        { senderIsHost: false }
      )
      expect(state.allowStudentDraw).toBe(false)

      // Non-host item-add when locked is ignored
      state = applyBoardMessage(
        state,
        { type: 'item-add', item: sampleStroke },
        { senderIsHost: false }
      )
      expect(state.items.whiteboard).toHaveLength(0)

      // Host can still draw when student drawing is locked
      state = applyBoardMessage(
        state,
        { type: 'item-add', item: sampleStroke },
        { senderIsHost: true }
      )
      expect(state.items.whiteboard).toHaveLength(1)
    })

    it('merges sync-batch snapshots cleanly and chunks large lists', () => {
      const many: BoardItem[] = Array.from({ length: 45 }, (_, idx) => ({
        ...sampleStroke,
        id: `s-${idx}`,
      }))
      const chunks = chunkBoardItems(many, 20)
      expect(chunks.map((c) => c.length)).toEqual([20, 20, 5])

      let state = createInitialBoardState()
      chunks.forEach((chunk, index) => {
        state = applyBoardMessage(state, {
          type: 'sync-batch',
          scope: 'whiteboard',
          items: chunk,
          whiteboardOpen: true,
          allowStudentDraw: true,
          reset: index === 0,
        })
      })

      expect(state.whiteboardOpen).toBe(true)
      expect(state.items.whiteboard).toHaveLength(45)
    })
  })
})
