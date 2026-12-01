import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/db'
import { parseDeliveryMode } from '@/lib/timetable-utils'

export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session || ((session.user as any).role !== 'SUPER_ADMIN' && (session.user as any).role !== 'ADMIN')) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const deliveryMode = parseDeliveryMode(new URL(req.url).searchParams.get('deliveryMode'))

  const classes = await prisma.class.findMany({
    where: {
      dayOfWeek: { not: null },
      ...(deliveryMode ? { defaultDeliveryMode: deliveryMode } : {}),
    },
    include: {
      tutor: { select: { id: true, name: true } },
      enrollments: {
        include: { student: { select: { id: true, name: true } } },
        orderBy: { student: { name: 'asc' } },
      },
    },
    orderBy: [{ dayOfWeek: 'asc' }, { timeSlot: 'asc' }],
  })

  return NextResponse.json(classes)
}
