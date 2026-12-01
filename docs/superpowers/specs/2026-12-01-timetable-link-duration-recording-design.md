# Design Spec: Link Kelas, Pengaturan Durasi, & Rekam Waktu Live di Timetable Online

**Tanggal:** 2026-12-01  
**Target:** Schema `Class.durationMinutes`, Webhook LiveKit, Endpoint Riwayat Live, dan UI `TimetableClient` (`/admin/timetable-online`).

## 1. Masalah yang Diselesaikan
1. Di **Timetable Online**, Admin belum bisa melihat/menyalin link `/live/[scheduleId]` milik sesi yang sudah dirilis untuk kelas tersebut.
2. Durasi per sesi di Timetable masih terkunci `+60 menit`.
3. Data waktu berlangsungnya kelas (`Schedule.liveStartedAt`, `Schedule.liveEndedAt`, `LiveSessionLog.joinedAt/leftAt/durationSec`) sudah terekam di database oleh webhook LiveKit, namun belum tampil di UI Timetable Online, serta `liveStartedAt` belum terekam bila yang membuka ruang adalah `ADMIN`/`SUPER_ADMIN`.

## 2. Perubahan Skema & Backend
- **Database (`prisma/schema.prisma` + migrasi additive):**
  - `Class.durationMinutes Int @default(60)` (validasi API: integer 15–240 menit).
- **Helper (`lib/timetable-utils.ts`):**
  - `computeEndTime(slot, durationMinutes = 60)` menghitung jam selesai dinamis untuk slot `HH:MM` maupun `JAM 1`–`JAM 7`.
  - `formatDurationLabel(seconds)` memformat detik menjadi label ringkas (`45 dtk`, `6 mnt`, `1 jam 15 mnt`).
  - `summarizeLiveSession(logs, liveStartedAt, liveEndedAt)` merangkum total sesi/durasi untuk kartu Timetable.
- **API & Webhook:**
  - `POST /api/classes` & `PUT /api/classes/[id]`: menerima `durationMinutes`.
  - `POST /api/admin/timetable/generate` & `/api/cron/timetable-generate`: menghitung `endTime` memakai `computeEndTime(c.timeSlot, c.durationMinutes)`.
  - `POST /api/webhooks/livekit`: menetapkan `liveStartedAt` untuk seluruh role host (`TUTOR`, `ADMIN`, `SUPER_ADMIN`, bukan hanya `TUTOR`), serta menutup log `leftAt: null` jika tersisa saat `room_finished`.
  - `GET /api/admin/timetable/live-logs?classId=...`: mengembalikan 10 jadwal terbaru untuk kelas tersebut lengkap dengan log `LiveSessionLog` yang sudah di-resolve nama `User` & `Student`.
  - `loadTimetablePageData` & `GET /api/classes`: menyertakan 3 jadwal terbaru non-cancelled + `liveSessionLogs` ringkas agar kartu Timetable Online langsung menampilkan link terbaru dan total durasi live tanpa request tambahan.

## 3. UI Timetable Online
- **Kartu Kelas di Grid:**
  - Menampilkan jam sesuai `durationMinutes` (mis. `10:00 – 10:45 · 45 mnt`).
  - Pada mode `ONLINE`, jika ada jadwal terbaru:
    - Baris link kelas (`/live/[id]`) dengan tombol **Salin Link** dan **Buka**.
    - Ringkasan durasi live terekam (atau status `Belum live`) + tombol **Riwayat Live** untuk membuka modal detail waktu masuk, keluar, dan durasi tiap peserta & tutor.
- **Modal Tambah/Ubah Sesi:** Pilihan **Durasi Sesi** (`30`, `40`, `45`, `60`, `90`, `120` menit).
