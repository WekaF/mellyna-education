import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/db'
import { DayOfWeek, Program } from '@prisma/client'
import { resolveMainProgram } from '@/lib/main-program'

const classListInclude = {
  tutor: { select: { id: true, name: true, email: true } },
  additionalTutors: {
    include: {
      tutor: { select: { id: true, name: true } },
    },
  },
  _count: { select: { enrollments: true } },
  programs: { select: { program: true } },
  enrollments: {
    include: {
      student: { select: { id: true, name: true, grade: true } },
    },
  },
  schedules: {
    where: { deliveryMode: 'ONLINE' as const, status: { not: 'CANCELLED' as const } },
    orderBy: [{ date: 'desc' as const }, { startTime: 'desc' as const }],
    take: 3,
    select: {
      id: true,
      date: true,
      startTime: true,
      endTime: true,
      status: true,
      liveStartedAt: true,
      liveEndedAt: true,
      liveSessionLogs: {
        select: { durationSec: true },
      },
    },
  },
}

const createClassSchema = z.object({
  name: z.string().min(1),
  mainProgram: z.string().min(1).nullish(),
  programs: z.array(z.nativeEnum(Program)).default([]),
  description: z.string().optional(),
  tutorId: z.string().min(1),
  additionalTutorIds: z.array(z.string()).optional(),
  dayOfWeek: z.nativeEnum(DayOfWeek).nullable().optional(),
  timeSlot: z.string().nullable().optional(),
  durationMinutes: z.number().int().min(15).max(240).optional(),
  defaultDeliveryMode: z.enum(['OFFLINE', 'ONLINE']).optional(),
})

export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const role = (session.user as any).role
  const userId = (session.user as any).id

  const where = role === 'TUTOR'
    ? {
        OR: [
          { tutorId: userId },
          { additionalTutors: { some: { tutorId: userId } } },
        ],
      }
    : {}

  const classes = await prisma.class.findMany({
    where,
    include: classListInclude,
    orderBy: { createdAt: 'desc' },
  })

  return NextResponse.json(classes)
}

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const role = (session.user as any).role
  if (role !== 'SUPER_ADMIN' && role !== 'ADMIN') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const body = await req.json()
  const parsed = createClassSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })
  }

  const { programs, additionalTutorIds, mainProgram: requestedMain, ...classData } = parsed.data
  const mainProgram = await resolveMainProgram(requestedMain, programs)
  if (mainProgram === undefined) {
    return NextResponse.json({ error: 'Program utama tidak ditemukan.' }, { status: 400 })
  }
  if (!mainProgram && programs.length === 0) {
    return NextResponse.json({ error: 'Pilih program utama atau minimal satu program.' }, { status: 400 })
  }

  const kelas = await prisma.$transaction(async (tx) => {
    const created = await tx.class.create({
      data: {
        ...classData,
        defaultDeliveryMode: classData.defaultDeliveryMode ?? 'OFFLINE',
        mainProgram,
        programs: {
          create: programs.map(program => ({ program })),
        },
      },
    })
    if (additionalTutorIds && additionalTutorIds.length > 0) {
      await tx.classTutor.createMany({
        data: additionalTutorIds
          .filter(id => id !== classData.tutorId)
          .map(tutorId => ({ classId: created.id, tutorId })),
        skipDuplicates: true,
      })
    }
    return tx.class.findUniqueOrThrow({ where: { id: created.id }, include: classListInclude })
  })

  return NextResponse.json(kelas, { status: 201 })
}
