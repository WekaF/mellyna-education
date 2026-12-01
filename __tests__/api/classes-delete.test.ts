import { DELETE } from '@/app/api/classes/[id]/route'
import { prisma } from '@/lib/db'
import { deleteFile } from '@/lib/storage'
import { getServerSession } from 'next-auth'

jest.mock('next-auth')
jest.mock('@/lib/auth', () => ({ authOptions: {} }))
jest.mock('@/lib/storage', () => ({
  deleteFile: jest.fn(),
}))
jest.mock('@/lib/db', () => ({
  prisma: {
    class: {
      findUnique: jest.fn(),
      delete: jest.fn(),
    },
    media: {
      findMany: jest.fn(),
    },
    attendance: {
      deleteMany: jest.fn(),
    },
    learningReport: {
      deleteMany: jest.fn(),
    },
    schedule: {
      deleteMany: jest.fn(),
    },
    enrollment: {
      deleteMany: jest.fn(),
    },
    $transaction: jest.fn(),
  },
}))

const callDelete = (id = 'c1') =>
  DELETE(new Request(`http://localhost/api/classes/${id}`, { method: 'DELETE' }) as any, {
    params: Promise.resolve({ id }),
  })

describe('DELETE /api/classes/[id]', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    ;(getServerSession as jest.Mock).mockResolvedValue({ user: { role: 'ADMIN' } })
    ;(prisma.class.findUnique as jest.Mock).mockResolvedValue({ id: 'c1' })
    ;(prisma.media.findMany as jest.Mock).mockResolvedValue([])
    ;(prisma.$transaction as jest.Mock).mockResolvedValue([])
    ;(deleteFile as jest.Mock).mockResolvedValue(undefined)
  })

  it('returns 401 when unauthenticated', async () => {
    ;(getServerSession as jest.Mock).mockResolvedValue(null)
    const res = await callDelete()
    expect(res.status).toBe(401)
  })

  it('returns 403 for non-admin users', async () => {
    ;(getServerSession as jest.Mock).mockResolvedValue({ user: { role: 'TUTOR' } })
    const res = await callDelete()
    expect(res.status).toBe(403)
  })

  it('returns 404 when class does not exist', async () => {
    ;(prisma.class.findUnique as jest.Mock).mockResolvedValue(null)
    const res = await callDelete()
    expect(res.status).toBe(404)
    expect(prisma.$transaction).not.toHaveBeenCalled()
  })

  it('cleans up MinIO media and deletes dependent attendance, reports, schedules, enrollments, and class in a transaction', async () => {
    ;(prisma.media.findMany as jest.Mock).mockResolvedValue([
      { url: 'https://media.mellyna-education.my.id/mellyna-media/file-1.jpg' },
      { url: 'https://external.example.com/other.jpg' },
    ])
    ;(deleteFile as jest.Mock).mockRejectedValueOnce(new Error('minio down'))

    const res = await callDelete('c1')
    const json = await res.json()

    expect(res.status).toBe(200)
    expect(json).toEqual({ success: true })
    expect(prisma.media.findMany).toHaveBeenCalledWith({
      where: { report: { schedule: { classId: 'c1' } } },
      select: { url: true },
    })
    expect(deleteFile).toHaveBeenCalledTimes(1)
    expect(deleteFile).toHaveBeenCalledWith('file-1.jpg')

    expect(prisma.attendance.deleteMany).toHaveBeenCalledWith({
      where: { schedule: { classId: 'c1' } },
    })
    expect(prisma.learningReport.deleteMany).toHaveBeenCalledWith({
      where: { schedule: { classId: 'c1' } },
    })
    expect(prisma.schedule.deleteMany).toHaveBeenCalledWith({
      where: { classId: 'c1' },
    })
    expect(prisma.enrollment.deleteMany).toHaveBeenCalledWith({
      where: { classId: 'c1' },
    })
    expect(prisma.class.delete).toHaveBeenCalledWith({
      where: { id: 'c1' },
    })
    expect(prisma.$transaction).toHaveBeenCalledTimes(1)
  })
})
