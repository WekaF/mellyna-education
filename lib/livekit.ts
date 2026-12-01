import { Role } from '@prisma/client'
import { AccessToken, WebhookEvent, WebhookReceiver } from 'livekit-server-sdk'
import { scheduleDayWIB, scheduleStartAt } from '@/lib/checkin-policy'

const LIVE_OPENS_MINUTES_BEFORE = 15
const LIVE_CLOSES_MINUTES_AFTER = 60

export type LiveWindowStatus = 'not-open' | 'open' | 'closed'

export interface LiveKitConfig {
  apiKey: string
  apiSecret: string
  wsUrl: string
}

export interface LiveParticipantMetadata {
  userId: string
  studentId: string | null
  role: Role
  displayName: string
}

export interface CreateLiveTokenParams {
  scheduleId: string
  userId: string
  studentId?: string | null
  role: Role
  displayName: string
}

export function getLiveKitConfig(): LiveKitConfig {
  const apiKey = process.env.LIVEKIT_API_KEY?.trim()
  const apiSecret = process.env.LIVEKIT_API_SECRET?.trim()
  const wsUrl = (process.env.NEXT_PUBLIC_LIVEKIT_URL || process.env.LIVEKIT_URL)?.trim()

  if (apiKey && apiSecret && wsUrl) {
    return { apiKey, apiSecret, wsUrl }
  }

  if (process.env.NODE_ENV === 'development') {
    return {
      apiKey: apiKey || 'devkey',
      apiSecret: apiSecret || 'secret',
      wsUrl: wsUrl || 'ws://localhost:7880',
    }
  }

  throw new Error(
    'Konfigurasi LiveKit belum lengkap: pastikan LIVEKIT_API_KEY, LIVEKIT_API_SECRET, dan NEXT_PUBLIC_LIVEKIT_URL telah diatur.',
  )
}

export function getLiveRoomName(scheduleId: string): string {
  return `schedule-${scheduleId}`
}

export function extractScheduleIdFromRoomName(roomName: string | null | undefined): string | null {
  if (!roomName || !roomName.startsWith('schedule-')) return null
  const scheduleId = roomName.slice('schedule-'.length).trim()
  return scheduleId.length > 0 ? scheduleId : null
}

function scheduleEndAt(date: Date, startTime: string, endTime: string): Date {
  const day = scheduleDayWIB(date)
  const startAt = scheduleStartAt(date, startTime)
  const parsedEnd = new Date(`${day}T${endTime.padStart(5, '0')}:00+07:00`)

  if (Number.isNaN(parsedEnd.getTime())) {
    return new Date(startAt.getTime() + 60 * 60 * 1000)
  }

  if (parsedEnd.getTime() < startAt.getTime()) {
    return new Date(parsedEnd.getTime() + 24 * 60 * 60 * 1000)
  }

  return parsedEnd
}

export function getLiveWindowStatus(
  date: Date,
  startTime: string,
  endTime: string,
  now: Date = new Date(),
): LiveWindowStatus {
  const startAt = scheduleStartAt(date, startTime)
  const endAt = scheduleEndAt(date, startTime, endTime)
  const opensAt = new Date(startAt.getTime() - LIVE_OPENS_MINUTES_BEFORE * 60 * 1000)
  const closesAt = new Date(endAt.getTime() + LIVE_CLOSES_MINUTES_AFTER * 60 * 1000)

  if (now < opensAt) return 'not-open'
  if (now > closesAt) return 'closed'
  return 'open'
}

export function isLiveWindowOpen(
  date: Date,
  startTime: string,
  endTime: string,
  now: Date = new Date(),
): boolean {
  return getLiveWindowStatus(date, startTime, endTime, now) === 'open'
}

export function isLiveHostRole(role: Role): boolean {
  return role === 'TUTOR' || role === 'ADMIN' || role === 'SUPER_ADMIN'
}

export async function createLiveParticipantToken(params: CreateLiveTokenParams): Promise<string> {
  const { apiKey, apiSecret } = getLiveKitConfig()
  const { scheduleId, userId, studentId = null, role, displayName } = params
  const roomName = getLiveRoomName(scheduleId)
  const identity = studentId ? `${userId}:${studentId}` : userId

  const metadata: LiveParticipantMetadata = {
    userId,
    studentId,
    role,
    displayName,
  }

  const token = new AccessToken(apiKey, apiSecret, {
    identity,
    name: displayName,
    metadata: JSON.stringify(metadata),
    ttl: '4h',
  })

  token.addGrant({
    roomJoin: true,
    room: roomName,
    canPublish: true,
    canSubscribe: true,
    canPublishData: true,
    ...(isLiveHostRole(role) ? { roomAdmin: true } : {}),
  })

  return token.toJwt()
}

export async function verifyLiveKitWebhook(
  rawBody: string,
  authHeader: string,
): Promise<WebhookEvent> {
  const { apiKey, apiSecret } = getLiveKitConfig()
  const receiver = new WebhookReceiver(apiKey, apiSecret)
  return receiver.receive(rawBody, authHeader)
}
