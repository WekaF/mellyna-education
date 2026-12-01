import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { Role } from '@prisma/client'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/db'
import {
  createLiveParticipantToken,
  getLiveKitConfig,
  getLiveRoomName,
  getLiveWindowStatus,
  isLiveWindowOpen,
} from '@/lib/livekit'

const tokenRequestSchema = z.object({
  scheduleId: z.string().min(1, 'scheduleId wajib diisi'),
  studentId: z.string().min(1).optional(),
})

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions)
  const sessionUser = session?.user as { id?: string; role?: Role; name?: string | null } | undefined
  if (!sessionUser?.id || !sessionUser?.role) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Format JSON tidak valid.' }, { status: 400 })
  }

  const parsed = tokenRequestSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })
  }

  const { scheduleId, studentId } = parsed.data
  const { id: userId, role, name: userName } = sessionUser

  const schedule = await prisma.schedule.findUnique({
    where: { id: scheduleId },
    include: {
      class: {
        select: {
          id: true,
          name: true,
          tutorId: true,
          additionalTutors: {
            select: { tutorId: true },
          },
        },
      },
      participants: {
        include: {
          student: {
            select: {
              id: true,
              name: true,
              parentId: true,
            },
          },
        },
      },
    },
  })

  if (!schedule) {
    return NextResponse.json({ error: 'Jadwal tidak ditemukan.' }, { status: 404 })
  }

  if (schedule.deliveryMode !== 'ONLINE') {
    return NextResponse.json({ error: 'Jadwal ini bukan kelas online.' }, { status: 400 })
  }

  const isAdmin = role === 'SUPER_ADMIN' || role === 'ADMIN'

  if (isAdmin) {
    if (schedule.status !== 'PUBLISHED' && schedule.status !== 'COMPLETED') {
      return NextResponse.json(
        { error: 'Jadwal masih berstatus draft atau dibatalkan.' },
        { status: 400 },
      )
    }
  } else if (schedule.status !== 'PUBLISHED') {
    return NextResponse.json(
      { error: 'Jadwal belum dipublikasikan atau sudah selesai/dibatalkan.' },
      { status: 400 },
    )
  }

  let isHost = false
  let resolvedStudentId: string | null = null
  let participantName = userName?.trim() || 'Peserta'

  if (isAdmin) {
    isHost = true
    participantName = userName?.trim() || (role === 'SUPER_ADMIN' ? 'Super Admin' : 'Admin')
  } else if (role === 'TUTOR') {
    const isAssignedTutor =
      schedule.class.tutorId === userId ||
      schedule.class.additionalTutors.some((at) => at.tutorId === userId)

    if (!isAssignedTutor) {
      return NextResponse.json(
        { error: 'Anda tidak memiliki akses ke jadwal kelas ini.' },
        { status: 403 },
      )
    }

    isHost = true
    participantName = userName?.trim() || 'Tutor'
  } else if (role === 'PARENT') {
    const parentParticipants = schedule.participants.filter(
      (p) => p.student.parentId === userId,
    )

    if (parentParticipants.length === 0) {
      return NextResponse.json(
        { error: 'Anda tidak terdaftar sebagai orang tua peserta pada jadwal ini.' },
        { status: 403 },
      )
    }

    const validStudents = parentParticipants.map((p) => ({
      id: p.student.id,
      name: p.student.name,
    }))

    let selectedStudent = validStudents[0]
    if (studentId) {
      const matched = validStudents.find((s) => s.id === studentId)
      if (!matched) {
        return NextResponse.json(
          {
            error: 'Siswa yang dipilih tidak terdaftar pada jadwal ini.',
            students: validStudents,
          },
          { status: 400 },
        )
      }
      selectedStudent = matched
    } else if (validStudents.length > 1) {
      return NextResponse.json(
        {
          error: 'Pilih siswa yang akan mengikuti kelas online.',
          students: validStudents,
        },
        { status: 400 },
      )
    }

    isHost = false
    resolvedStudentId = selectedStudent.id
    participantName = selectedStudent.name
  } else {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const skipWindowCheck = process.env.LIVEKIT_FLEXIBLE_WINDOW === 'true'
  if (!isAdmin && !skipWindowCheck && !isLiveWindowOpen(schedule.date, schedule.startTime, schedule.endTime)) {
    const windowStatus = getLiveWindowStatus(schedule.date, schedule.startTime, schedule.endTime)
    const message =
      windowStatus === 'closed'
        ? 'Sesi kelas online sudah berakhir (batas masuk 60 menit setelah jadwal selesai).'
        : 'Kelas online belum dibuka. Ruang kelas dibuka 15 menit sebelum jadwal dimulai.'
    return NextResponse.json({ error: message }, { status: 422 })
  }

  const roomName = getLiveRoomName(schedule.id)
  const token = await createLiveParticipantToken({
    scheduleId: schedule.id,
    userId,
    studentId: resolvedStudentId,
    role,
    displayName: participantName,
  })
  const { wsUrl } = getLiveKitConfig()

  return NextResponse.json({
    token,
    wsUrl,
    roomName,
    participantName,
    isHost,
  })
}
