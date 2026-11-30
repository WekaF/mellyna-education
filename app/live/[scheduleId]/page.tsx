import Link from 'next/link'
import { getServerSession } from 'next-auth'
import { redirect } from 'next/navigation'
import { ShieldAlert } from 'lucide-react'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/db'
import LiveClassroomClient from '@/components/live/LiveClassroomClient'

function getDashboardPath(role?: string) {
  if (role === 'ADMIN' || role === 'SUPER_ADMIN') return '/admin/schedules'
  if (role === 'TUTOR') return '/tutor'
  return '/parent/schedule'
}

function AccessErrorView({
  title,
  message,
  backHref,
}: {
  title: string
  message: string
  backHref: string
}) {
  return (
    <div className="min-h-screen bg-[#F7FAFF] text-[#0C1A5C] dark:bg-slate-950 dark:text-slate-100 flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl border border-[#D6E4FF] bg-white p-8 text-center shadow-sm space-y-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400">
          <ShieldAlert className="h-6 w-6" />
        </div>
        <h1 className="text-xl font-bold text-[#0C1A5C] dark:text-white">{title}</h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">{message}</p>
        <div className="pt-2">
          <Link
            href={backHref}
            className="inline-flex items-center justify-center rounded-xl bg-[#1A56DB] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1545B3] transition-colors"
          >
            Kembali ke Jadwal
          </Link>
        </div>
      </div>
    </div>
  )
}

export default async function LiveClassroomPage({
  params,
}: {
  params: Promise<{ scheduleId: string }>
}) {
  const session = await getServerSession(authOptions)
  if (!session) redirect('/login')

  const userId = (session.user as any).id as string
  const userRole = (session.user as any).role as string
  const dashboardPath = getDashboardPath(userRole)

  const { scheduleId } = await params

  const schedule = await prisma.schedule.findUnique({
    where: { id: scheduleId },
    include: {
      class: {
        include: {
          tutor: { select: { id: true, name: true } },
          additionalTutors: { select: { tutorId: true } },
        },
      },
      participants: {
        include: {
          student: { select: { id: true, name: true, parentId: true } },
        },
      },
    },
  })

  if (!schedule) {
    return (
      <AccessErrorView
        title="Jadwal Tidak Ditemukan"
        message="Sesi kelas online yang Anda cari tidak tersedia atau telah dihapus."
        backHref={dashboardPath}
      />
    )
  }

  if (schedule.deliveryMode !== 'ONLINE') {
    return (
      <AccessErrorView
        title="Bukan Kelas Online"
        message="Jadwal belajar ini diatur sebagai kelas tatap muka (offline), bukan ruang kelas online."
        backHref={dashboardPath}
      />
    )
  }

  const isAdmin = userRole === 'ADMIN' || userRole === 'SUPER_ADMIN'
  const isTutor =
    userRole === 'TUTOR' &&
    (schedule.class.tutorId === userId ||
      schedule.class.additionalTutors.some((at) => at.tutorId === userId))

  const childOptions =
    userRole === 'PARENT'
      ? schedule.participants
          .filter((p) => p.student.parentId === userId)
          .map((p) => ({ id: p.student.id, name: p.student.name }))
      : []

  const isParentAllowed = userRole === 'PARENT' && childOptions.length > 0

  if (!isAdmin && !isTutor && !isParentAllowed) {
    return (
      <AccessErrorView
        title="Akses Ditolak"
        message="Anda tidak memiliki izin untuk mengakses ruang kelas online ini."
        backHref={dashboardPath}
      />
    )
  }

  return (
    <LiveClassroomClient
      schedule={{
        id: schedule.id,
        className: schedule.class.name,
        tutorName: schedule.class.tutor.name,
        dateIso: schedule.date.toISOString(),
        startTime: schedule.startTime,
        endTime: schedule.endTime,
        topic: schedule.topic,
      }}
      userRole={userRole}
      childOptions={childOptions}
      dashboardPath={dashboardPath}
    />
  )
}
