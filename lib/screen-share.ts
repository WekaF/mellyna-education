import type { ScreenShareCaptureOptions } from 'livekit-client'

export interface ScreenShareParticipant {
  setScreenShareEnabled: (
    enabled: boolean,
    options?: ScreenShareCaptureOptions,
  ) => Promise<unknown>
}

const RETRYABLE_ERROR_NAMES = new Set([
  'NotSupportedError',
  'OverconstrainedError',
  'TypeError',
  'NotReadableError',
  'NotFoundError',
  'InvalidStateError',
])

export function isScreenShareSupported(
  nav: Partial<Navigator> | undefined = typeof navigator !== 'undefined' ? navigator : undefined,
): boolean {
  return Boolean(nav?.mediaDevices && typeof nav.mediaDevices.getDisplayMedia === 'function')
}

export function getScreenShareUnsupportedMessage(
  userAgent: string = typeof navigator !== 'undefined' ? navigator.userAgent : '',
): string {
  const ua = userAgent || ''
  if (/WhatsApp|FBAN|FBAV|Instagram|Line\/|;\s*wv\)/i.test(ua)) {
    return 'Browser dalam aplikasi (seperti WhatsApp/WebView) tidak mendukung Share Screen. Salin link kelas dan buka lewat Google Chrome atau Safari.'
  }

  if (/iPad|iPhone|iPod/i.test(ua)) {
    return 'Browser ini tidak mendukung Share Screen di iPad/iOS. Gunakan browser Safari terbaru untuk berbagi layar, atau gunakan fitur Papan Tulis bersama.'
  }

  return 'Browser pada tablet/HP Android ini belum mendukung fitur Share Screen web. Gunakan Laptop/PC untuk berbagi layar, atau pakai fitur Papan Tulis yang tersedia.'
}

export function isRetryableScreenShareError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const name = (err as { name?: string }).name
  if (!name) return err instanceof TypeError
  return RETRYABLE_ERROR_NAMES.has(name)
}

export function formatScreenShareError(err: unknown): string {
  const name = (err as { name?: string } | null)?.name ?? ''
  const rawMessage = (err as { message?: string } | null)?.message ?? ''

  if (name === 'NotAllowedError' || name === 'AbortError') {
    return 'Izin berbagi layar dibatalkan atau ditolak oleh browser/sistem perangkat.'
  }

  if (isRetryableScreenShareError(err)) {
    return 'Perangkat/browser ini menolak mode Share Screen penuh. Coba ulangi atau gunakan browser Chrome/Safari terbaru.'
  }

  return rawMessage || 'Gagal memulai Share Screen pada perangkat ini.'
}

export async function toggleScreenShareSafely(
  participant: ScreenShareParticipant,
  enabled: boolean,
  options?: { supported?: boolean; userAgent?: string },
): Promise<void> {
  if (!enabled) {
    await participant.setScreenShareEnabled(false)
    return
  }

  const supported = options?.supported ?? isScreenShareSupported()
  if (!supported) {
    throw new Error(getScreenShareUnsupportedMessage(options?.userAgent))
  }

  try {
    await participant.setScreenShareEnabled(true, {
      audio: true,
      selfBrowserSurface: 'include',
      contentHint: 'detail',
    })
  } catch (primaryErr) {
    if (!isRetryableScreenShareError(primaryErr)) {
      throw new Error(formatScreenShareError(primaryErr))
    }

    // Fallback tanpa audio tab/sistem & tanpa batas resolusi untuk tablet/Safari/browser tertentu
    try {
      await participant.setScreenShareEnabled(true, {
        audio: false,
        resolution: { width: 0, height: 0, frameRate: 15 },
        contentHint: 'detail',
      })
    } catch (fallbackErr) {
      throw new Error(formatScreenShareError(fallbackErr))
    }
  }
}
