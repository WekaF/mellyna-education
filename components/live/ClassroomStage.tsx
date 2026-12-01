'use client'

import { type ComponentProps, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  CarouselLayout,
  Chat,
  ConnectionStateToast,
  ControlBar,
  GridLayout,
  LayoutContextProvider,
  ParticipantTile,
  RoomAudioRenderer,
  VideoTrack,
  useDataChannel,
  useLocalParticipant,
  useRoomContext,
  useTracks,
  type WidgetState,
} from '@livekit/components-react'
import { ConnectionState, Track, type Participant } from 'livekit-client'
import { PenTool, Monitor, MonitorUp, MonitorOff, PencilLine, Lock } from 'lucide-react'
import { toggleScreenShareSafely } from '@/lib/screen-share'
import {
  BOARD_COLORS,
  BRUSH_WIDTHS,
  LIVE_BOARD_TOPIC,
  applyBoardMessage,
  chunkBoardItems,
  computeMediaFitRect,
  createInitialBoardState,
  decodeBoardMessage,
  encodeBoardMessage,
  type BoardItem,
  type BoardMessage,
  type BoardScope,
  type BoardState,
  type DrawTool,
  type FitRect,
  type StrokeItem,
} from '@/lib/live-board'
import AnnotationCanvas from '@/components/live/AnnotationCanvas'
import BoardToolbar from '@/components/live/BoardToolbar'

interface ClassroomStageProps {
  isHost: boolean
  onDeviceError?: (message: string) => void
}

type StageMode = 'whiteboard' | 'screenshare'

function isRemoteParticipantHost(participant?: Participant): boolean {
  if (!participant?.metadata) return false
  try {
    const parsed = JSON.parse(participant.metadata) as { role?: string }
    return parsed.role === 'TUTOR' || parsed.role === 'ADMIN' || parsed.role === 'SUPER_ADMIN'
  } catch {
    return false
  }
}

export default function ClassroomStage({ isHost, onDeviceError }: ClassroomStageProps) {
  const room = useRoomContext()
  const { localParticipant, isScreenShareEnabled } = useLocalParticipant()
  const localIdentity = localParticipant?.identity || 'local-user'
  const [screenShareBusy, setScreenShareBusy] = useState(false)

  const [widgetState, setWidgetState] = useState<WidgetState>({
    showChat: false,
    unreadMessages: 0,
  })

  const [boardState, setBoardState] = useState<BoardState>(() => createInitialBoardState())
  const boardStateRef = useRef(boardState)
  boardStateRef.current = boardState

  const [draftMap, setDraftMap] = useState<
    Record<BoardScope, Record<string, { item: StrokeItem; updatedAt: number }>>
  >({
    whiteboard: {},
    screenshare: {},
  })

  const [tool, setTool] = useState<DrawTool>('pen')
  const [color, setColor] = useState<string>(BOARD_COLORS[1].hex) // Merah kontras untuk papan & layar
  const [brushWidth, setBrushWidth] = useState<number>(BRUSH_WIDTHS[1].value)
  const [screenAnnotateActive, setScreenAnnotateActive] = useState(false)
  const [preferredMode, setPreferredMode] = useState<StageMode>('screenshare')

  // Tracks kamera & screen share
  const cameraTracks = useTracks(
    [{ source: Track.Source.Camera, withPlaceholder: true }],
    { onlySubscribed: false },
  )
  const screenShareTracks = useTracks(
    [{ source: Track.Source.ScreenShare, withPlaceholder: false }],
    { onlySubscribed: false },
  )
  type VideoTrackRef = NonNullable<ComponentProps<typeof VideoTrack>['trackRef']>
  const activeScreenTrack = screenShareTracks.find((t): t is VideoTrackRef =>
    Boolean(t.publication),
  )

  // Deteksi transisi screen share mulai & berakhir
  const prevHasScreenShareRef = useRef(false)
  useEffect(() => {
    const hasScreen = Boolean(activeScreenTrack)
    if (hasScreen && !prevHasScreenShareRef.current) {
      setPreferredMode('screenshare')
    }
    if (!hasScreen && prevHasScreenShareRef.current) {
      setScreenAnnotateActive(false)
      setBoardState((prev) => applyBoardMessage(prev, { type: 'board-clear', scope: 'screenshare' }))
      setDraftMap((prev) => ({ ...prev, screenshare: {} }))
    }
    prevHasScreenShareRef.current = hasScreen
  }, [activeScreenTrack])

  // Pilih tampilan stage saat ini
  const showWhiteboard =
    boardState.whiteboardOpen && (!activeScreenTrack || preferredMode === 'whiteboard')
  const showScreenShare = Boolean(activeScreenTrack) && !showWhiteboard

  // Hitung ukuran tepat kanvas whiteboard (rasio 16:9) dan video screen share
  const whiteboardBoxRef = useRef<HTMLDivElement | null>(null)
  const [whiteboardRect, setWhiteboardRect] = useState<FitRect>({
    left: 0,
    top: 0,
    width: 0,
    height: 0,
  })

  useEffect(() => {
    if (!showWhiteboard) return
    const el = whiteboardBoxRef.current
    if (!el) return

    const update = () => {
      const rect = el.getBoundingClientRect()
      setWhiteboardRect(computeMediaFitRect(rect.width, rect.height, 16, 9))
    }

    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [showWhiteboard, widgetState.showChat])

  const screenWrapperRef = useRef<HTMLDivElement | null>(null)
  const [screenFitRect, setScreenFitRect] = useState<FitRect>({
    left: 0,
    top: 0,
    width: 0,
    height: 0,
  })

  useEffect(() => {
    if (!showScreenShare) return
    const wrapper = screenWrapperRef.current
    if (!wrapper) return

    const recalculate = () => {
      const box = wrapper.getBoundingClientRect()
      const video = wrapper.querySelector('video')
      const vw = video?.videoWidth || 0
      const vh = video?.videoHeight || 0
      setScreenFitRect(computeMediaFitRect(box.width, box.height, vw, vh))
    }

    recalculate()

    const resizeObserver = new ResizeObserver(recalculate)
    resizeObserver.observe(wrapper)

    const videoEl = wrapper.querySelector('video')
    if (videoEl) {
      videoEl.addEventListener('loadedmetadata', recalculate)
      videoEl.addEventListener('resize', recalculate)
    }

    const mutationObserver = new MutationObserver(() => {
      recalculate()
      const nextVideo = wrapper.querySelector('video')
      if (nextVideo) {
        nextVideo.addEventListener('loadedmetadata', recalculate)
        nextVideo.addEventListener('resize', recalculate)
      }
    })
    mutationObserver.observe(wrapper, { childList: true, subtree: true })

    return () => {
      resizeObserver.disconnect()
      mutationObserver.disconnect()
      if (videoEl) {
        videoEl.removeEventListener('loadedmetadata', recalculate)
        videoEl.removeEventListener('resize', recalculate)
      }
    }
  }, [showScreenShare, activeScreenTrack, widgetState.showChat])

  // Sinkronisasi DataChannel LiveKit
  const sendRef = useRef<
    ((payload: Uint8Array, options: { reliable?: boolean; destinationIdentities?: string[]; topic?: string }) => Promise<void>) | null
  >(null)

  const handleIncomingData = useCallback(
    (msg: { payload: Uint8Array; from?: Participant }) => {
      const decoded = decodeBoardMessage(msg.payload)
      if (!decoded) return

      if (decoded.type === 'sync-request') {
        const requesterId = msg.from?.identity
        if (!requesterId || !sendRef.current) return

        // Jawab hanya dari host (atau jika tidak ada host di room, peserta dengan state terbanyak)
        const remoteHasHost = Array.from(room.remoteParticipants.values()).some((p) =>
          isRemoteParticipantHost(p),
        )
        const shouldReply = isHost || !remoteHasHost
        if (!shouldReply) return

        const snapshot = boardStateRef.current
        const scopes: BoardScope[] = ['whiteboard', 'screenshare']

        scopes.forEach((scope, scopeIdx) => {
          const chunks = chunkBoardItems(snapshot.items[scope], 20)
          if (chunks.length === 0) {
            if (scopeIdx === 0) {
              void sendRef.current?.(
                encodeBoardMessage({
                  type: 'sync-batch',
                  scope,
                  items: [],
                  whiteboardOpen: snapshot.whiteboardOpen,
                  allowStudentDraw: snapshot.allowStudentDraw,
                  reset: true,
                }),
                {
                  reliable: true,
                  topic: LIVE_BOARD_TOPIC,
                  destinationIdentities: [requesterId],
                },
              )
            }
            return
          }

          chunks.forEach((chunk, chunkIdx) => {
            void sendRef.current?.(
              encodeBoardMessage({
                type: 'sync-batch',
                scope,
                items: chunk,
                ...(scopeIdx === 0 && chunkIdx === 0
                  ? {
                      whiteboardOpen: snapshot.whiteboardOpen,
                      allowStudentDraw: snapshot.allowStudentDraw,
                    }
                  : {}),
                reset: chunkIdx === 0,
              }),
              {
                reliable: true,
                topic: LIVE_BOARD_TOPIC,
                destinationIdentities: [requesterId],
              },
            )
          })
        })
        return
      }

      if (decoded.type === 'item-draft') {
        const senderIsHost = isRemoteParticipantHost(msg.from)
        if (!boardStateRef.current.allowStudentDraw && !senderIsHost) return
        setDraftMap((prev) => ({
          ...prev,
          [decoded.item.scope]: {
            ...prev[decoded.item.scope],
            [decoded.item.id]: { item: decoded.item, updatedAt: Date.now() },
          },
        }))
        return
      }

      if (decoded.type === 'item-add') {
        setDraftMap((prev) => {
          const scopeDrafts = prev[decoded.item.scope]
          if (!scopeDrafts[decoded.item.id]) return prev
          const nextScope = { ...scopeDrafts }
          delete nextScope[decoded.item.id]
          return { ...prev, [decoded.item.scope]: nextScope }
        })
      }

      if (decoded.type === 'board-clear') {
        setDraftMap((prev) => ({ ...prev, [decoded.scope]: {} }))
      }

      if (decoded.type === 'board-toggle' && isRemoteParticipantHost(msg.from)) {
        if (decoded.open) {
          setPreferredMode('whiteboard')
        }
      }

      const senderIsHost = isRemoteParticipantHost(msg.from)
      setBoardState((prev) => applyBoardMessage(prev, decoded, { senderIsHost }))
    },
    [isHost, room.remoteParticipants],
  )

  const { send } = useDataChannel(LIVE_BOARD_TOPIC, handleIncomingData)
  sendRef.current = send

  // Minta snapshot saat baru masuk room
  const requestedSyncRef = useRef(false)
  useEffect(() => {
    if (requestedSyncRef.current) return
    const timer = setTimeout(() => {
      if (room.state === ConnectionState.Connected) {
        requestedSyncRef.current = true
        void send(encodeBoardMessage({ type: 'sync-request' }), {
          reliable: true,
          topic: LIVE_BOARD_TOPIC,
        }).catch(() => {
          // ignore if room is disconnecting
        })
      }
    }, 350)
    return () => clearTimeout(timer)
  }, [room.state, send])

  // Bersihkan draft usang (>8 detik) jika paket final sempat putus
  useEffect(() => {
    const interval = setInterval(() => {
      const cutoff = Date.now() - 8000
      setDraftMap((prev) => {
        let changed = false
        const next: typeof prev = { whiteboard: { ...prev.whiteboard }, screenshare: { ...prev.screenshare } }
        for (const scope of ['whiteboard', 'screenshare'] as const) {
          for (const [id, entry] of Object.entries(next[scope])) {
            if (entry.updatedAt < cutoff) {
              delete next[scope][id]
              changed = true
            }
          }
        }
        return changed ? next : prev
      })
    }, 3000)
    return () => clearInterval(interval)
  }, [])

  const dispatchAndBroadcast = useCallback(
    (message: BoardMessage, reliable = true) => {
      if (message.type !== 'item-draft' && message.type !== 'sync-request') {
        setBoardState((prev) => applyBoardMessage(prev, message, { senderIsHost: isHost }))
      }
      void send(encodeBoardMessage(message), {
        reliable,
        topic: LIVE_BOARD_TOPIC,
      }).catch(() => {
        // ignore transient send errors
      })
    },
    [isHost, send],
  )

  const canDraw = isHost || boardState.allowStudentDraw

  const handleToggleWhiteboard = () => {
    if (!isHost) {
      if (boardState.whiteboardOpen) {
        setPreferredMode((m) => (m === 'whiteboard' ? 'screenshare' : 'whiteboard'))
      }
      return
    }
    const nextOpen = !boardState.whiteboardOpen
    if (nextOpen) {
      setPreferredMode('whiteboard')
    }
    dispatchAndBroadcast({ type: 'board-toggle', open: nextOpen })
  }

  const handleAddItem = useCallback(
    (item: BoardItem) => {
      if (!canDraw) return
      dispatchAndBroadcast({ type: 'item-add', item }, true)
    },
    [canDraw, dispatchAndBroadcast],
  )

  const handleDraftStroke = useCallback(
    (item: StrokeItem) => {
      if (!canDraw) return
      void send(encodeBoardMessage({ type: 'item-draft', item }), {
        reliable: false,
        topic: LIVE_BOARD_TOPIC,
      }).catch(() => {
        // lossy drafts are optional
      })
    },
    [canDraw, send],
  )

  const handleEraseIds = useCallback(
    (scope: BoardScope, ids: string[]) => {
      if (!canDraw || ids.length === 0) return
      dispatchAndBroadcast({ type: 'item-erase', scope, ids }, true)
    },
    [canDraw, dispatchAndBroadcast],
  )

  const handleUndo = (scope: BoardScope) => {
    if (!canDraw) return
    const items = boardState.items[scope]
    let target = [...items].reverse().find((item) => item.authorId === localIdentity)
    if (!target && isHost) {
      target = items[items.length - 1]
    }
    if (!target) return
    dispatchAndBroadcast({ type: 'item-erase', scope, ids: [target.id] }, true)
  }

  const handleClear = (scope: BoardScope) => {
    if (!canDraw) return
    setDraftMap((prev) => ({ ...prev, [scope]: {} }))
    dispatchAndBroadcast({ type: 'board-clear', scope }, true)
  }

  const handleToggleStudentLock = () => {
    if (!isHost) return
    dispatchAndBroadcast({
      type: 'lock-toggle',
      allowStudentDraw: !boardState.allowStudentDraw,
    })
  }

  const whiteboardDrafts = useMemo(
    () => Object.values(draftMap.whiteboard).map((entry) => entry.item),
    [draftMap.whiteboard],
  )
  const screenDrafts = useMemo(
    () => Object.values(draftMap.screenshare).map((entry) => entry.item),
    [draftMap.screenshare],
  )

  const canUndoScope = (scope: BoardScope) => {
    const items = boardState.items[scope]
    if (items.length === 0) return false
    if (isHost) return true
    return items.some((item) => item.authorId === localIdentity)
  }

  return (
    <div className="lk-video-conference flex-1 min-h-0">
      <LayoutContextProvider onWidgetChange={setWidgetState}>
        <div className="lk-video-conference-inner flex h-full min-h-0 flex-col">
          {/* Area Stage Utama */}
          <div className="relative flex flex-1 min-h-0 flex-col gap-2 overflow-hidden p-2 sm:p-3">
            {/* Switch tab saat Share Screen dan Papan Tulis sama-sama aktif */}
            {activeScreenTrack && boardState.whiteboardOpen && (
              <div className="flex shrink-0 items-center justify-center">
                <div className="inline-flex rounded-lg border border-neutral-700 bg-neutral-900 p-0.5 text-xs font-medium">
                  <button
                    type="button"
                    onClick={() => setPreferredMode('screenshare')}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 transition-colors cursor-pointer ${
                      showScreenShare
                        ? 'bg-[#1A56DB] text-white'
                        : 'text-neutral-300 hover:text-white'
                    }`}
                  >
                    <Monitor className="h-3.5 w-3.5" />
                    Layar Dibagikan
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreferredMode('whiteboard')}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 transition-colors cursor-pointer ${
                      showWhiteboard
                        ? 'bg-[#1A56DB] text-white'
                        : 'text-neutral-300 hover:text-white'
                    }`}
                  >
                    <PenTool className="h-3.5 w-3.5" />
                    Papan Tulis
                  </button>
                </div>
              </div>
            )}

            {showWhiteboard ? (
              <div className="flex flex-1 min-h-0 flex-col gap-2 lg:flex-row">
                {/* Strip Kamera Peserta */}
                <div className="h-24 shrink-0 overflow-hidden lg:h-full lg:w-52">
                  <CarouselLayout tracks={cameraTracks} className="h-full w-full">
                    <ParticipantTile />
                  </CarouselLayout>
                </div>

                {/* Area Papan Tulis */}
                <div className="flex flex-1 min-h-0 flex-col gap-2">
                  <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
                    {canDraw ? (
                      <BoardToolbar
                        tool={tool}
                        color={color}
                        width={brushWidth}
                        canUndo={canUndoScope('whiteboard')}
                        hasItems={boardState.items.whiteboard.length > 0}
                        isHost={isHost}
                        allowStudentDraw={boardState.allowStudentDraw}
                        onSelectTool={setTool}
                        onSelectColor={setColor}
                        onSelectWidth={setBrushWidth}
                        onUndo={() => handleUndo('whiteboard')}
                        onClearAll={() => handleClear('whiteboard')}
                        onToggleStudentLock={handleToggleStudentLock}
                        onClose={isHost ? () => dispatchAndBroadcast({ type: 'board-toggle', open: false }) : undefined}
                        closeLabel="Tutup Papan"
                      />
                    ) : (
                      <div className="inline-flex items-center gap-2 rounded-lg border border-neutral-700 bg-neutral-900 px-3 py-1.5 text-xs text-amber-300">
                        <Lock className="h-3.5 w-3.5" />
                        Papan tulis sedang dikunci oleh pengajar (mode lihat)
                      </div>
                    )}
                  </div>

                  <div
                    ref={whiteboardBoxRef}
                    className="relative flex-1 min-h-0 w-full overflow-hidden"
                  >
                    {whiteboardRect.width > 0 && whiteboardRect.height > 0 && (
                      <div
                        className="absolute"
                        style={{
                          left: whiteboardRect.left,
                          top: whiteboardRect.top,
                          width: whiteboardRect.width,
                          height: whiteboardRect.height,
                        }}
                      >
                        <AnnotationCanvas
                          scope="whiteboard"
                          items={boardState.items.whiteboard}
                          drafts={whiteboardDrafts}
                          interactive={canDraw}
                          tool={tool}
                          color={color}
                          width={brushWidth}
                          authorId={localIdentity}
                          surface="light"
                          onAddItem={handleAddItem}
                          onDraftStroke={handleDraftStroke}
                          onEraseIds={(ids) => handleEraseIds('whiteboard', ids)}
                        />
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ) : showScreenShare && activeScreenTrack ? (
              <div className="flex flex-1 min-h-0 flex-col gap-2 lg:flex-row">
                {/* Strip Kamera Peserta */}
                <div className="h-24 shrink-0 overflow-hidden lg:h-full lg:w-52">
                  <CarouselLayout tracks={cameraTracks} className="h-full w-full">
                    <ParticipantTile />
                  </CarouselLayout>
                </div>

                {/* Area Share Screen + Overlay Coretan */}
                <div className="flex flex-1 min-h-0 flex-col gap-2">
                  <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-medium text-neutral-300">
                      Berbagi layar: {activeScreenTrack.participant.name || activeScreenTrack.participant.identity}
                    </div>

                    {canDraw ? (
                      screenAnnotateActive ? (
                        <BoardToolbar
                          tool={tool}
                          color={color}
                          width={brushWidth}
                          canUndo={canUndoScope('screenshare')}
                          hasItems={boardState.items.screenshare.length > 0}
                          isHost={isHost}
                          allowStudentDraw={boardState.allowStudentDraw}
                          onSelectTool={setTool}
                          onSelectColor={setColor}
                          onSelectWidth={setBrushWidth}
                          onUndo={() => handleUndo('screenshare')}
                          onClearAll={() => handleClear('screenshare')}
                          onToggleStudentLock={handleToggleStudentLock}
                          onClose={() => setScreenAnnotateActive(false)}
                          closeLabel="Selesai Coret"
                        />
                      ) : (
                        <button
                          type="button"
                          onClick={() => setScreenAnnotateActive(true)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#1A56DB] bg-[#1A56DB]/90 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#1545B3] cursor-pointer"
                        >
                          <PencilLine className="h-3.5 w-3.5" />
                          Corat-coret Layar
                        </button>
                      )
                    ) : (
                      <div className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-700 bg-neutral-900 px-3 py-1 text-xs text-amber-300">
                        <Lock className="h-3.5 w-3.5" />
                        Coretan peserta dikunci pengajar
                      </div>
                    )}
                  </div>

                  <div
                    ref={screenWrapperRef}
                    className="relative flex-1 min-h-0 w-full overflow-hidden rounded-xl border border-neutral-800 bg-black"
                  >
                    <VideoTrack
                      trackRef={activeScreenTrack}
                      className="h-full w-full object-contain"
                    />

                    {/* Overlay Kanvas Coretan tepat di atas area video sebenarnya */}
                    {screenFitRect.width > 0 && screenFitRect.height > 0 && (
                      <div
                        className={`absolute z-10 ${
                          screenAnnotateActive && canDraw ? '' : 'pointer-events-none'
                        }`}
                        style={{
                          left: screenFitRect.left,
                          top: screenFitRect.top,
                          width: screenFitRect.width,
                          height: screenFitRect.height,
                        }}
                      >
                        <AnnotationCanvas
                          scope="screenshare"
                          items={boardState.items.screenshare}
                          drafts={screenDrafts}
                          interactive={screenAnnotateActive && canDraw}
                          tool={tool}
                          color={color}
                          width={brushWidth}
                          authorId={localIdentity}
                          surface="transparent"
                          onAddItem={handleAddItem}
                          onDraftStroke={handleDraftStroke}
                          onEraseIds={(ids) => handleEraseIds('screenshare', ids)}
                        />
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div className="lk-grid-layout-wrapper flex-1 min-h-0">
                <GridLayout tracks={cameraTracks}>
                  <ParticipantTile />
                </GridLayout>
              </div>
            )}
          </div>

          {/* Control Bar Terpadu */}
          <div className="flex flex-wrap items-center justify-center gap-2 border-t border-neutral-800 bg-neutral-950/90 px-3 py-2">
            <ControlBar
              controls={{
                microphone: true,
                camera: true,
                screenShare: false,
                chat: true,
                leave: false,
              }}
              onDeviceError={({ source, error: err }) => {
                const label =
                  source === Track.Source.Camera
                    ? 'kamera'
                    : source === Track.Source.Microphone
                      ? 'mikrofon'
                      : 'layar'
                onDeviceError?.(
                  `Gagal mengakses ${label}: ${err?.message || 'periksa izin perangkat di browser.'}`,
                )
              }}
              className="!border-t-0 !bg-transparent !p-0"
            />

            <button
              type="button"
              disabled={screenShareBusy}
              aria-pressed={isScreenShareEnabled}
              onClick={async () => {
                if (!localParticipant || screenShareBusy) return
                setScreenShareBusy(true)
                try {
                  await toggleScreenShareSafely(localParticipant, !isScreenShareEnabled)
                } catch (err: unknown) {
                  const message =
                    err instanceof Error ? err.message : 'Gagal memulai Share Screen pada perangkat ini.'
                  onDeviceError?.(message)
                } finally {
                  setScreenShareBusy(false)
                }
              }}
              className={`lk-button inline-flex items-center gap-2 text-sm font-medium cursor-pointer disabled:opacity-60 ${
                isScreenShareEnabled ? '!bg-[#1A56DB] !text-white' : ''
              }`}
            >
              {isScreenShareEnabled ? (
                <>
                  <MonitorOff className="h-4 w-4" />
                  <span>Hentikan Share</span>
                </>
              ) : (
                <>
                  <MonitorUp className="h-4 w-4" />
                  <span>{screenShareBusy ? 'Memulai...' : 'Share screen'}</span>
                </>
              )}
            </button>

            {(isHost || boardState.whiteboardOpen) && (
              <button
                type="button"
                onClick={handleToggleWhiteboard}
                aria-pressed={showWhiteboard}
                className={`lk-button inline-flex items-center gap-2 text-sm font-medium cursor-pointer ${
                  showWhiteboard ? '!bg-[#1A56DB] !text-white' : ''
                }`}
              >
                <PenTool className="h-4 w-4" />
                <span>
                  {isHost
                    ? boardState.whiteboardOpen
                      ? 'Tutup Papan Tulis'
                      : 'Papan Tulis'
                    : showWhiteboard
                      ? 'Lihat Kamera/Layar'
                      : 'Lihat Papan Tulis'}
                </span>
              </button>
            )}
          </div>
        </div>

        <Chat style={{ display: widgetState.showChat ? 'grid' : 'none' }} />
      </LayoutContextProvider>

      <RoomAudioRenderer />
      <ConnectionStateToast />
    </div>
  )
}
