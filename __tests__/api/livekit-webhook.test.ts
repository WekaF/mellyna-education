import { POST } from '@/app/api/webhooks/livekit/route'
import { prisma } from '@/lib/db'
import { NextRequest } from 'next/server'
import { verifyLiveKitWebhook } from '@/lib/livekit'

jest.mock('@/lib/db', () => ({
  prisma: {
    schedule: { findUnique: jest.fn(), update: jest.fn() },
    liveSessionLog: {
      create: jest.fn(),
      findFirst: jest.fn(),
      update: jest.fn(),
      findMany: jest.fn(),
    },
    attendance: { findUnique: jest.fn(), create: jest.fn() },
  },
}))

jest.mock('@/lib/livekit', () => ({
  ...jest.requireActual('@/lib/livekit'),
  verifyLiveKitWebhook: jest.fn(),
}))

const makeReq = (body = '{}', authHeader = 'Bearer valid') =>
  new NextRequest('http://localhost/api/webhooks/livekit', {
    method: 'POST',
    body,
    headers: {
      'Content-Type': 'application/json',
      ...(authHeader ? { authorization: authHeader } : {}),
    },
  })

describe('POST /api/webhooks/livekit', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    ;(prisma.schedule.findUnique as jest.Mock).mockResolvedValue({
      id: 's1',
      liveStartedAt: null,
    })
  })

  it('returns 401 when webhook verification fails', async () => {
    ;(verifyLiveKitWebhook as jest.Mock).mockRejectedValue(new Error('invalid signature'))
    const res = await POST(makeReq('{}', 'Bearer bad'))
    expect(res.status).toBe(401)
  })

  it('ignores events for rooms without schedule- prefix or missing schedule', async () => {
    ;(verifyLiveKitWebhook as jest.Mock).mockResolvedValue({
      event: 'room_finished',
      room: { name: 'other-room' },
    })
    const res1 = await POST(makeReq())
    expect(res1.status).toBe(200)
    expect(await res1.json()).toEqual({ received: true, ignored: true })
    expect(prisma.schedule.update).not.toHaveBeenCalled()

    ;(verifyLiveKitWebhook as jest.Mock).mockResolvedValue({
      event: 'room_finished',
      room: { name: 'schedule-missing' },
    })
    ;(prisma.schedule.findUnique as jest.Mock).mockResolvedValue(null)
    const res2 = await POST(makeReq())
    expect(res2.status).toBe(200)
    expect(await res2.json()).toEqual({ received: true, ignored: true })
  })

  it('records LiveSessionLog and sets liveStartedAt when TUTOR joins for the first time', async () => {
    ;(verifyLiveKitWebhook as jest.Mock).mockResolvedValue({
      event: 'participant_joined',
      room: { name: 'schedule-s1' },
      participant: {
        metadata: JSON.stringify({
          userId: 't1',
          studentId: null,
          role: 'TUTOR',
          displayName: 'Bu Melly',
        }),
      },
    })

    const res = await POST(makeReq())
    expect(res.status).toBe(200)
    expect(prisma.liveSessionLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          scheduleId: 's1',
          userId: 't1',
          studentId: null,
          role: 'TUTOR',
          joinedAt: expect.any(Date),
        }),
      }),
    )
    expect(prisma.schedule.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 's1' },
        data: { liveStartedAt: expect.any(Date) },
      }),
    )
  })

  it('does not overwrite liveStartedAt when already set or when PARENT joins', async () => {
    ;(prisma.schedule.findUnique as jest.Mock).mockResolvedValue({
      id: 's1',
      liveStartedAt: new Date('2026-11-30T08:00:00Z'),
    })
    ;(verifyLiveKitWebhook as jest.Mock).mockResolvedValue({
      event: 'participant_joined',
      room: { name: 'schedule-s1' },
      participant: {
        metadata: JSON.stringify({
          userId: 't1',
          studentId: null,
          role: 'TUTOR',
          displayName: 'Bu Melly',
        }),
      },
    })

    await POST(makeReq())
    expect(prisma.schedule.update).not.toHaveBeenCalled()

    ;(prisma.schedule.findUnique as jest.Mock).mockResolvedValue({
      id: 's1',
      liveStartedAt: null,
    })
    ;(verifyLiveKitWebhook as jest.Mock).mockResolvedValue({
      event: 'participant_joined',
      room: { name: 'schedule-s1' },
      participant: {
        metadata: JSON.stringify({
          userId: 'p1',
          studentId: 'stu-1',
          role: 'PARENT',
          displayName: 'Budi',
        }),
      },
    })

    await POST(makeReq())
    expect(prisma.liveSessionLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: 'p1',
          studentId: 'stu-1',
          role: 'PARENT',
        }),
      }),
    )
    expect(prisma.schedule.update).not.toHaveBeenCalled()
  })

  it('updates leftAt & durationSec on participant_left and does NOT mark attendance if total < 300s', async () => {
    const joinedAt = new Date(Date.now() - 120 * 1000)
    ;(verifyLiveKitWebhook as jest.Mock).mockResolvedValue({
      event: 'participant_left',
      room: { name: 'schedule-s1' },
      participant: {
        metadata: JSON.stringify({
          userId: 'p1',
          studentId: 'stu-1',
          role: 'PARENT',
          displayName: 'Budi',
        }),
      },
    })
    ;(prisma.liveSessionLog.findFirst as jest.Mock).mockResolvedValue({
      id: 'log-1',
      joinedAt,
    })
    ;(prisma.liveSessionLog.findMany as jest.Mock).mockResolvedValue([{ durationSec: 120 }])

    const res = await POST(makeReq())
    expect(res.status).toBe(200)
    expect(prisma.liveSessionLog.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'log-1' },
        data: expect.objectContaining({
          leftAt: expect.any(Date),
          durationSec: expect.any(Number),
        }),
      }),
    )
    const updatedDuration = (prisma.liveSessionLog.update as jest.Mock).mock.calls[0][0].data
      .durationSec
    expect(updatedDuration).toBeGreaterThanOrEqual(119)
    expect(updatedDuration).toBeLessThan(300)
    expect(prisma.attendance.create).not.toHaveBeenCalled()
  })

  it('creates PRESENT auto-attendance when total duration >= 300s and no attendance exists', async () => {
    const joinedAt = new Date(Date.now() - 180 * 1000)
    ;(verifyLiveKitWebhook as jest.Mock).mockResolvedValue({
      event: 'participant_left',
      room: { name: 'schedule-s1' },
      participant: {
        metadata: JSON.stringify({
          userId: 'p1',
          studentId: 'stu-1',
          role: 'PARENT',
          displayName: 'Budi',
        }),
      },
    })
    ;(prisma.liveSessionLog.findFirst as jest.Mock).mockResolvedValue({
      id: 'log-2',
      joinedAt,
    })
    // Simulate previous reconnect (150s) + current session (180s) = 330s >= 300s
    ;(prisma.liveSessionLog.findMany as jest.Mock).mockResolvedValue([
      { durationSec: 150 },
      { durationSec: 180 },
    ])
    ;(prisma.attendance.findUnique as jest.Mock).mockResolvedValue(null)

    const res = await POST(makeReq())
    expect(res.status).toBe(200)
    expect(prisma.attendance.findUnique).toHaveBeenCalledWith({
      where: { studentId_scheduleId: { studentId: 'stu-1', scheduleId: 's1' } },
    })
    expect(prisma.attendance.create).toHaveBeenCalledWith({
      data: {
        studentId: 'stu-1',
        scheduleId: 's1',
        status: 'PRESENT',
        notes: 'Hadir otomatis (Kelas Online)',
      },
    })
  })

  it('does NOT overwrite existing manual attendance (SICK / PERMISSION / ABSENT)', async () => {
    const joinedAt = new Date(Date.now() - 600 * 1000)
    ;(verifyLiveKitWebhook as jest.Mock).mockResolvedValue({
      event: 'participant_left',
      room: { name: 'schedule-s1' },
      participant: {
        metadata: JSON.stringify({
          userId: 'p1',
          studentId: 'stu-1',
          role: 'PARENT',
          displayName: 'Budi',
        }),
      },
    })
    ;(prisma.liveSessionLog.findFirst as jest.Mock).mockResolvedValue({
      id: 'log-3',
      joinedAt,
    })
    ;(prisma.liveSessionLog.findMany as jest.Mock).mockResolvedValue([{ durationSec: 600 }])
    ;(prisma.attendance.findUnique as jest.Mock).mockResolvedValue({
      id: 'att-1',
      status: 'SICK',
    })

    const res = await POST(makeReq())
    expect(res.status).toBe(200)
    expect(prisma.attendance.create).not.toHaveBeenCalled()
  })

  it('sets Schedule.liveEndedAt and closes dangling open logs on room_finished', async () => {
    ;(prisma.liveSessionLog.findMany as jest.Mock).mockResolvedValue([
      { id: 'open-log-1', joinedAt: new Date(Date.now() - 90 * 1000) },
    ])
    ;(verifyLiveKitWebhook as jest.Mock).mockResolvedValue({
      event: 'room_finished',
      room: { name: 'schedule-s1' },
    })

    const res = await POST(makeReq())
    expect(res.status).toBe(200)
    expect(prisma.liveSessionLog.update).toHaveBeenCalledWith({
      where: { id: 'open-log-1' },
      data: { leftAt: expect.any(Date), durationSec: expect.any(Number) },
    })
    expect(prisma.schedule.update).toHaveBeenCalledWith({
      where: { id: 's1' },
      data: { liveEndedAt: expect.any(Date) },
    })
  })

  it('sets liveStartedAt when ADMIN or SUPER_ADMIN host joins first', async () => {
    ;(verifyLiveKitWebhook as jest.Mock).mockResolvedValue({
      event: 'participant_joined',
      room: { name: 'schedule-s1' },
      participant: {
        metadata: JSON.stringify({
          userId: 'a1',
          studentId: null,
          role: 'SUPER_ADMIN',
          displayName: 'Admin Utama',
        }),
      },
    })

    const res = await POST(makeReq())
    expect(res.status).toBe(200)
    expect(prisma.schedule.update).toHaveBeenCalledWith({
      where: { id: 's1' },
      data: { liveStartedAt: expect.any(Date) },
    })
  })
})
