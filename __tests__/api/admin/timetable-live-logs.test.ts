import { GET } from '@/app/api/admin/timetable/live-logs/route'
import { prisma } from '@/lib/db'
import { getServerSession } from 'next-auth'
import { NextRequest } from 'next/server'

jest.mock('next-auth', () => ({ getServerSession: jest.fn() }))
jest.mock('@/lib/auth', () => ({ authOptions: {} }))
jest.mock('@/lib/db', () => ({
  prisma: {
    schedule: { findMany: jest.fn() },
    user: { findMany: jest.fn() },
    student: { findMany: jest.fn() },
  },
}))

describe('GET /api/admin/timetable/live-logs', () => {
  beforeEach(() => jest.clearAllMocks())

  it('rejects non-admin users', async () => {
    ;(getServerSession as jest.Mock).mockResolvedValue({ user: { role: 'TUTOR' } })
    const res = await GET(new NextRequest('http://localhost/api/admin/timetable/live-logs?classId=c1'))
    expect(res.status).toBe(401)
  })

  it('requires classId query param', async () => {
    ;(getServerSession as jest.Mock).mockResolvedValue({ user: { role: 'ADMIN' } })
    const res = await GET(new NextRequest('http://localhost/api/admin/timetable/live-logs'))
    expect(res.status).toBe(400)
  })

  it('returns schedules with resolved participant names and durations', async () => {
    ;(getServerSession as jest.Mock).mockResolvedValue({ user: { role: 'SUPER_ADMIN' } })
    ;(prisma.schedule.findMany as jest.Mock).mockResolvedValue([
      {
        id: 'sch-1',
        date: new Date('2026-12-01T00:00:00Z'),
        startTime: '10:00',
        endTime: '10:45',
        status: 'PUBLISHED',
        deliveryMode: 'ONLINE',
        liveStartedAt: new Date('2026-12-01T03:00:00Z'),
        liveEndedAt: new Date('2026-12-01T03:45:00Z'),
        liveSessionLogs: [
          {
            id: 'log-1',
            userId: 'u-tutor',
            studentId: null,
            role: 'TUTOR',
            joinedAt: new Date('2026-12-01T03:00:00Z'),
            leftAt: new Date('2026-12-01T03:45:00Z'),
            durationSec: 2700,
          },
          {
            id: 'log-2',
            userId: 'u-parent',
            studentId: 'stu-1',
            role: 'PARENT',
            joinedAt: new Date('2026-12-01T03:01:00Z'),
            leftAt: new Date('2026-12-01T03:44:00Z'),
            durationSec: 2580,
          },
        ],
      },
    ])
    ;(prisma.user.findMany as jest.Mock).mockResolvedValue([
      { id: 'u-tutor', name: 'Kak Sari' },
      { id: 'u-parent', name: 'Ibu Budi' },
    ])
    ;(prisma.student.findMany as jest.Mock).mockResolvedValue([{ id: 'stu-1', name: 'Budi' }])

    const res = await GET(
      new NextRequest('http://localhost/api/admin/timetable/live-logs?classId=c1'),
    )
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.schedules).toHaveLength(1)
    expect(body.schedules[0].livePath).toBe('/live/sch-1')
    expect(body.schedules[0].summaryLabel).toBe('45 mnt')
    expect(body.schedules[0].logs[0].participantName).toBe('Kak Sari')
    expect(body.schedules[0].logs[1].participantName).toBe('Budi (Wali: Ibu Budi)')
  })
})
