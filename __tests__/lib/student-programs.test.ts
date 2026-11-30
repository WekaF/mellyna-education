import {
  resolveActiveStudentPrograms,
  resolveReportStudentPrograms,
  filterSnapshotPrograms,
} from '@/lib/student-programs'

describe('resolveActiveStudentPrograms', () => {
  it('returns only ACTIVE program enrollments in enum order', () => {
    const result = resolveActiveStudentPrograms({
      programEnrollments: [
        { program: 'CALISTUNG', status: 'COMPLETED' },
        { program: 'SEMPOA', status: 'ACTIVE' },
        { program: 'ENGLISH', status: 'DROPPED' },
      ],
      enrollments: [
        { class: { mainProgram: 'CALISTUNG', programs: [{ program: 'CALISTUNG' }] } },
      ],
    })
    expect(result).toEqual(['SEMPOA'])
  })

  it('supports multiple ACTIVE program enrollments', () => {
    const result = resolveActiveStudentPrograms({
      programEnrollments: [
        { program: 'ENGLISH', status: 'ACTIVE' },
        { program: 'SEMPOA', status: 'ACTIVE' },
      ],
    })
    expect(result).toEqual(['SEMPOA', 'ENGLISH'])
  })

  it('falls back to class programs only when student has no ProgramEnrollment rows', () => {
    const result = resolveActiveStudentPrograms({
      programEnrollments: [],
      enrollments: [
        {
          class: {
            mainProgram: 'ENGLISH',
            programs: [{ program: 'ENGLISH' }, { program: 'EFE' }],
          },
        },
      ],
    })
    expect(result).toEqual(['EFE', 'ENGLISH'])
  })

  it('ignores non-enum custom mainProgram during fallback', () => {
    const result = resolveActiveStudentPrograms({
      programEnrollments: [],
      enrollments: [{ class: { mainProgram: 'CODING_KIDS', programs: [] } }],
    })
    expect(result).toEqual([])
  })

  it('does not fall back to class programs when student only has DROPPED enrollments', () => {
    const result = resolveActiveStudentPrograms({
      programEnrollments: [{ program: 'SEMPOA', status: 'DROPPED' }],
      enrollments: [{ class: { mainProgram: 'SEMPOA', programs: [{ program: 'SEMPOA' }] } }],
    })
    expect(result).toEqual([])
  })
})

describe('resolveReportStudentPrograms', () => {
  it('includes ACTIVE and COMPLETED/UPGRADED enrollments active during periodStart', () => {
    const result = resolveReportStudentPrograms(
      {
        programEnrollments: [
          { program: 'CALISTUNG', status: 'UPGRADED', endedAt: '2026-06-15T00:00:00.000Z' },
          { program: 'SEMPOA', status: 'ACTIVE', endedAt: null },
          { program: 'AHE', status: 'COMPLETED', endedAt: '2026-01-10T00:00:00.000Z' },
          { program: 'ENGLISH', status: 'DROPPED', endedAt: '2026-06-20T00:00:00.000Z' },
        ],
      },
      '2026-06-01T00:00:00.000Z'
    )
    expect(result).toEqual(['SEMPOA', 'CALISTUNG'])
  })
})

describe('filterSnapshotPrograms', () => {
  it('filters out programs the student does not follow', () => {
    const programs = [
      { program: 'SEMPOA', label: 'Sempoa' },
      { program: 'CALISTUNG', label: 'Calistung' },
      { program: 'ENGLISH', label: 'English' },
    ]
    expect(filterSnapshotPrograms(programs, ['SEMPOA'])).toEqual([
      { program: 'SEMPOA', label: 'Sempoa' },
    ])
  })

  it('returns empty array when student has no allowed programs', () => {
    const programs = [{ program: 'SEMPOA', label: 'Sempoa' }]
    expect(filterSnapshotPrograms(programs, [])).toEqual([])
  })
})
