import { Program, ProgramEnrollmentStatus } from '@prisma/client'

const PROGRAM_ORDER: Program[] = Object.values(Program)
const VALID_PROGRAMS = new Set<string>(PROGRAM_ORDER)

export interface StudentProgramSource {
  programEnrollments: Array<{
    program: Program
    status: ProgramEnrollmentStatus
    endedAt?: Date | string | null
  }>
  enrollments?: Array<{
    class: {
      mainProgram: string | null
      programs: Array<{ program: Program }>
    }
  }>
}

function extractClassPrograms(enrollments: StudentProgramSource['enrollments']): Program[] {
  if (!enrollments || enrollments.length === 0) return []
  const found = new Set<Program>()
  for (const enr of enrollments) {
    for (const cp of enr.class.programs) {
      found.add(cp.program)
    }
    if (enr.class.mainProgram && VALID_PROGRAMS.has(enr.class.mainProgram)) {
      found.add(enr.class.mainProgram as Program)
    }
  }
  return PROGRAM_ORDER.filter((p) => found.has(p))
}

/**
 * Resolves the programs currently followed by a student.
 * Prefers ACTIVE ProgramEnrollments; falls back to enrolled Class programs
 * only when the student has no ProgramEnrollment records at all.
 */
export function resolveActiveStudentPrograms(student: StudentProgramSource): Program[] {
  const active = new Set<Program>(
    student.programEnrollments
      .filter((pe) => pe.status === 'ACTIVE')
      .map((pe) => pe.program)
  )
  if (active.size > 0) {
    return PROGRAM_ORDER.filter((p) => active.has(p))
  }
  if (student.programEnrollments.length === 0) {
    return extractClassPrograms(student.enrollments)
  }
  return []
}

/**
 * Resolves programs relevant to a historical MilestoneReport period.
 * Includes ACTIVE enrollments and COMPLETED/UPGRADED enrollments that had not
 * ended before periodStart; falls back to Class programs if no ProgramEnrollment exists.
 */
export function resolveReportStudentPrograms(
  student: StudentProgramSource,
  periodStart: Date | string
): Program[] {
  const startMs = new Date(periodStart).getTime()
  const relevant = new Set<Program>()

  for (const pe of student.programEnrollments) {
    if (pe.status === 'ACTIVE') {
      relevant.add(pe.program)
    } else if (pe.status === 'COMPLETED' || pe.status === 'UPGRADED') {
      if (!pe.endedAt || new Date(pe.endedAt).getTime() >= startMs) {
        relevant.add(pe.program)
      }
    }
  }

  if (relevant.size > 0) {
    return PROGRAM_ORDER.filter((p) => relevant.has(p))
  }
  if (student.programEnrollments.length === 0) {
    return extractClassPrograms(student.enrollments)
  }
  return []
}

/**
 * Filters a raport snapshot's program list down to only allowed programs.
 */
export function filterSnapshotPrograms<T extends { program: string }>(
  programs: T[],
  allowedPrograms: Program[]
): T[] {
  const allowed = new Set<string>(allowedPrograms)
  return programs.filter((p) => allowed.has(p.program))
}
