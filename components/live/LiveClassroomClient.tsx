'use client'

import { useState, useCallback, useEffect, useRef, useMemo } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import { LiveKitRoom, useRoomContext } from '@livekit/components-react'
import '@livekit/components-styles'
import ClassroomStage from '@/components/live/ClassroomStage'
import {
  Video,
  VideoOff,
  Mic,
  MicOff,
  ArrowLeft,
  LogOut,
  Calendar,
  Clock,
  User,
  BookOpen,
  AlertCircle,
  Loader2,
  AudioLines,
} from 'lucide-react'
import {
  AudioPresets,
  LocalAudioTrack,
  LocalTrackPublication,
  RoomEvent,
  ScreenSharePresets,
  Track,
  VideoPresets,
  type DisconnectReason,
  type MediaDeviceFailure,
  type RoomOptions,
} from 'livekit-client'
import { createVoiceNoiseFilterProcessor } from '@/lib/audio-noise-filter'
import { getDisconnectFeedback } from '@/lib/live-disconnect'

export interface LiveScheduleInfo {
  id: string
  className: string
  tutorName: string
  dateIso: string
  startTime: string
  endTime: string
  topic: string | null
}

export interface ChildOption {
  id: string
  name: string
}

interface LiveTokenResponse {
  token: string
  wsUrl: string
  roomName?: string
  participantName?: string
}

interface LiveClassroomClientProps {
  schedule: LiveScheduleInfo
  userRole: string
  childOptions: ChildOption[]
  dashboardPath: string
}

function MediaQualityEnhancer({ noiseFilterEnabled }: { noiseFilterEnabled: boolean }) {
  const room = useRoomContext()

  const applyPublicationEnhancements = useCallback(
    async (publication: LocalTrackPublication) => {
      const track = publication.track
      if (!track) return

      if (publication.source === Track.Source.ScreenShare && track.mediaStreamTrack) {
        try {
          track.mediaStreamTrack.contentHint = 'detail'
        } catch {
          // ignore if browser treats contentHint as read-only
        }
        return
      }

      if (publication.source === Track.Source.Microphone && track instanceof LocalAudioTrack) {
        try {
          await track.applyConstraints({
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
            voiceIsolation: true,
          })
        } catch {
          // ignore unsupported hardware/browser audio constraints
        }

        const existingProcessor = track.getProcessor()
        if (noiseFilterEnabled && !existingProcessor) {
          try {
            await track.setProcessor(createVoiceNoiseFilterProcessor())
          } catch {
            // keep raw browser-suppressed audio if Web Audio processor cannot attach
          }
        } else if (!noiseFilterEnabled && existingProcessor) {
          try {
            await track.stopProcessor()
          } catch {
            // ignore teardown errors
          }
        }
      }
    },
    [noiseFilterEnabled]
  )

  useEffect(() => {
    room.localParticipant.trackPublications.forEach((pub) => {
      if (pub instanceof LocalTrackPublication) {
        void applyPublicationEnhancements(pub)
      }
    })

    const onLocalTrackPublished = (pub: LocalTrackPublication) => {
      void applyPublicationEnhancements(pub)
    }

    room.on(RoomEvent.LocalTrackPublished, onLocalTrackPublished)
    return () => {
      room.off(RoomEvent.LocalTrackPublished, onLocalTrackPublished)
    }
  }, [room, applyPublicationEnhancements])

  return null
}

export default function LiveClassroomClient({
  schedule,
  userRole,
  childOptions,
  dashboardPath,
}: LiveClassroomClientProps) {
  const [selectedStudentId, setSelectedStudentId] = useState<string>(
    childOptions[0]?.id ?? ''
  )
  const [camEnabled, setCamEnabled] = useState(true)
  const [micEnabled, setMicEnabled] = useState(true)
  const [noiseFilterEnabled, setNoiseFilterEnabled] = useState(true)
  const [previewBlocked, setPreviewBlocked] = useState(false)
  const [joining, setJoining] = useState(false)
  const [joinError, setJoinError] = useState<string | null>(null)
  const [roomError, setRoomError] = useState<string | null>(null)
  const [tokenData, setTokenData] = useState<LiveTokenResponse | null>(null)

  const videoPreviewRef = useRef<HTMLVideoElement | null>(null)
  const previewStreamRef = useRef<MediaStream | null>(null)
  const manualLeaveRef = useRef(false)

  const roomOptions = useMemo<RoomOptions>(
    () => ({
      adaptiveStream: true,
      dynacast: true,
      webAudioMix: true,
      audioCaptureDefaults: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        voiceIsolation: true,
        channelCount: 1,
        sampleRate: 48000,
      },
      videoCaptureDefaults: {
        resolution: VideoPresets.h1080.resolution,
        facingMode: 'user',
      },
      publishDefaults: {
        audioPreset: AudioPresets.speech,
        dtx: true,
        red: true,
        videoEncoding: VideoPresets.h1080.encoding,
        videoSimulcastLayers: [VideoPresets.h360, VideoPresets.h720],
        screenShareEncoding: ScreenSharePresets.h1080fps30.encoding,
        screenShareSimulcastLayers: [
          ScreenSharePresets.h720fps15,
          ScreenSharePresets.h1080fps15,
        ],
        backupCodec: true,
      },
    }),
    []
  )

  const stopPreviewStream = useCallback(() => {
    if (previewStreamRef.current) {
      previewStreamRef.current.getTracks().forEach((track) => track.stop())
      previewStreamRef.current = null
    }
    if (videoPreviewRef.current) {
      videoPreviewRef.current.srcObject = null
    }
  }, [])

  useEffect(() => {
    if (tokenData || !camEnabled) {
      stopPreviewStream()
      return
    }

    let cancelled = false
    setPreviewBlocked(false)

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setPreviewBlocked(true)
      return
    }

    navigator.mediaDevices
      .getUserMedia({
        video: {
          width: { ideal: 1920 },
          height: { ideal: 1080 },
          frameRate: { ideal: 30 },
          facingMode: 'user',
        },
        audio: false,
      })
      .then((stream) => {
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop())
          return
        }
        previewStreamRef.current = stream
        if (videoPreviewRef.current) {
          videoPreviewRef.current.srcObject = stream
        }
      })
      .catch(() => {
        if (!cancelled) {
          setPreviewBlocked(true)
          setCamEnabled(false)
        }
      })

    return () => {
      cancelled = true
      stopPreviewStream()
    }
  }, [camEnabled, tokenData, stopPreviewStream])

  const formattedDate = new Date(schedule.dateIso).toLocaleDateString('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Jakarta',
  })

  const handleJoin = async () => {
    if (childOptions.length > 1 && !selectedStudentId) {
      setJoinError('Pilih siswa yang akan mengikuti sesi terlebih dahulu.')
      return
    }

    manualLeaveRef.current = false
    setJoining(true)
    setJoinError(null)
    setRoomError(null)

    try {
      const res = await fetch('/api/live/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scheduleId: schedule.id,
          ...(selectedStudentId ? { studentId: selectedStudentId } : {}),
        }),
      })

      const data = await res.json().catch(() => ({}))

      if (!res.ok) {
        const msg =
          (typeof data?.error === 'string' && data.error) ||
          (typeof data?.message === 'string' && data.message) ||
          'Tidak dapat masuk ke ruang kelas saat ini.'
        throw new Error(msg)
      }

      if (!data?.token || !data?.wsUrl) {
        throw new Error('Konfigurasi ruang kelas dari server tidak lengkap.')
      }

      stopPreviewStream()
      setTokenData({
        token: data.token,
        wsUrl: data.wsUrl,
        roomName: data.roomName,
        participantName: data.participantName,
      })
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : 'Terjadi gangguan saat menyambungkan ke ruang kelas.'
      setJoinError(message)
    } finally {
      setJoining(false)
    }
  }

  const handleManualLeave = useCallback(() => {
    manualLeaveRef.current = true
    setTokenData(null)
    setRoomError(null)
    setJoinError(null)
  }, [])

  const handleRoomDisconnected = useCallback((reason?: DisconnectReason) => {
    const feedback = getDisconnectFeedback(reason, manualLeaveRef.current)
    manualLeaveRef.current = false
    setTokenData(null)
    setRoomError(null)
    if (feedback) {
      setJoinError(feedback)
    }
  }, [])

  const handleRoomError = useCallback((err: Error) => {
    setRoomError(
      err?.message ||
        'Koneksi ruang kelas terganggu. Periksa jaringan internet atau izin kamera dan mikrofon.'
    )
  }, [])

  const handleMediaDeviceFailure = useCallback(
    (failure?: MediaDeviceFailure, kind?: MediaDeviceKind) => {
      const deviceLabel =
        kind === 'videoinput'
          ? 'kamera'
          : kind === 'audioinput'
            ? 'mikrofon'
            : 'kamera atau mikrofon'
      setRoomError(
        `Tidak bisa mengakses ${deviceLabel}${failure ? ` (${String(failure)})` : ''}. Izinkan akses perangkat di pengaturan browser Anda.`
      )
    },
    []
  )

  if (tokenData) {
    return (
      <div className="flex h-[100dvh] w-full flex-col overflow-hidden bg-neutral-950 text-white">
        <LiveKitRoom
          serverUrl={tokenData.wsUrl}
          token={tokenData.token}
          connect={true}
          audio={micEnabled}
          video={camEnabled}
          onDisconnected={handleRoomDisconnected}
          onError={handleRoomError}
          onMediaDeviceFailure={handleMediaDeviceFailure}
          options={roomOptions}
          data-lk-theme="default"
          style={{ height: '100%', display: 'flex', flexDirection: 'column' }}
          className="flex flex-1 min-h-0 w-full flex-col bg-neutral-950 text-white"
        >
          <MediaQualityEnhancer noiseFilterEnabled={noiseFilterEnabled} />

          <header className="flex shrink-0 items-center justify-between gap-4 border-b border-neutral-800 bg-neutral-900 px-4 py-2.5 sm:px-5">
            <div className="flex min-w-0 items-center gap-3">
              <Image
                src="/icons/mellyna-icon-192.svg"
                alt="Mellyna Education"
                width={28}
                height={28}
                className="shrink-0 rounded-md"
              />
              <div className="min-w-0">
                <h1 className="truncate text-sm font-semibold text-neutral-100 sm:text-base">
                  {schedule.className}
                </h1>
                <p className="truncate text-xs text-neutral-400">
                  {schedule.tutorName} · {schedule.startTime}–{schedule.endTime} WIB
                  {schedule.topic ? ` · ${schedule.topic}` : ''}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => setNoiseFilterEnabled((v) => !v)}
                aria-pressed={noiseFilterEnabled}
                title="Saring kebisingan latar belakang pada mikrofon"
                className={`hidden sm:inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  noiseFilterEnabled
                    ? 'border-emerald-700/70 bg-emerald-950/60 text-emerald-300 hover:bg-emerald-900/60'
                    : 'border-neutral-700 bg-neutral-800 text-neutral-400 hover:text-neutral-200'
                }`}
              >
                <AudioLines className="h-3.5 w-3.5" />
                {noiseFilterEnabled ? 'Peredam Bising Aktif' : 'Peredam Bising Mati'}
              </button>

              <button
                type="button"
                onClick={handleManualLeave}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-neutral-700 bg-neutral-800 px-3.5 py-1.5 text-xs font-medium text-neutral-200 transition-colors hover:border-rose-700 hover:bg-rose-600 hover:text-white cursor-pointer sm:text-sm"
              >
                <LogOut className="h-3.5 w-3.5" />
                Keluar
              </button>
            </div>
          </header>

          {roomError && (
            <div
              role="alert"
              className="flex shrink-0 items-center justify-between gap-3 border-b border-rose-800 bg-rose-950 px-4 py-2.5 text-xs text-rose-100 sm:text-sm"
            >
              <div className="flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
                <span>{roomError}</span>
              </div>
              <button
                type="button"
                onClick={() => setRoomError(null)}
                className="shrink-0 rounded-md border border-rose-700/60 px-2.5 py-1 text-xs font-medium text-rose-200 hover:bg-rose-900 cursor-pointer"
              >
                Tutup
              </button>
            </div>
          )}

          <div className="relative flex flex-1 min-h-0 w-full overflow-hidden">
            <ClassroomStage isHost={userRole !== 'PARENT'} onDeviceError={setRoomError} />
          </div>
        </LiveKitRoom>
      </div>
    )
  }

  return (
    <div className="min-h-[100dvh] bg-[#F7FAFF] text-[#0C1A5C] dark:bg-slate-950 dark:text-slate-100 flex flex-col">
      <header className="border-b border-[#D6E4FF] bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3.5 sm:px-6">
          <Link
            href={dashboardPath}
            className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 transition-colors hover:text-[#1A56DB] dark:text-slate-300 dark:hover:text-white"
          >
            <ArrowLeft className="h-4 w-4" />
            Kembali ke Jadwal
          </Link>

          <div className="flex items-center gap-2">
            <Image
              src="/icons/mellyna-icon-192.svg"
              alt="Mellyna Education"
              width={24}
              height={24}
              className="rounded-md"
            />
            <span className="text-sm font-semibold text-[#0C1A5C] dark:text-slate-200">
              Mellyna Education
            </span>
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-5xl flex-1 items-center px-4 py-8 sm:px-6 lg:py-12">
        <div className="grid w-full gap-8 lg:grid-cols-12 lg:items-center lg:gap-10">
          {/* Kolom Kiri: Pratinjau Kamera & Kontrol Perangkat */}
          <div className="lg:col-span-7 space-y-3">
            <div className="relative aspect-video w-full overflow-hidden rounded-2xl border border-slate-200 bg-slate-900 shadow-sm dark:border-slate-800">
              {camEnabled && !previewBlocked ? (
                <video
                  ref={videoPreviewRef}
                  autoPlay
                  playsInline
                  muted
                  className="h-full w-full -scale-x-100 object-cover"
                />
              ) : (
                <div className="flex h-full w-full flex-col items-center justify-center gap-2.5 px-6 text-center text-slate-400">
                  <div className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-800 text-slate-300">
                    <VideoOff className="h-5 w-5" />
                  </div>
                  <p className="text-sm font-medium text-slate-300">
                    {previewBlocked
                      ? 'Pratinjau kamera tidak tersedia atau belum diizinkan'
                      : 'Kamera dimatikan'}
                  </p>
                </div>
              )}

              <div className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-2.5 bg-gradient-to-t from-black/70 via-black/30 to-transparent px-4 pb-4 pt-10">
                <button
                  type="button"
                  onClick={() => setMicEnabled((v) => !v)}
                  aria-pressed={micEnabled}
                  className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold transition-colors cursor-pointer sm:text-sm ${
                    micEnabled
                      ? 'bg-white text-slate-900 hover:bg-slate-100'
                      : 'bg-rose-600 text-white hover:bg-rose-700'
                  }`}
                >
                  {micEnabled ? <Mic className="h-4 w-4" /> : <MicOff className="h-4 w-4" />}
                  {micEnabled ? 'Mikrofon Nyala' : 'Mikrofon Mati'}
                </button>

                <button
                  type="button"
                  onClick={() => setCamEnabled((v) => !v)}
                  aria-pressed={camEnabled}
                  className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold transition-colors cursor-pointer sm:text-sm ${
                    camEnabled
                      ? 'bg-white text-slate-900 hover:bg-slate-100'
                      : 'bg-rose-600 text-white hover:bg-rose-700'
                  }`}
                >
                  {camEnabled ? <Video className="h-4 w-4" /> : <VideoOff className="h-4 w-4" />}
                  {camEnabled ? 'Kamera Nyala' : 'Kamera Mati'}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between px-1">
              <span className="text-xs text-slate-600 dark:text-slate-400">
                Peredam bising mikrofon (mengurangi suara kipas &amp; sekitar)
              </span>
              <button
                type="button"
                onClick={() => setNoiseFilterEnabled((v) => !v)}
                aria-pressed={noiseFilterEnabled}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  noiseFilterEnabled
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400'
                }`}
              >
                <AudioLines className="h-3.5 w-3.5" />
                {noiseFilterEnabled ? 'Aktif' : 'Nonaktif'}
              </button>
            </div>
          </div>

          {/* Kolom Kanan: Info Kelas & Aksi Masuk */}
          <div className="lg:col-span-5 space-y-6">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-[#0C1A5C] dark:text-white sm:text-3xl">
                {schedule.className}
              </h1>
              <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
                Periksa kamera dan mikrofon Anda sebelum bergabung ke sesi belajar.
              </p>
            </div>

            <dl className="divide-y divide-slate-200 border-y border-slate-200 text-sm dark:divide-slate-800 dark:border-slate-800">
              <div className="flex items-center gap-3 py-3">
                <User className="h-4 w-4 shrink-0 text-[#1A56DB] dark:text-blue-400" />
                <dt className="text-slate-500 dark:text-slate-400 w-20 shrink-0">Pengajar</dt>
                <dd className="font-semibold text-slate-900 dark:text-white">
                  {schedule.tutorName}
                </dd>
              </div>

              <div className="flex items-center gap-3 py-3">
                <Calendar className="h-4 w-4 shrink-0 text-[#1A56DB] dark:text-blue-400" />
                <dt className="text-slate-500 dark:text-slate-400 w-20 shrink-0">Tanggal</dt>
                <dd className="font-medium text-slate-800 dark:text-slate-200">{formattedDate}</dd>
              </div>

              <div className="flex items-center gap-3 py-3">
                <Clock className="h-4 w-4 shrink-0 text-[#1A56DB] dark:text-blue-400" />
                <dt className="text-slate-500 dark:text-slate-400 w-20 shrink-0">Waktu</dt>
                <dd className="font-medium tabular-nums text-slate-800 dark:text-slate-200">
                  {schedule.startTime} – {schedule.endTime} WIB
                </dd>
              </div>

              {schedule.topic && (
                <div className="flex items-start gap-3 py-3">
                  <BookOpen className="mt-0.5 h-4 w-4 shrink-0 text-[#1A56DB] dark:text-blue-400" />
                  <dt className="text-slate-500 dark:text-slate-400 w-20 shrink-0">Materi</dt>
                  <dd className="font-medium text-slate-800 dark:text-slate-200">
                    {schedule.topic}
                  </dd>
                </div>
              )}

              {userRole === 'PARENT' && childOptions.length === 1 && (
                <div className="flex items-center gap-3 py-3">
                  <User className="h-4 w-4 shrink-0 text-[#1A56DB] dark:text-blue-400" />
                  <dt className="text-slate-500 dark:text-slate-400 w-20 shrink-0">Siswa</dt>
                  <dd className="font-semibold text-slate-900 dark:text-white">
                    {childOptions[0].name}
                  </dd>
                </div>
              )}
            </dl>

            {userRole === 'PARENT' && childOptions.length > 1 && (
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Pilih siswa yang mengikuti sesi
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {childOptions.map((child) => {
                    const active = selectedStudentId === child.id
                    return (
                      <button
                        key={child.id}
                        type="button"
                        onClick={() => setSelectedStudentId(child.id)}
                        className={`rounded-xl border px-3.5 py-2.5 text-left text-sm font-semibold transition-colors cursor-pointer ${
                          active
                            ? 'border-[#1A56DB] bg-[#EEF4FF] text-[#0C1A5C] dark:border-blue-500 dark:bg-blue-950/50 dark:text-white'
                            : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                        }`}
                      >
                        {child.name}
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            {joinError && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-700 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
                <span>{joinError}</span>
              </div>
            )}

            <button
              type="button"
              onClick={handleJoin}
              disabled={joining}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#1A56DB] px-5 py-3.5 text-sm font-semibold text-white transition-colors hover:bg-[#1545B3] disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer"
            >
              {joining ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Menghubungkan...
                </>
              ) : (
                <>
                  <Video className="h-4 w-4" />
                  Gabung ke Kelas
                </>
              )}
            </button>
          </div>
        </div>
      </main>
    </div>
  )
}
