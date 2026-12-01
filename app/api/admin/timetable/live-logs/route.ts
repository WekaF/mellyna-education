import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/db'
import { formatDurationLabel, summarizeLiveSession } from '@/lib/timetable-utils'

export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions)
  const role = (session?.user as { role?: string } | undefined)?.role
  if (!session || (role !== 'SUPER_ADMIN' && role !== 'ADMIN')) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const classId = new URL(req.url).searchParams.get('classId')?.trim()
  if (!classId) {
    return NextResponse.json({ error: 'classId wajib diisi' }, { status: 400 })
  }

  const schedules = await prisma.schedule.findMany({
    where: {
      classId,
      deliveryMode: 'ONLINE',
      status: { not: 'CANCELLED' },
    },
    orderBy: [{ date: 'desc' }, { startTime: 'desc' }],
    take: 10,
    select: {
      id: true,
      date: true,
      startTime: true,
      endTime: true,
      status: true,
      deliveryMode: true,
      liveStartedAt: true,
      liveEndedAt: true,
      liveSessionLogs: {
        orderBy: { joinedAt: 'asc' },
        select: {
          id: true,
          userId: true,
          studentId: true,
          role: true,
          joinedAt: true,
          leftAt: true,
          durationSec: true,
        },
      },
    },
  })

  const userIds = Array.from(
    new Set(schedules.flatMap((s) => s.liveSessionLogs.map((l) => l.userId))),
  )
  const studentIds = Array.from(
    new Set(
      schedules.flatMap((s) =>
        s.liveSessionLogs
          .map((l) => l.studentId)
          .filter((id): id is string => typeof id === 'string' && id.length > 0),
      ),
    ),
  )

  const [users, students] = await Promise.all([
    userIds.length > 0
      ? prisma.user.findMany({
          where: { id: { in: userIds } },
          select: { id: true, name: true },
        })
      : Promise.resolve([]),
    studentIds.length > 0
      ? prisma.student.findMany({
          where: { id: { in: studentIds } },
          select: { id: true, name: true },
        })
      : Promise.resolve([]),
  ])

  const userMap = new Map(users.map((u) => [u.id, u.name]))
  const studentMap = new Map(students.map((st) => [st.id, st.name]))

  const payload = schedules.map((s) => {
    const summary = summarizeLiveSession({
      liveStartedAt: s.liveStartedAt,
      liveEndedAt: s.liveEndedAt,
      liveSessionLogs: s.liveSessionLogs,
    })

    return {
      id: s.id,
      date: s.date.toISOString(),
      startTime: s.startTime,
      endTime: s.endTime,
      status: s.status,
      livePath: `/live/${s.id}`,
      liveStartedAt: s.liveStartedAt?.toISOString() ?? null,
      liveEndedAt: s.liveEndedAt?.toISOString() ?? null,
      summaryDurationSec: summary.durationSec,
      summaryLabel: summary.label,
      logs: s.liveSessionLogs.map((log) => {
        const userName = userMap.get(log.userId) ?? log.userId
        const studentName = log.studentId ? studentMap.get(log.studentId) : null
        const participantName = studentName ? `${studentName} (Wali: ${userName})` : userName

        return {
          id: log.id,
          role: log.role,
          participantName,
          joinedAt: log.joinedAt.toISOString(),
          leftAt: log.leftAt?.toISOString() ?? null,
          durationSec: log.durationSec,
          durationLabel: log.leftAt ? formatDurationLabel(log.durationSec) : 'Sedang di ruang',
        }
      }),
    }
  })

  return NextResponse.json({ schedules: payload })
}
