export type TimetableDeliveryMode = 'OFFLINE' | 'ONLINE'

export const DURATION_OPTIONS = [30, 40, 45, 60, 90, 120] as const

const LEGACY_SLOT_START_MAP: Record<string, string> = {
  'JAM 1': '13:00',
  'JAM 2': '14:00',
  'JAM 3': '15:00',
  'JAM 4': '16:00',
  'JAM 7': '19:00',
}

export function parseDeliveryMode(value: unknown): TimetableDeliveryMode | undefined {
  if (value === 'OFFLINE' || value === 'ONLINE') return value
  return undefined
}

export function filterClassesByDeliveryMode<
  T extends { defaultDeliveryMode?: TimetableDeliveryMode | null },
>(classes: T[], deliveryMode: TimetableDeliveryMode): T[] {
  return classes.filter((cls) => (cls.defaultDeliveryMode ?? 'OFFLINE') === deliveryMode)
}

export function computeEndTime(
  slot: string,
  durationMinutes?: number | null,
): { start: string; end: string; durationMinutes: number } {
  const duration =
    typeof durationMinutes === 'number' && Number.isFinite(durationMinutes) && durationMinutes >= 15
      ? Math.round(durationMinutes)
      : 60

  const start = slot.includes(':') ? slot : LEGACY_SLOT_START_MAP[slot] ?? '08:00'
  const [rawH, rawM] = start.split(':').map(Number)
  const h = Number.isFinite(rawH) ? rawH : 8
  const m = Number.isFinite(rawM) ? rawM : 0
  const totalMins = h * 60 + m + duration
  const endH = Math.floor(totalMins / 60) % 24
  const endM = totalMins % 60

  return {
    start,
    end: `${endH.toString().padStart(2, '0')}:${endM.toString().padStart(2, '0')}`,
    durationMinutes: duration,
  }
}

export function formatDurationLabel(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds))
  if (safe < 60) return `${safe} dtk`

  const totalMinutes = Math.round(safe / 60)
  if (totalMinutes < 60) return `${totalMinutes} mnt`

  const hours = Math.floor(totalMinutes / 60)
  const mins = totalMinutes % 60
  return mins === 0 ? `${hours} jam` : `${hours} jam ${mins} mnt`
}

export function summarizeLiveSession(input: {
  liveStartedAt?: string | Date | null
  liveEndedAt?: string | Date | null
  liveSessionLogs?: Array<{ durationSec: number }>
}): { durationSec: number; logCount: number; label: string | null } {
  const logs = input.liveSessionLogs ?? []
  const logCount = logs.length
  let durationSec = 0

  if (input.liveStartedAt && input.liveEndedAt) {
    const startMs = new Date(input.liveStartedAt).getTime()
    const endMs = new Date(input.liveEndedAt).getTime()
    if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs) {
      durationSec = Math.floor((endMs - startMs) / 1000)
    }
  }

  if (durationSec === 0 && logs.length > 0) {
    durationSec = logs.reduce((max, log) => Math.max(max, log.durationSec || 0), 0)
  }

  if (logCount === 0 && durationSec === 0) {
    return { durationSec: 0, logCount: 0, label: null }
  }

  return {
    durationSec,
    logCount,
    label: formatDurationLabel(durationSec),
  }
}
