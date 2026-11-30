import { POST } from '@/app/api/milestone-reports/route'
import { GET as GET_BY_ID } from '@/app/api/milestone-reports/[id]/route'
import { GET as GET_PDF } from '@/app/api/milestone-reports/[id]/pdf/route'
import { prisma } from '@/lib/db'
import { getServerSession } from 'next-auth'

jest.mock('next-auth')
jest.mock('@/lib/auth', () => ({ authOptions: {} }))
jest.mock('@/lib/milestone-report-notify', () => ({
  notifyParentMilestoneReport: jest.fn(),
}))
jest.mock('@/lib/milestone-report-pdf', () => ({
  generateRaportPdf: jest.fn(() => new ArrayBuffer(16)),
}))
jest.mock('@/lib/db', () => ({
  prisma: {
    student: { findUnique: jest.fn() },
    milestone: { findMany: jest.fn() },
    learningReport: { findMany: jest.fn() },
    milestoneReport: { create: jest.fn(), findUnique: jest.fn() },
  },
}))

import { generateRaportPdf } from '@/lib/milestone-report-pdf'

describe('Milestone reports program filtering', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  it('POST /api/milestone-reports snapshots only the student active program(s)', async () => {
    ;(getServerSession as jest.Mock).mockResolvedValue({
      user: { id: 'admin-1', role: 'SUPER_ADMIN' },
    })
    ;(prisma.student.findUnique as jest.Mock).mockResolvedValue({
      id: 'stu-1',
      name: 'Budi',
      parent: { name: 'Ibu Ani', phone: null },
      programEnrollments: [
        { program: 'SEMPOA', status: 'ACTIVE', endedAt: null },
      ],
      enrollments: [],
    })
    ;(prisma.milestone.findMany as jest.Mock).mockResolvedValue([
      {
        id: 'm1',
        name: 'Sederhana',
        description: null,
        program: 'SEMPOA',
        order: 1,
        studentMilestones: [],
      },
    ])
    ;(prisma.learningReport.findMany as jest.Mock).mockResolvedValue([])
    ;(prisma.milestoneReport.create as jest.Mock).mockImplementation(async ({ data }) => ({
      id: 'rep-1',
      createdAt: new Date('2026-11-30T00:00:00.000Z'),
      ...data,
    }))

    const req = new Request('http://localhost/api/milestone-reports', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        studentId: 'stu-1',
        periodType: 'MONTHLY',
        periodLabel: 'November 2026',
        periodStart: '2026-11-01T00:00:00.000Z',
        periodEnd: '2026-11-30T23:59:59.000Z',
        sendWhatsApp: false,
      }),
    })

    const res = await POST(req as any)
    expect(res.status).toBe(201)

    expect(prisma.milestone.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { program: { in: ['SEMPOA'] } },
      })
    )

    const createCall = (prisma.milestoneReport.create as jest.Mock).mock.calls[0][0]
    expect(createCall.data.snapshotJson.programs).toHaveLength(1)
    expect(createCall.data.snapshotJson.programs[0].program).toBe('SEMPOA')
  })

  it('GET /api/milestone-reports/[id] and /pdf filter legacy snapshot programs to followed programs', async () => {
    ;(getServerSession as jest.Mock).mockResolvedValue({
      user: { id: 'parent-1', role: 'PARENT' },
    })
    const legacySnapshot = {
      programs: [
        {
          program: 'SEMPOA',
          label: 'Sempoa',
          completedCount: 0,
          inProgressCount: 0,
          notStartedCount: 1,
          totalCount: 1,
          percent: 0,
          milestones: [],
        },
        {
          program: 'CALISTUNG',
          label: 'Calistung',
          completedCount: 0,
          inProgressCount: 0,
          notStartedCount: 1,
          totalCount: 1,
          percent: 0,
          milestones: [],
        },
      ],
    }

    ;(prisma.milestoneReport.findUnique as jest.Mock).mockResolvedValue({
      id: 'rep-legacy',
      periodLabel: 'November 2026',
      periodStart: new Date('2026-11-01T00:00:00.000Z'),
      createdAt: new Date('2026-11-25T00:00:00.000Z'),
      notes: null,
      snapshotJson: legacySnapshot,
      sessionSummary: { totalSessions: 4, avgScore: 5 },
      student: {
        id: 'stu-1',
        name: 'Budi',
        parentId: 'parent-1',
        programEnrollments: [{ program: 'SEMPOA', status: 'ACTIVE', endedAt: null }],
        enrollments: [],
      },
      generatedBy: { name: 'Admin' },
    })

    const resJson = await GET_BY_ID(new Request('http://localhost/api/milestone-reports/rep-legacy') as any, {
      params: Promise.resolve({ id: 'rep-legacy' }),
    })
    expect(resJson.status).toBe(200)
    const body = await resJson.json()
    expect(body.snapshotJson.programs.map((p: any) => p.program)).toEqual(['SEMPOA'])

    const resPdf = await GET_PDF(new Request('http://localhost/api/milestone-reports/rep-legacy/pdf') as any, {
      params: Promise.resolve({ id: 'rep-legacy' }),
    })
    expect(resPdf.status).toBe(200)
    expect(generateRaportPdf).toHaveBeenCalledWith(
      expect.objectContaining({
        snapshot: {
          programs: [expect.objectContaining({ program: 'SEMPOA' })],
        },
      })
    )
  })
})
