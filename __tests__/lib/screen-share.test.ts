import {
  formatScreenShareError,
  getScreenShareUnsupportedMessage,
  isRetryableScreenShareError,
  isScreenShareSupported,
  toggleScreenShareSafely,
} from '@/lib/screen-share'

describe('lib/screen-share', () => {
  describe('isScreenShareSupported', () => {
    it('returns true when getDisplayMedia is a function', () => {
      expect(
        isScreenShareSupported({
          mediaDevices: { getDisplayMedia: jest.fn() } as unknown as MediaDevices,
        }),
      ).toBe(true)
    })

    it('returns false when mediaDevices or getDisplayMedia is missing', () => {
      expect(isScreenShareSupported({})).toBe(false)
      expect(isScreenShareSupported({ mediaDevices: {} as MediaDevices })).toBe(false)
    })
  })

  describe('getScreenShareUnsupportedMessage', () => {
    it('guides in-app browser users to open in Safari or Chrome', () => {
      const msg = getScreenShareUnsupportedMessage(
        'Mozilla/5.0 (Linux; Android 13; SM-X200; wv) Chrome/120.0 Safari/537.36',
      )
      expect(msg).toMatch(/browser dalam aplikasi|Safari|Laptop/i)
    })

    it('guides Android tablet users clearly and mentions Papan Tulis', () => {
      const msg = getScreenShareUnsupportedMessage(
        'Mozilla/5.0 (Linux; Android 13; SM-T870) AppleWebKit/537.36 Chrome/120.0 Safari/537.36',
      )
      expect(msg).toMatch(/tablet|Android/i)
      expect(msg).toMatch(/Papan Tulis/i)
    })
  })

  describe('isRetryableScreenShareError', () => {
    it('retries constraint/audio incompatibility errors but never retries permission cancel', () => {
      expect(isRetryableScreenShareError(Object.assign(new Error('nope'), { name: 'NotSupportedError' }))).toBe(true)
      expect(isRetryableScreenShareError(Object.assign(new Error('bad'), { name: 'OverconstrainedError' }))).toBe(true)
      expect(isRetryableScreenShareError(new TypeError('invalid option'))).toBe(true)
      expect(isRetryableScreenShareError(Object.assign(new Error('denied'), { name: 'NotAllowedError' }))).toBe(false)
      expect(isRetryableScreenShareError(Object.assign(new Error('aborted'), { name: 'AbortError' }))).toBe(false)
    })
  })

  describe('toggleScreenShareSafely', () => {
    it('succeeds on primary options when supported', async () => {
      const setScreenShareEnabled = jest.fn().mockResolvedValue(undefined)
      await toggleScreenShareSafely(
        { setScreenShareEnabled },
        true,
        {
          supported: true,
          userAgent: 'Desktop Chrome',
        },
      )

      expect(setScreenShareEnabled).toHaveBeenCalledTimes(1)
      expect(setScreenShareEnabled).toHaveBeenCalledWith(true, {
        audio: true,
        selfBrowserSurface: 'include',
        contentHint: 'detail',
      })
    })

    it('automatically falls back to audio=false & uncapped resolution on NotSupportedError', async () => {
      const setScreenShareEnabled = jest
        .fn()
        .mockRejectedValueOnce(Object.assign(new Error('audio not supported'), { name: 'NotSupportedError' }))
        .mockResolvedValueOnce(undefined)

      await toggleScreenShareSafely(
        { setScreenShareEnabled },
        true,
        {
          supported: true,
          userAgent: 'iPadOS Safari',
        },
      )

      expect(setScreenShareEnabled).toHaveBeenCalledTimes(2)
      expect(setScreenShareEnabled).toHaveBeenNthCalledWith(2, true, {
        audio: false,
        resolution: { width: 0, height: 0, frameRate: 15 },
        contentHint: 'detail',
      })
    })

    it('does not retry when user cancels or denies permission', async () => {
      const setScreenShareEnabled = jest
        .fn()
        .mockRejectedValueOnce(Object.assign(new Error('Permission denied'), { name: 'NotAllowedError' }))

      await expect(
        toggleScreenShareSafely({ setScreenShareEnabled }, true, { supported: true }),
      ).rejects.toThrow(/izin/i)
      expect(setScreenShareEnabled).toHaveBeenCalledTimes(1)
    })

    it('throws helpful unsupported message when getDisplayMedia is unavailable', async () => {
      const setScreenShareEnabled = jest.fn()
      await expect(
        toggleScreenShareSafely({ setScreenShareEnabled }, true, {
          supported: false,
          userAgent: 'Mozilla/5.0 (Linux; Android 13; SM-T870)',
        }),
      ).rejects.toThrow(/Papan Tulis/i)
      expect(setScreenShareEnabled).not.toHaveBeenCalled()
    })

    it('formats NotAllowedError nicely', () => {
      const msg = formatScreenShareError(
        Object.assign(new Error('Permission denied'), { name: 'NotAllowedError' }),
      )
      expect(msg).toMatch(/Izin berbagi layar/i)
    })
  })
})
