import { NextRequest, NextResponse } from 'next/server'
import { Role } from '@prisma/client'
import { prisma } from '@/lib/db'
import {
  extractScheduleIdFromRoomName,
  isLiveHostRole,
  LiveParticipantMetadata,
  verifyLiveKitWebhook,
} from '@/lib/livekit'

const AUTO_ATTENDANCE_MIN_SECONDS = 300
const VALID_ROLES = new Set<string>(Object.values(Role))

function parseParticipantMetadata(raw: string | undefined): LiveParticipantMetadata | null {
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as Partial<LiveParticipantMetadata>
    if (typeof parsed.userId !== 'string' || !parsed.userId.trim()) return null
    if (typeof parsed.role !== 'string' || !VALID_ROLES.has(parsed.role)) return null

    const studentId =
      typeof parsed.studentId === 'string' && parsed.studentId.trim().length > 0
        ? parsed.studentId.trim()
        : null

    return {
      userId: parsed.userId.trim(),
      studentId,
      role: parsed.role as Role,
      displayName: typeof parsed.displayName === 'string' ? parsed.displayName : '',
    }
  } catch {
    return null
  }
}

export async function POST(req: NextRequest) {
  const rawBody = await req.text()
  const authHeader = req.headers.get('authorization') ?? ''

  let event
  try {
    event = await verifyLiveKitWebhook(rawBody, authHeader)
  } catch {
    return NextResponse.json({ error: 'Invalid webhook signature' }, { status: 401 })
  }

  const scheduleId = extractScheduleIdFromRoomName(event.room?.name)
  if (!scheduleId) {
    return NextResponse.json({ received: true, ignored: true })
  }

  const schedule = await prisma.schedule.findUnique({
    where: { id: scheduleId },
    select: { id: true, liveStartedAt: true },
  })
  if (!schedule) {
    return NextResponse.json({ received: true, ignored: true })
  }

  switch (event.event) {
    case 'participant_joined': {
      const meta = parseParticipantMetadata(event.participant?.metadata)
      if (!meta) {
        return NextResponse.json({ received: true, ignored: true })
      }

      const now = new Date()
      await prisma.liveSessionLog.create({
        data: {
          scheduleId,
          userId: meta.userId,
          studentId: meta.studentId,
          role: meta.role,
          joinedAt: now,
        },
      })

      if (isLiveHostRole(meta.role) && !schedule.liveStartedAt) {
        await prisma.schedule.update({
          where: { id: scheduleId },
          data: { liveStartedAt: now },
        })
      }
      break
    }

    case 'participant_left': {
      const meta = parseParticipantMetadata(event.participant?.metadata)
      if (!meta) {
        return NextResponse.json({ received: true, ignored: true })
      }

      const openLog = await prisma.liveSessionLog.findFirst({
        where: {
          scheduleId,
          userId: meta.userId,
          studentId: meta.studentId,
          leftAt: null,
        },
        orderBy: { joinedAt: 'desc' },
      })

      const now = new Date()
      if (openLog) {
        const durationSec = Math.max(
          0,
          Math.floor((now.getTime() - new Date(openLog.joinedAt).getTime()) / 1000),
        )
        await prisma.liveSessionLog.update({
          where: { id: openLog.id },
          data: { leftAt: now, durationSec },
        })
      }

      if (meta.role === 'PARENT' && meta.studentId) {
        const logs = await prisma.liveSessionLog.findMany({
          where: {
            scheduleId,
            studentId: meta.studentId,
          },
          select: { durationSec: true },
        })
        const totalDurationSec = logs.reduce((sum, item) => sum + item.durationSec, 0)

        if (totalDurationSec >= AUTO_ATTENDANCE_MIN_SECONDS) {
          const existingAttendance = await prisma.attendance.findUnique({
            where: {
              studentId_scheduleId: {
                studentId: meta.studentId,
                scheduleId,
              },
            },
          })

          if (!existingAttendance) {
            await prisma.attendance.create({
              data: {
                studentId: meta.studentId,
                scheduleId,
                status: 'PRESENT',
                notes: 'Hadir otomatis (Kelas Online)',
              },
            })
          }
        }
      }
      break
    }

    case 'room_finished': {
      const finishedAt = new Date()
      const openLogs =
        (await prisma.liveSessionLog.findMany({
          where: { scheduleId, leftAt: null },
          select: { id: true, joinedAt: true },
        })) ?? []

      for (const openLog of openLogs) {
        const durationSec = Math.max(
          0,
          Math.floor((finishedAt.getTime() - new Date(openLog.joinedAt).getTime()) / 1000),
        )
        await prisma.liveSessionLog.update({
          where: { id: openLog.id },
          data: { leftAt: finishedAt, durationSec },
        })
      }

      await prisma.schedule.update({
        where: { id: scheduleId },
        data: { liveEndedAt: finishedAt },
      })
      break
    }

    default:
      break
  }

  return NextResponse.json({ received: true })
}
