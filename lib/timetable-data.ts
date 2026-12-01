import { Role } from '@prisma/client'
import { prisma } from '@/lib/db'
import type { TimetableDeliveryMode } from '@/lib/timetable-utils'

const DAY_ORDER: Record<string, number> = {
  Senin: 1,
  Selasa: 2,
  Rabu: 3,
  Kamis: 4,
  "Jum'at": 5,
  Sabtu: 6,
  Minggu: 7,
}

export async function loadTimetablePageData(deliveryMode: TimetableDeliveryMode) {
  const [classesData, tutorsData, studentsData, piketData, mainPrograms] = await Promise.all([
    prisma.class.findMany({
      where: { defaultDeliveryMode: deliveryMode },
      include: {
        tutor: { select: { id: true, name: true, email: true } },
        _count: { select: { enrollments: true } },
        programs: { select: { program: true } },
        enrollments: {
          include: {
            student: { select: { id: true, name: true, grade: true } },
          },
        },
        additionalTutors: {
          include: {
            tutor: { select: { id: true, name: true } },
          },
        },
        ...(deliveryMode === 'ONLINE'
          ? {
              schedules: {
                where: { deliveryMode: 'ONLINE', status: { not: 'CANCELLED' } },
                orderBy: [{ date: 'desc' }, { startTime: 'desc' }],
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
          : {}),
      },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.user.findMany({
      where: { role: Role.TUTOR },
      select: { id: true, name: true, email: true, phone: true, suspended: true, createdAt: true },
      orderBy: { name: 'asc' },
    }),
    prisma.student.findMany({
      include: { parent: { select: { name: true, email: true, phone: true } } },
      orderBy: { createdAt: 'desc' },
    }),
    deliveryMode === 'OFFLINE' ? prisma.dailyPiket.findMany() : Promise.resolve([]),
    prisma.mainProgram.findMany({
      select: { code: true, name: true },
      orderBy: [{ order: 'asc' }, { name: 'asc' }],
    }),
  ])

  piketData.sort((a, b) => (DAY_ORDER[a.day] ?? 99) - (DAY_ORDER[b.day] ?? 99))

  const activeTutors = tutorsData
    .filter((t) => !t.suspended)
    .map((t) => ({
      id: t.id,
      name: t.name,
      suspended: t.suspended,
    }))

  const activeStudents = studentsData
    .filter((s) => s.isActive)
    .map((s) => ({
      id: s.id,
      name: s.name,
      grade: s.grade,
      isActive: s.isActive,
    }))

  const piketList = piketData.map((p) => ({ day: p.day, staff: p.staff }))

  return {
    initialClasses: JSON.parse(JSON.stringify(classesData)),
    initialTutors: activeTutors,
    initialStudents: activeStudents,
    initialPiketList: piketList,
    mainPrograms,
  }
}
