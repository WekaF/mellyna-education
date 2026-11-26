import { notifyParentMilestoneReport, type MilestoneReportNotifyData } from '@/lib/milestone-report-notify'
import { sendWhatsApp, sendWhatsAppFile } from '@/lib/waha'

jest.mock('@/lib/waha', () => ({
  sendWhatsApp: jest.fn(),
  sendWhatsAppFile: jest.fn(),
}))

const baseData: MilestoneReportNotifyData = {
  parentPhone: '6281234567890',
  parentName: 'Bapak Fauzi',
  studentName: 'Icha Pkg1',
  periodLabel: 'November 2026',
  snapshotSummary: [],
  avgScore: 4,
  totalSessions: 9,
  notes: null,
  pdfBuffer: new ArrayBuffer(8),
  pdfFilename: 'raport-icha.pdf',
}

describe('notifyParentMilestoneReport — ringkasan sesi versi bintang', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    ;(sendWhatsApp as jest.Mock).mockResolvedValue(true)
    ;(sendWhatsAppFile as jest.Mock).mockResolvedValue({ ok: true })
  })

  it('shows filled and empty stars for a 4/5 score, not "/100"', async () => {
    await notifyParentMilestoneReport(baseData)
    const message = (sendWhatsApp as jest.Mock).mock.calls[0][1] as string
    expect(message).toContain('★★★★☆ (4/5)')
    expect(message).not.toContain('/100')
  })

  it('shows all 5 filled stars for a perfect score', async () => {
    await notifyParentMilestoneReport({ ...baseData, avgScore: 5 })
    const message = (sendWhatsApp as jest.Mock).mock.calls[0][1] as string
    expect(message).toContain('★★★★★ (5/5)')
  })

  it('does not throw when avgScore is out of the normal 1-5 range', async () => {
    await expect(notifyParentMilestoneReport({ ...baseData, avgScore: 18 })).resolves.toBe(true)
  })

  it('omits the score line entirely when avgScore is null', async () => {
    await notifyParentMilestoneReport({ ...baseData, avgScore: null })
    const message = (sendWhatsApp as jest.Mock).mock.calls[0][1] as string
    expect(message).not.toContain('Rata-rata nilai')
  })
})
