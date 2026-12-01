import {
  DURATION_OPTIONS,
  computeEndTime,
  formatDurationLabel,
  summarizeLiveSession,
} from '@/lib/timetable-utils'

describe('lib/timetable-utils', () => {
  it('exposes common duration options including 60', () => {
    expect(DURATION_OPTIONS).toContain(45)
    expect(DURATION_OPTIONS).toContain(60)
    expect(DURATION_OPTIONS).toContain(90)
  })

  describe('computeEndTime', () => {
    it('adds custom durationMinutes for HH:MM slots', () => {
      expect(computeEndTime('10:00', 45)).toEqual({
        start: '10:00',
        end: '10:45',
        durationMinutes: 45,
      })
      expect(computeEndTime('09:30', 90)).toEqual({
        start: '09:30',
        end: '11:00',
        durationMinutes: 90,
      })
      expect(computeEndTime('23:30', 60)).toEqual({
        start: '23:30',
        end: '00:30',
        durationMinutes: 60,
      })
    })

    it('defaults to 60 minutes when durationMinutes is missing or invalid', () => {
      expect(computeEndTime('08:00')).toEqual({
        start: '08:00',
        end: '09:00',
        durationMinutes: 60,
      })
      expect(computeEndTime('15:00', null)).toEqual({
        start: '15:00',
        end: '16:00',
        durationMinutes: 60,
      })
    })

    it('maps legacy JAM slots using durationMinutes', () => {
      expect(computeEndTime('JAM 1', 45)).toEqual({
        start: '13:00',
        end: '13:45',
        durationMinutes: 45,
      })
      expect(computeEndTime('JAM 7')).toEqual({
        start: '19:00',
        end: '20:00',
        durationMinutes: 60,
      })
    })
  })

  describe('formatDurationLabel', () => {
    it('formats seconds cleanly into Indonesian labels', () => {
      expect(formatDurationLabel(0)).toBe('0 dtk')
      expect(formatDurationLabel(45)).toBe('45 dtk')
      expect(formatDurationLabel(357)).toBe('6 mnt')
      expect(formatDurationLabel(3600)).toBe('1 jam')
      expect(formatDurationLabel(5400)).toBe('1 jam 30 mnt')
    })
  })

  describe('summarizeLiveSession', () => {
    it('computes room span when liveStartedAt and liveEndedAt exist', () => {
      const res = summarizeLiveSession({
        liveStartedAt: '2026-12-01T03:00:00.000Z',
        liveEndedAt: '2026-12-01T03:45:00.000Z',
        liveSessionLogs: [{ durationSec: 120 }, { durationSec: 2700 }],
      })
      expect(res.durationSec).toBe(2700)
      expect(res.logCount).toBe(2)
      expect(res.label).toBe('45 mnt')
    })

    it('falls back to max participant log duration when liveStartedAt is absent', () => {
      const res = summarizeLiveSession({
        liveStartedAt: null,
        liveEndedAt: '2026-12-01T03:02:57.239Z',
        liveSessionLogs: [{ durationSec: 51 }, { durationSec: 357 }],
      })
      expect(res.durationSec).toBe(357)
      expect(res.logCount).toBe(2)
      expect(res.label).toBe('6 mnt')
    })

    it('returns null label when session has never started', () => {
      const res = summarizeLiveSession({
        liveStartedAt: null,
        liveEndedAt: null,
        liveSessionLogs: [],
      })
      expect(res.durationSec).toBe(0)
      expect(res.logCount).toBe(0)
      expect(res.label).toBeNull()
    })
  })
})
