import { DisconnectReason } from 'livekit-client'
import { getDisconnectFeedback } from '@/lib/live-disconnect'

describe('getDisconnectFeedback', () => {
  it('returns null when user explicitly clicked leave', () => {
    expect(getDisconnectFeedback(DisconnectReason.CLIENT_INITIATED, true)).toBeNull()
    expect(getDisconnectFeedback(undefined, true)).toBeNull()
    expect(getDisconnectFeedback(DisconnectReason.SERVER_SHUTDOWN, true)).toBeNull()
  })

  it('returns null for client-initiated disconnects', () => {
    expect(getDisconnectFeedback(DisconnectReason.CLIENT_INITIATED, false)).toBeNull()
  })

  it('explains duplicate identity kicks clearly in Indonesian', () => {
    const msg = getDisconnectFeedback(DisconnectReason.DUPLICATE_IDENTITY, false)
    expect(msg).toMatch(/perangkat|tab/i)
  })

  it('explains server restart / shutdown clearly', () => {
    const msg = getDisconnectFeedback(DisconnectReason.SERVER_SHUTDOWN, false)
    expect(msg).toMatch(/server|dimulai ulang/i)
  })

  it('explains participant removal and room deletion', () => {
    expect(getDisconnectFeedback(DisconnectReason.PARTICIPANT_REMOVED, false)).toMatch(/dikeluarkan/i)
    expect(getDisconnectFeedback(DisconnectReason.ROOM_DELETED, false)).toMatch(/ditutup/i)
    expect(getDisconnectFeedback(DisconnectReason.ROOM_CLOSED, false)).toMatch(/ditutup/i)
  })

  it('returns a generic reconnect prompt for unexpected network drops', () => {
    expect(getDisconnectFeedback(DisconnectReason.SIGNAL_CLOSE, false)).toMatch(/terputus/i)
    expect(getDisconnectFeedback(DisconnectReason.UNKNOWN_REASON, false)).toMatch(/terputus/i)
    expect(getDisconnectFeedback(undefined, false)).toMatch(/terputus/i)
  })
})
