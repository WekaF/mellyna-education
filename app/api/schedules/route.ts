import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/db'

const createScheduleSchema = z.object({
  classId: z.string().min(1),
  date: z.string().min(1),
  startTime: z.string().min(1),
  endTime: z.string().min(1),
  topic: z.string().optional(),
  location: z.string().optional(),
  deliveryMode: z.enum(['OFFLINE', 'ONLINE']).optional(),
  studentIds: z.array(z.string().min(1)).min(1, 'Pilih minimal 1 siswa').optional(),
  isRecurring: z.boolean().default(false),
  recurrenceWeeks: z.number().int().min(1).max(52).default(1),
})

export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const role = (session.user as any).role
  const userId = (session.user as any).id
  const { searchParams } = new URL(req.url)
  const classId = searchParams.get('classId')

  let schedules
  if (role === 'TUTOR') {
    schedules = await prisma.schedule.findMany({
      where: {
        OR: [
          { class: { tutorId: userId } },
          { class: { additionalTutors: { some: { tutorId: userId } } } },
        ],
        ...(classId ? { classId } : {}),
      },
      include: {
        class: { include: { tutor: { select: { name: true } } } },
        _count: { select: { participants: true } },
      },
      orderBy: { date: 'desc' },
    })
  } else if (role === 'PARENT') {
    schedules = await prisma.schedule.findMany({
      where: {
        status: 'PUBLISHED',
        participants: { some: { student: { parentId: userId } } },
        ...(classId ? { classId } : {}),
      },
      include: {
        class: { include: { tutor: { select: { name: true } } } },
        _count: { select: { participants: true } },
      },
      orderBy: { date: 'desc' },
    })
  } else {
    schedules = await prisma.schedule.findMany({
      where: classId ? { classId } : {},
      include: {
        class: { include: { tutor: { select: { name: true } } } },
        _count: { select: { participants: true } },
      },
      orderBy: { date: 'desc' },
    })
  }

  return NextResponse.json(schedules)
}

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const role = (session.user as any).role
  if (role !== 'SUPER_ADMIN' && role !== 'ADMIN') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const body = await req.json()
  const parsed = createScheduleSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })
  }

  const { studentIds: requestedStudentIds, isRecurring, recurrenceWeeks, ...scheduleData } = parsed.data

  const kelas = await prisma.class.findUnique({
    where: { id: scheduleData.classId },
    select: { defaultDeliveryMode: true },
  })
  if (!kelas) {
    return NextResponse.json({ error: 'Kelas tidak ditemukan.' }, { status: 404 })
  }
  const deliveryMode = scheduleData.deliveryMode ?? kelas.defaultDeliveryMode ?? 'OFFLINE'

  // Resolve enrolled students: use explicit list if provided, otherwise include all students enrolled in the class
  let studentIds: string[]
  if (requestedStudentIds) {
    const enrollments = await prisma.enrollment.findMany({
      where: { classId: scheduleData.classId, studentId: { in: requestedStudentIds } },
      select: { studentId: true },
    })
    if (enrollments.length !== requestedStudentIds.length) {
      return NextResponse.json({ error: 'Beberapa siswa yang dipilih tidak terdaftar di kelas ini.' }, { status: 400 })
    }
    studentIds = requestedStudentIds
  } else {
    const enrollments = await prisma.enrollment.findMany({
      where: { classId: scheduleData.classId },
      select: { studentId: true },
    })
    if (enrollments.length === 0) {
      return NextResponse.json({ error: 'Kelas ini belum memiliki siswa terdaftar.' }, { status: 400 })
    }
    studentIds = enrollments.map((e) => e.studentId)
  }

  const recurrenceGroupId = isRecurring ? crypto.randomUUID() : undefined
  const weeksCount = isRecurring ? recurrenceWeeks : 1

  const createdSchedules = await prisma.$transaction(
    Array.from({ length: weeksCount }, (_, i) => {
      const scheduleDate = new Date(scheduleData.date)
      scheduleDate.setDate(scheduleDate.getDate() + i * 7)
      return prisma.schedule.create({
        data: {
          ...scheduleData,
          deliveryMode,
          date: scheduleDate,
          isRecurring,
          recurrenceGroupId,
          recurrenceWeeks: isRecurring ? weeksCount : undefined,
          participants: {
            create: studentIds.map((studentId) => ({ studentId })),
          },
        },
      })
    })
  )

  return NextResponse.json(
    { schedules: createdSchedules, count: createdSchedules.length },
    { status: 201 }
  )
}
