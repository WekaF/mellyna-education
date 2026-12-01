import { DisconnectReason } from 'livekit-client'

/**
 * Mengubah kode DisconnectReason LiveKit menjadi pesan ramah pengguna jika putus
 * secara tidak terduga (mengembalikan null jika peserta memang keluar sendiri).
 */
export function getDisconnectFeedback(
  reason?: DisconnectReason,
  wasManualLeave = false,
): string | null {
  if (wasManualLeave || reason === DisconnectReason.CLIENT_INITIATED) {
    return null
  }

  switch (reason) {
    case DisconnectReason.DUPLICATE_IDENTITY:
      return 'Sesi Anda terputus karena akun yang sama masuk dari tab atau perangkat lain.'
    case DisconnectReason.SERVER_SHUTDOWN:
      return 'Server kelas online sedang dimulai ulang. Silakan klik "Gabung ke Kelas" untuk masuk kembali.'
    case DisconnectReason.PARTICIPANT_REMOVED:
      return 'Anda dikeluarkan dari ruang kelas online.'
    case DisconnectReason.ROOM_DELETED:
    case DisconnectReason.ROOM_CLOSED:
      return 'Ruang kelas online telah ditutup.'
    default:
      return 'Koneksi ke ruang kelas terputus. Silakan klik "Gabung ke Kelas" untuk menyambung kembali.'
  }
}
