import fs from 'fs'
import path from 'path'
import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'

export type MilestoneEntry = {
  id: string
  name: string
  description: string | null
  order: number
  status: 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED'
  completedAt: string | null
}

export type ProgramSnapshot = {
  program: string
  label: string
  completedCount: number
  inProgressCount: number
  notStartedCount: number
  totalCount: number
  percent: number
  milestones: MilestoneEntry[]
}

export type MilestoneSnapshotData = {
  programs: ProgramSnapshot[]
}

export type SessionSummaryData = {
  totalSessions: number
  avgScore: number | null
}

export type RaportData = {
  studentName: string
  periodLabel: string
  generatedAt: Date
  notes: string | null
  snapshot: MilestoneSnapshotData
  session: SessionSummaryData
}

const STATUS_LABEL: Record<string, string> = {
  COMPLETED: 'Selesai',
  IN_PROGRESS: 'Berjalan',
  NOT_STARTED: 'Belum Mulai',
}

const fmtDate = (d: Date | string) =>
  new Date(d).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })

function loadLogoBase64(): string | null {
  try {
    const logoPath = path.join(process.cwd(), 'public/icons/mellyna-logo-horizontal-compact.png')
    return fs.readFileSync(logoPath).toString('base64')
  } catch {
    return null
  }
}

const STAR_OUTER_R = 1.8 // mm
const STAR_INNER_R = 0.72 // mm
const STAR_SPACING = STAR_OUTER_R * 2 + 1.2 // mm, jarak antar pusat bintang
const STAR_FILLED_COLOR: [number, number, number] = [245, 158, 11]
const STAR_EMPTY_COLOR: [number, number, number] = [203, 213, 225]

function drawStarPolygon(doc: jsPDF, cx: number, cy: number, outerR: number, innerR: number): void {
  const points: [number, number][] = []
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? outerR : innerR
    const angle = ((-90 + i * 36) * Math.PI) / 180
    points.push([cx + r * Math.cos(angle), cy + r * Math.sin(angle)])
  }
  const segments: [number, number][] = []
  for (let i = 1; i < points.length; i++) {
    segments.push([points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]])
  }
  doc.lines(segments, points[0][0], points[0][1], [1, 1], 'F', true)
}

// Font standar jsPDF (WinAnsi) tidak punya glyph ★/☆ — teks unicode akan hilang
// total dari PDF tanpa error, jadi bintang digambar sebagai vektor, bukan teks.
function drawStars(doc: jsPDF, x: number, y: number, value: number, max = 5): void {
  for (let i = 0; i < max; i++) {
    const cx = x + i * STAR_SPACING
    const color = i < value ? STAR_FILLED_COLOR : STAR_EMPTY_COLOR
    doc.setFillColor(color[0], color[1], color[2])
    drawStarPolygon(doc, cx, y, STAR_OUTER_R, STAR_INNER_R)
  }
}

export function generateRaportPdf(data: RaportData): ArrayBuffer {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
  const pageW = doc.internal.pageSize.getWidth()
  let y = 15

  // Header bar
  doc.setFillColor(99, 102, 241)
  doc.rect(0, 0, pageW, 40, 'F')

  // Logo — white pill on left, aspect ratio 6.5:1 (1040×160px)
  const logoBase64 = loadLogoBase64()
  if (logoBase64) {
    const logoH = 12        // mm height
    const logoW = logoH * 6.5  // = 78mm, correct ratio
    doc.setFillColor(255, 255, 255)
    doc.roundedRect(8, 8, logoW + 6, logoH + 6, 3, 3, 'F')
    doc.addImage(`data:image/png;base64,${logoBase64}`, 'PNG', 11, 11, logoW, logoH)
  }

  // Title + date on right
  doc.setTextColor(255, 255, 255)
  doc.setFontSize(13)
  doc.setFont('helvetica', 'bold')
  doc.text('Raport Perkembangan Belajar', pageW - 10, 18, { align: 'right' })
  doc.setFontSize(8)
  doc.setFont('helvetica', 'normal')
  doc.text(`Diterbitkan: ${fmtDate(data.generatedAt)}`, pageW - 10, 28, { align: 'right' })

  y = 48
  doc.setTextColor(30, 30, 30)

  // Student info box
  doc.setFillColor(248, 250, 252)
  doc.setDrawColor(226, 232, 240)
  doc.roundedRect(14, y, pageW - 28, 22, 3, 3, 'FD')
  doc.setFontSize(9)
  doc.setFont('helvetica', 'bold')
  doc.text('Nama Siswa', 20, y + 7)
  doc.text('Periode', 20, y + 14)
  doc.setFont('helvetica', 'normal')
  doc.text(`: ${data.studentName}`, 55, y + 7)
  doc.text(`: ${data.periodLabel}`, 55, y + 14)
  y += 30

  // Session summary
  if (data.session.totalSessions > 0) {
    doc.setFontSize(9)
    doc.setFont('helvetica', 'bold')
    doc.setTextColor(99, 102, 241)
    doc.text('RINGKASAN SESI', 14, y)
    y += 5
    doc.setFont('helvetica', 'normal')
    doc.setTextColor(30, 30, 30)
    const totalText = `Total sesi: ${data.session.totalSessions} pertemuan`
    doc.text(totalText, 14, y)

    if (data.session.avgScore !== null) {
      const label = `   |   Rata-rata nilai: `
      const labelX = 14 + doc.getTextWidth(totalText)
      doc.text(label, labelX, y)
      const starsX = labelX + doc.getTextWidth(label)
      drawStars(doc, starsX, y - 1.1, data.session.avgScore)
      doc.text(` (${data.session.avgScore}/5)`, starsX + 5 * STAR_SPACING, y)
    }
    y += 10
  }

  // Per-program milestone tables
  for (const prog of data.snapshot.programs) {
    if (prog.totalCount === 0) continue

    // Program header
    doc.setFontSize(10)
    doc.setFont('helvetica', 'bold')
    doc.setTextColor(99, 102, 241)
    doc.text(`PROGRAM ${prog.label.toUpperCase()}`, 14, y)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8)
    doc.setTextColor(100, 116, 139)
    doc.text(
      `${prog.completedCount}/${prog.totalCount} selesai (${prog.percent}%)`,
      pageW - 14,
      y,
      { align: 'right' }
    )

    // Progress bar
    y += 3
    const barW = pageW - 28
    doc.setFillColor(226, 232, 240)
    doc.rect(14, y, barW, 3, 'F')
    if (prog.percent > 0) {
      doc.setFillColor(99, 102, 241)
      doc.rect(14, y, (barW * prog.percent) / 100, 3, 'F')
    }
    y += 7

    autoTable(doc, {
      startY: y,
      head: [['No', 'Milestone', 'Status', 'Tanggal Selesai']],
      body: prog.milestones.map((m, idx) => [
        String(idx + 1),
        m.name,
        STATUS_LABEL[m.status],
        m.completedAt ? fmtDate(m.completedAt) : '—',
      ]),
      margin: { left: 14, right: 14 },
      styles: { fontSize: 8, cellPadding: 2.5 },
      headStyles: { fillColor: [99, 102, 241], textColor: 255, fontStyle: 'bold', fontSize: 8 },
      columnStyles: {
        0: { cellWidth: 10, halign: 'center' },
        2: { cellWidth: 30 },
        3: { cellWidth: 38 },
      },
      didParseCell: (hookData) => {
        if (hookData.section === 'body' && hookData.column.index === 2) {
          const status = prog.milestones[hookData.row.index]?.status
          if (status === 'COMPLETED') hookData.cell.styles.textColor = [16, 185, 129]
          else if (status === 'IN_PROGRESS') hookData.cell.styles.textColor = [245, 158, 11]
          else hookData.cell.styles.textColor = [148, 163, 184]
        }
      },
      theme: 'grid',
    })

    y = (doc as any).lastAutoTable.finalY + 10

    if (y > 260) {
      doc.addPage()
      y = 20
    }
  }

  // Admin notes
  if (data.notes) {
    doc.setFontSize(9)
    doc.setFont('helvetica', 'bold')
    doc.setTextColor(99, 102, 241)
    doc.text('CATATAN', 14, y)
    y += 5
    doc.setFont('helvetica', 'normal')
    doc.setTextColor(30, 30, 30)
    const noteLines = doc.splitTextToSize(data.notes, pageW - 28)
    doc.text(noteLines, 14, y)
  }

  // Footer
  doc.setFontSize(7)
  doc.setTextColor(148, 163, 184)
  doc.text(
    'Mellyna Education — Dokumen ini diterbitkan secara resmi oleh administrator.',
    pageW / 2,
    287,
    { align: 'center' }
  )

  return doc.output('arraybuffer')
}
