import { generateRaportPdf, type RaportData } from '@/lib/milestone-report-pdf'

const baseData: RaportData = {
  studentName: 'Icha Pkg1',
  periodLabel: 'November 2026',
  generatedAt: new Date('2026-11-25'),
  notes: null,
  snapshot: { programs: [] },
  session: { totalSessions: 9, avgScore: 4 },
}

describe('generateRaportPdf — ringkasan sesi versi bintang', () => {
  it('returns a valid, non-empty PDF', () => {
    const buf = generateRaportPdf(baseData)
    expect(buf.byteLength).toBeGreaterThan(1000)
    expect(Buffer.from(buf).slice(0, 4).toString('ascii')).toBe('%PDF')
  })

  it('no longer shows the old "/100" label', () => {
    const buf = generateRaportPdf(baseData)
    const text = Buffer.from(buf).toString('latin1')
    expect(text).not.toContain('/100')
  })

  it('shows the score as "X/5" next to the stars', () => {
    const buf = generateRaportPdf(baseData)
    const text = Buffer.from(buf).toString('latin1')
    expect(text).toContain('4/5')
  })

  it('still shows "Total sesi" even when avgScore is null, without a Rata-rata line', () => {
    const buf = generateRaportPdf({ ...baseData, session: { totalSessions: 9, avgScore: null } })
    const text = Buffer.from(buf).toString('latin1')
    expect(text).toContain('Total sesi')
    expect(text).not.toContain('Rata-rata')
  })

  it('omits the whole session summary block when totalSessions is 0', () => {
    const buf = generateRaportPdf({ ...baseData, session: { totalSessions: 0, avgScore: null } })
    const text = Buffer.from(buf).toString('latin1')
    expect(text).not.toContain('RINGKASAN SESI')
  })
})
