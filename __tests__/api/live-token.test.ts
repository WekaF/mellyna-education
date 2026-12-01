import { POST } from '@/app/api/live/token/route'
import { prisma } from '@/lib/db'
import { getServerSession } from 'next-auth'
import { NextRequest } from 'next/server'
import { TokenVerifier } from 'livekit-server-sdk'
import { isLiveWindowOpen, getLiveWindowStatus } from '@/lib/livekit'

jest.mock('next-auth', () => ({ getServerSession: jest.fn() }))
jest.mock('@/lib/auth', () => ({ authOptions: {} }))
jest.mock('@/lib/db', () => ({
  prisma: {
    schedule: { findUnique: jest.fn() },
  },
}))
jest.mock('@/lib/livekit', () => ({
  ...jest.requireActual('@/lib/livekit'),
  isLiveWindowOpen: jest.fn(),
  getLiveWindowStatus: jest.fn(),
}))

const actualLivekit = jest.requireActual<typeof import('@/lib/livekit')>('@/lib/livekit')

const API_KEY = 'test-livekit-key'
const API_SECRET = 'test-livekit-secret-with-sufficient-length-32chars'
const WS_URL = 'wss://live.example.com'

const makeReq = (body: unknown) =>
  new NextRequest('http://localhost/api/live/token', {
    method: 'POST',
    body: typeof body === 'string' ? body : JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' },
  })

const baseSchedule = {
  id: 's1',
  deliveryMode: 'ONLINE',
  status: 'PUBLISHED',
  date: new Date('2026-11-30T00:00:00.000Z'),
  startTime: '15:00',
  endTime: '16:00',
  class: {
    id: 'c1',
    name: 'Sempoa Level 1',
    tutorId: 'tutor-1',
    additionalTutors: [{ tutorId: 'tutor-2' }],
  },
  participants: [
    { student: { id: 'stu-1', name: 'Budi', parentId: 'parent-1' } },
    { student: { id: 'stu-2', name: 'Sari', parentId: 'parent-2' } },
  ],
}

describe('lib/livekit isLiveWindowOpen', () => {
  const date = new Date('2026-11-30T00:00:00.000Z') // 2026-11-30 WIB

  it('returns false 16 minutes before startTime WIB', () => {
    const now = new Date('2026-11-30T14:44:00+07:00')
    expect(actualLivekit.isLiveWindowOpen(date, '15:00', '16:00', now)).toBe(false)
  })

  it('returns true 15 minutes before startTime WIB', () => {
    const now = new Date('2026-11-30T14:45:00+07:00')
    expect(actualLivekit.isLiveWindowOpen(date, '15:00', '16:00', now)).toBe(true)
  })

  it('returns true during the class and up to 60 minutes after endTime WIB', () => {
    expect(
      actualLivekit.isLiveWindowOpen(date, '15:00', '16:00', new Date('2026-11-30T15:30:00+07:00')),
    ).toBe(true)
    expect(
      actualLivekit.isLiveWindowOpen(date, '15:00', '16:00', new Date('2026-11-30T17:00:00+07:00')),
    ).toBe(true)
  })

  it('returns false 61 minutes after endTime WIB', () => {
    const now = new Date('2026-11-30T17:01:00+07:00')
    expect(actualLivekit.isLiveWindowOpen(date, '15:00', '16:00', now)).toBe(false)
  })
})

describe('POST /api/live/token', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    process.env.LIVEKIT_API_KEY = API_KEY
    process.env.LIVEKIT_API_SECRET = API_SECRET
    process.env.NEXT_PUBLIC_LIVEKIT_URL = WS_URL

    ;(getServerSession as jest.Mock).mockResolvedValue({
      user: { id: 'tutor-1', role: 'TUTOR', name: 'Bu Melly' },
    })
    ;(prisma.schedule.findUnique as jest.Mock).mockResolvedValue(baseSchedule)
    ;(isLiveWindowOpen as jest.Mock).mockReturnValue(true)
    ;(getLiveWindowStatus as jest.Mock).mockReturnValue('open')
  })

  it('returns 401 when unauthenticated', async () => {
    ;(getServerSession as jest.Mock).mockResolvedValue(null)
    const res = await POST(makeReq({ scheduleId: 's1' }))
    expect(res.status).toBe(401)
  })

  it('returns 400 when scheduleId is missing or empty', async () => {
    expect((await POST(makeReq({ scheduleId: '' }))).status).toBe(400)
    expect((await POST(makeReq('not-json'))).status).toBe(400)
  })

  it('returns 404 when schedule does not exist', async () => {
    ;(prisma.schedule.findUnique as jest.Mock).mockResolvedValue(null)
    const res = await POST(makeReq({ scheduleId: 'missing' }))
    expect(res.status).toBe(404)
  })

  it('returns 400 when schedule is OFFLINE', async () => {
    ;(prisma.schedule.findUnique as jest.Mock).mockResolvedValue({
      ...baseSchedule,
      deliveryMode: 'OFFLINE',
    })
    const res = await POST(makeReq({ scheduleId: 's1' }))
    expect(res.status).toBe(400)
  })

  it('returns 400 when schedule is DRAFT or COMPLETED for non-admin', async () => {
    ;(prisma.schedule.findUnique as jest.Mock).mockResolvedValue({
      ...baseSchedule,
      status: 'DRAFT',
    })
    expect((await POST(makeReq({ scheduleId: 's1' }))).status).toBe(400)

    ;(prisma.schedule.findUnique as jest.Mock).mockResolvedValue({
      ...baseSchedule,
      status: 'COMPLETED',
    })
    expect((await POST(makeReq({ scheduleId: 's1' }))).status).toBe(400)
  })

  it('returns 403 when TUTOR is not assigned to the class', async () => {
    ;(getServerSession as jest.Mock).mockResolvedValue({
      user: { id: 'tutor-other', role: 'TUTOR', name: 'Other' },
    })
    const res = await POST(makeReq({ scheduleId: 's1' }))
    expect(res.status).toBe(403)
  })

  it('issues host JWT for primary and additional TUTOR within window', async () => {
    for (const tutorId of ['tutor-1', 'tutor-2']) {
      ;(getServerSession as jest.Mock).mockResolvedValue({
        user: { id: tutorId, role: 'TUTOR', name: 'Tutor Hebat' },
      })
      const res = await POST(makeReq({ scheduleId: 's1' }))
      const data = await res.json()

      expect(res.status).toBe(200)
      expect(data).toMatchObject({
        wsUrl: WS_URL,
        roomName: 'schedule-s1',
        participantName: 'Tutor Hebat',
        isHost: true,
      })

      const claims = await new TokenVerifier(API_KEY, API_SECRET).verify(data.token)
      expect(claims.video).toMatchObject({
        roomJoin: true,
        room: 'schedule-s1',
        canPublish: true,
        canSubscribe: true,
        canPublishData: true,
        roomAdmin: true,
      })
      expect(JSON.parse(claims.metadata!)).toEqual({
        userId: tutorId,
        studentId: null,
        role: 'TUTOR',
        displayName: 'Tutor Hebat',
      })
    }
  })

  it('returns 422 when TUTOR or PARENT joins outside live window', async () => {
    ;(isLiveWindowOpen as jest.Mock).mockReturnValue(false)
    ;(getLiveWindowStatus as jest.Mock).mockReturnValue('not-open')

    const res = await POST(makeReq({ scheduleId: 's1' }))
    const data = await res.json()
    expect(res.status).toBe(422)
    expect(data.error).toContain('15 menit')

    ;(getLiveWindowStatus as jest.Mock).mockReturnValue('closed')
    const closedRes = await POST(makeReq({ scheduleId: 's1' }))
    expect(closedRes.status).toBe(422)
    expect((await closedRes.json()).error).toContain('berakhir')
  })

  it('allows ADMIN and SUPER_ADMIN even on COMPLETED schedule and outside live window', async () => {
    ;(isLiveWindowOpen as jest.Mock).mockReturnValue(false)
    ;(prisma.schedule.findUnique as jest.Mock).mockResolvedValue({
      ...baseSchedule,
      status: 'COMPLETED',
    })
    ;(getServerSession as jest.Mock).mockResolvedValue({
      user: { id: 'admin-1', role: 'SUPER_ADMIN', name: 'Super Admin' },
    })

    const res = await POST(makeReq({ scheduleId: 's1' }))
    const data = await res.json()
    expect(res.status).toBe(200)
    expect(data.isHost).toBe(true)
    const claims = await new TokenVerifier(API_KEY, API_SECRET).verify(data.token)
    expect(claims.video?.roomAdmin).toBe(true)
  })

  it('returns 403 when PARENT has no child in the schedule', async () => {
    ;(getServerSession as jest.Mock).mockResolvedValue({
      user: { id: 'parent-99', role: 'PARENT', name: 'Ortu Lain' },
    })
    const res = await POST(makeReq({ scheduleId: 's1' }))
    expect(res.status).toBe(403)
  })

  it('auto-selects child for PARENT with 1 child and issues non-admin JWT', async () => {
    ;(getServerSession as jest.Mock).mockResolvedValue({
      user: { id: 'parent-1', role: 'PARENT', name: 'Bunda Budi' },
    })
    const res = await POST(makeReq({ scheduleId: 's1' }))
    const data = await res.json()

    expect(res.status).toBe(200)
    expect(data).toMatchObject({
      wsUrl: WS_URL,
      roomName: 'schedule-s1',
      participantName: 'Budi',
      isHost: false,
    })

    const claims = await new TokenVerifier(API_KEY, API_SECRET).verify(data.token)
    expect(claims.video?.roomAdmin).toBeUndefined()
    expect(JSON.parse(claims.metadata!)).toEqual({
      userId: 'parent-1',
      studentId: 'stu-1',
      role: 'PARENT',
      displayName: 'Budi',
    })
  })

  it('returns 400 with student list when PARENT has multiple children and omits studentId', async () => {
    ;(prisma.schedule.findUnique as jest.Mock).mockResolvedValue({
      ...baseSchedule,
      participants: [
        { student: { id: 'stu-1', name: 'Budi', parentId: 'parent-1' } },
        { student: { id: 'stu-3', name: 'Ani', parentId: 'parent-1' } },
      ],
    })
    ;(getServerSession as jest.Mock).mockResolvedValue({
      user: { id: 'parent-1', role: 'PARENT', name: 'Bunda' },
    })

    const res = await POST(makeReq({ scheduleId: 's1' }))
    const data = await res.json()
    expect(res.status).toBe(400)
    expect(data.students).toEqual([
      { id: 'stu-1', name: 'Budi' },
      { id: 'stu-3', name: 'Ani' },
    ])
  })

  it('returns 400 when PARENT passes an invalid studentId and 200 when valid', async () => {
    ;(prisma.schedule.findUnique as jest.Mock).mockResolvedValue({
      ...baseSchedule,
      participants: [
        { student: { id: 'stu-1', name: 'Budi', parentId: 'parent-1' } },
        { student: { id: 'stu-3', name: 'Ani', parentId: 'parent-1' } },
      ],
    })
    ;(getServerSession as jest.Mock).mockResolvedValue({
      user: { id: 'parent-1', role: 'PARENT', name: 'Bunda' },
    })

    const invalidRes = await POST(makeReq({ scheduleId: 's1', studentId: 'stu-999' }))
    expect(invalidRes.status).toBe(400)

    const validRes = await POST(makeReq({ scheduleId: 's1', studentId: 'stu-3' }))
    const validData = await validRes.json()
    expect(validRes.status).toBe(200)
    expect(validData.participantName).toBe('Ani')
    const claims = await new TokenVerifier(API_KEY, API_SECRET).verify(validData.token)
    expect(JSON.parse(claims.metadata!).studentId).toBe('stu-3')
  })
})
