import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/db'
import { filterSnapshotPrograms, resolveReportStudentPrograms } from '@/lib/student-programs'
import type { MilestoneSnapshotData } from '@/lib/milestone-report-pdf'

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const role = (session.user as any).role
  const userId = (session.user as any).id
  const { id } = await params

  if (role === 'TUTOR') return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const report = await prisma.milestoneReport.findUnique({
    where: { id },
    include: {
      student: {
        select: {
          id: true,
          name: true,
          parentId: true,
          programEnrollments: { select: { program: true, status: true, endedAt: true } },
          enrollments: {
            select: {
              class: {
                select: {
                  mainProgram: true,
                  programs: { select: { program: true } },
                },
              },
            },
          },
        },
      },
      generatedBy: { select: { name: true } },
    },
  })

  if (!report) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  if (role === 'PARENT' && report.student.parentId !== userId) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const rawSnapshot = report.snapshotJson as unknown as MilestoneSnapshotData
  const allowedPrograms = resolveReportStudentPrograms(report.student, report.periodStart)
  const filteredReport = {
    ...report,
    snapshotJson: {
      programs: filterSnapshotPrograms(rawSnapshot.programs ?? [], allowedPrograms),
    },
  }

  return NextResponse.json(filteredReport)
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const role = (session.user as any).role
  if (role !== 'SUPER_ADMIN' && role !== 'ADMIN') return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const { id } = await params
  await prisma.milestoneReport.delete({ where: { id } })
  return NextResponse.json({ ok: true })
}
