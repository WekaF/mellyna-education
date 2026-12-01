# Design Spec: Whiteboard & Screen Share Annotation untuk Kelas Online

**Tanggal:** 2026-12-01  
**Target:** Ruang Kelas Live (`/live/[scheduleId]`) — `components/live/LiveClassroomClient.tsx`

## 1. Tujuan
Memberikan dua alat kolaborasi visual real-time di dalam ruang kelas online Mellyna Education:
1. **Papan Tulis (Whiteboard):** Kanvas putih bersih berukuran terstandar (rasio 16:9) yang dapat dibuka/tutup untuk seluruh peserta ruangan sebagai papan tulis bersama, sementara kamera peserta tetap tampil di strip samping/bawah.
2. **Corat-coret Share Screen (Screen Share Annotation):** Lapisan kanvas transparan tepat di atas tampilan share screen aktif sehingga tutor maupun peserta dapat menulis, menandai (stabilo), mengetik catatan, atau menghapus coretan langsung di atas materi yang dibagikan.

## 2. Arsitektur Sinkronisasi Real-Time
- **Transport:** LiveKit WebRTC DataChannel melalui `useDataChannel('live-board-v1', ...)` (izin `canPublishData: true` sudah diberikan untuk seluruh peran pada `lib/livekit.ts`).
- **Representasi Data (Vector-based, bukan bitmap):**
  - Setiap coretan/tulisan disimpan sebagai objek vector dengan koordinat ternormalisasi `[0..1, 0..1]`:
    - `stroke`: id, scope (`'whiteboard' | 'screenshare'`), authorId, tool (`'pen' | 'highlighter'`), color, width, `points: Array<[number, number]>`
    - `text`: id, scope, authorId, color, fontSize, `x`, `y`, `text`
  - **Keunggulan vector + koordinat ternormalisasi:**
    1. Resolusi-independen — coretan di laptop 1080p dan di HP portrait jatuh di titik piksel yang tepat sama.
    2. Ukuran paket ringan (~0.5–2 KB per stroke) sehingga aman terhadap batas MTU/SCTP WebRTC.
    3. Penghapus (`eraser`) melakukan hit-test langsung terhadap segmen stroke atau kotak teks lalu mengirim `{ type: 'erase', scope, ids }`, sehingga menghapus goresan benar-benar menghapus objek tanpa menimpa latar share screen/putih.
- **Keselarasan Presisi Share Screen (`computeMediaFitRect`):**
  - Karena `<video>` share screen menggunakan `object-contain`, posisi dan ukuran kanvas overlay dihitung dari ukuran elemen kontainer dan dimensi intrinsik video (`videoWidth × videoHeight`) agar koordinat `[0..1]` selalu tepat di atas piksel video, bukan area letterbox hitam.
- **Late-Joiner Sync:**
  - Peserta yang baru bergabung mengirim `{ type: 'sync-request' }`; host (atau peserta dengan state terbanyak jika host tidak ada) membalas dengan `{ type: 'sync-batch', ... }` per 20 item secara terarah (`destinationIdentities`) agar ukuran paket tetap kecil.
- **Siklus Hidup Share Screen:**
  - Ketika track `ScreenShare` berhenti/berakhir, anotasi pada scope `'screenshare'` dibersihkan otomatis.

## 3. Kontrol & Peran
- **Alat Gambar:** Pena bebas, Stabilo (transparan), Teks (ketik langsung di kanvas), Penghapus (klik/geser di atas goresan/teks), Undo (hapus item terakhir milik sendiri, atau terakhir di papan untuk host), Hapus Semua (`clear`).
- **Pilihan Warna (7 warna kontras):** Hitam (`#111827`), Putih (`#FFFFFF`), Merah (`#DC2626`), Biru (`#2563EB`), Hijau (`#16A34A`), Oranye (`#EA580C`), Ungu (`#9333EA`).
- **Ketebalan Kuas:** Tipis (`2`), Sedang (`4`), Tebal (`8`).
- **Hak Akses:**
  - Host (`TUTOR`, `ADMIN`, `SUPER_ADMIN`): dapat membuka/menutup Papan Tulis untuk seluruh ruangan, mengaktifkan/menonaktifkan izin tulis peserta (`allowStudentDraw`, default `true`), serta menghapus semua coretan.
  - Peserta (`PARENT` / siswa): dapat menggambar, menulis teks, mengganti warna/ketebalan, dan menghapus goresan saat `allowStudentDraw === true`.

## 4. UI & Estetika
- Mengganti `<VideoConference />` hitam-box dengan komponen resmi `@livekit/components-react` (`LayoutContextProvider`, `GridLayout`, `CarouselLayout`, `ParticipantTile`, `VideoTrack`, `ControlBar`, `Chat`, `RoomAudioRenderer`, `ConnectionStateToast`) agar stage Papan Tulis dan overlay Share Screen terintegrasi natural.
- Toolbar mengambang rapi bergaya utilitarian tanpa gradien/dekorasi berlebihan, mendukung pointer mouse dan sentuhan jari (`touch-action: none` pada kanvas aktif).
