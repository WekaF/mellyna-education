import { POST } from '@/app/api/admin/timetable/generate/route'
import { GET as CRON_GET } from '@/app/api/cron/timetable-generate/route'
import { prisma } from '@/lib/db'
import { getServerSession } from 'next-auth'
import { sendWhatsApp } from '@/lib/waha'
import { filterClassesByDeliveryMode } from '@/lib/timetable-utils'

jest.mock('next-auth')
jest.mock('@/lib/auth', () => ({ authOptions: {} }))
jest.mock('@/lib/waha', () => ({
  getSessionStatus: jest.fn().mockResolvedValue('WORKING'),
  sendWhatsApp: jest.fn(),
  sleep: jest.fn(),
  randomDelay: jest.fn().mockReturnValue(0),
}))
jest.mock('@/lib/db', () => ({
  prisma: {
    class: { findMany: jest.fn() },
    schedule: { findFirst: jest.fn(), create: jest.fn() },
    systemSetting: { findFirst: jest.fn() },
  },
}))

const mockSession = { user: { role: 'SUPER_ADMIN' } }
const CRON_SECRET = 'test-cron-secret'
process.env.N8N_WEBHOOK_SECRET = CRON_SECRET
process.env.NEXT_PUBLIC_APP_URL = 'https://mellyna.example.com'

describe('Timetable deliveryMode separation', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    ;(getServerSession as jest.Mock).mockResolvedValue(mockSession)
  })

  describe('filterClassesByDeliveryMode', () => {
    const sample = [
      { id: 'c1', defaultDeliveryMode: 'OFFLINE' as const },
      { id: 'c2', defaultDeliveryMode: 'ONLINE' as const },
      { id: 'c3' }, // defaults to OFFLINE
    ]

    it('filters ONLY ONLINE classes for ONLINE mode', () => {
      expect(filterClassesByDeliveryMode(sample, 'ONLINE').map((c) => c.id)).toEqual(['c2'])
    })

    it('filters ONLY OFFLINE classes (including legacy undefined) for OFFLINE mode', () => {
      expect(filterClassesByDeliveryMode(sample, 'OFFLINE').map((c) => c.id)).toEqual(['c1', 'c3'])
    })
  })

  describe('POST /api/admin/timetable/generate deliveryMode filter', () => {
    it('adds defaultDeliveryMode=ONLINE to Prisma filter when deliveryMode=ONLINE', async () => {
      ;(prisma.class.findMany as jest.Mock).mockResolvedValue([])

      const req = new Request('http://localhost/api/admin/timetable/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ startDate: '2026-12-07', deliveryMode: 'ONLINE' }),
      })
      const res = await POST(req as any)
      expect(res.status).toBe(200)

      const where = (prisma.class.findMany as jest.Mock).mock.calls[0][0].where
      expect(where.defaultDeliveryMode).toBe('ONLINE')
    })

    it('adds defaultDeliveryMode=OFFLINE to Prisma filter when deliveryMode=OFFLINE', async () => {
      ;(prisma.class.findMany as jest.Mock).mockResolvedValue([])

      const req = new Request('http://localhost/api/admin/timetable/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ startDate: '2026-12-07', deliveryMode: 'OFFLINE' }),
      })
      const res = await POST(req as any)
      expect(res.status).toBe(200)

      const where = (prisma.class.findMany as jest.Mock).mock.calls[0][0].where
      expect(where.defaultDeliveryMode).toBe('OFFLINE')
    })

    it('omits defaultDeliveryMode filter when deliveryMode is not provided', async () => {
      ;(prisma.class.findMany as jest.Mock).mockResolvedValue([])

      const req = new Request('http://localhost/api/admin/timetable/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ startDate: '2026-12-07' }),
      })
      const res = await POST(req as any)
      expect(res.status).toBe(200)

      const where = (prisma.class.findMany as jest.Mock).mock.calls[0][0].where
      expect(where.defaultDeliveryMode).toBeUndefined()
    })
  })

  describe('GET /api/cron/timetable-generate deliveryMode handling', () => {
    it('supports ?deliveryMode=ONLINE and sets online deliveryMode + live URL in WA', async () => {
      ;(prisma.systemSetting.findFirst as jest.Mock).mockResolvedValue({
        key: 'AUTO_TIMETABLE_BROADCAST',
        value: 'true',
      })
      ;(prisma.class.findMany as jest.Mock).mockResolvedValue([
        {
          id: 'c-online',
          name: 'Sempoa Online A',
          dayOfWeek: 'MONDAY',
          timeSlot: '19:00',
          defaultDeliveryMode: 'ONLINE',
          tutor: { name: 'Kak Sari', phone: '628111111111' },
          additionalTutors: [],
          programs: [{ program: 'SEMPOA' }],
          enrollments: [
            {
              studentId: 'stu-1',
              student: {
                name: 'Budi',
                parent: { name: 'Ibu Budi', phone: '628222222222' },
              },
            },
          ],
        },
      ])
      ;(prisma.schedule.findFirst as jest.Mock).mockResolvedValue(null)
      ;(prisma.schedule.create as jest.Mock).mockResolvedValue({
        id: 'sched-online-1',
        date: new Date('2026-12-07'),
        participants: [
          { student: { name: 'Budi', parent: { name: 'Ibu Budi', phone: '628222222222' } } },
        ],
      })

      const req = new Request(
        `http://localhost/api/cron/timetable-generate?secret=${CRON_SECRET}&deliveryMode=ONLINE`,
      )
      const res = await CRON_GET(req as any)
      expect(res.status).toBe(200)

      const findWhere = (prisma.class.findMany as jest.Mock).mock.calls[0][0].where
      expect(findWhere.defaultDeliveryMode).toBe('ONLINE')

      const createData = (prisma.schedule.create as jest.Mock).mock.calls[0][0].data
      expect(createData.deliveryMode).toBe('ONLINE')
      expect(createData.location).toBe('Kelas Online (LiveKit)')

      for (let i = 0; i < 20; i++) await Promise.resolve()
      expect(sendWhatsApp).toHaveBeenCalledWith(
        '628222222222',
        expect.stringContaining('https://mellyna.example.com/live/sched-online-1'),
      )
    })
  })
})
