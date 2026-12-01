# Design Spec: Timetable Terpisah untuk Kelas Online & Offline

**Tanggal:** 2026-12-01  
**Target:** Admin Timetable Offline (`/admin/timetable`), Admin Timetable Online (`/admin/timetable-online`), API Generate & Cron, Sidebar Admin.

## 1. Tujuan
Memisahkan manajemen Timetable dan aksi "Rilis & Broadcast Jadwal WA" antara kelas **Offline** dan kelas **Online**, sehingga saat Admin merilis/membagikan jadwal mingguan kelas Online tidak bercampur dengan jadwal Offline (dan sebaliknya).

## 2. Desain Arsitektur (Tanpa Migrasi DB, Tanpa Duplikasi Kode)
- **Model Database Existing:** Menggunakan field `Class.defaultDeliveryMode` (`DeliveryMode`: `'OFFLINE' | 'ONLINE'`, default `'OFFLINE'`) dan `Schedule.deliveryMode` yang sudah ada di `prisma/schema.prisma`.
- **Shared Server Data Loader (`lib/timetable-data.ts`):**
  - `loadTimetablePageData(deliveryMode: 'OFFLINE' | 'ONLINE')` memuat `classes` yang difilter `defaultDeliveryMode: deliveryMode`, `tutors`, `students`, `mainPrograms`, serta `dailyPiket` hanya jika `deliveryMode === 'OFFLINE'` (untuk `'ONLINE'` mengembalikan `[]`).
  - Helper murni `filterClassesByDeliveryMode(classes, deliveryMode)` untuk menyaring hasil `fetch('/api/classes')` di sisi klien secara konsisten.
- **API Endpoint:**
  1. `POST /api/admin/timetable/generate`:
     - Menerima field opsional `deliveryMode?: 'OFFLINE' | 'ONLINE'`.
     - Jika dikirim `'OFFLINE'` atau `'ONLINE'`, menambahkan filter `defaultDeliveryMode: deliveryMode` ke query `prisma.class.findMany`.
     - Jika tidak dikirim, mempertahankan perilaku backward-compatible (semua kelas).
  2. `GET /api/admin/timetable`:
     - Mendukung query opsional `?deliveryMode=OFFLINE|ONLINE`.
  3. `GET/POST /api/cron/timetable-generate`:
     - Mendukung query opsional `?deliveryMode=OFFLINE|ONLINE` dan mewarisi `c.defaultDeliveryMode` + link `/live/[scheduleId]` untuk kelas `ONLINE` (tidak lagi hardcode lokasi offline).
- **UI & Navigasi:**
  - **Sidebar Admin (`SUPER_ADMIN` & `ADMIN`):**
    - `Timetable Offline` → `/admin/timetable` (ikon `Grid3x3`)
    - `Timetable Online` → `/admin/timetable-online` (ikon `Monitor` atau `Video`)
  - **`TimetableClient` (`deliveryMode?: 'OFFLINE' | 'ONLINE'`, default `'OFFLINE'`):**
    - Saat `deliveryMode === 'ONLINE'`:
      - Menampilkan hanya kelas `ONLINE` (grid, dropdown hubungkan kelas, counter).
      - Menyembunyikan seluruh fitur Piket Harian (tombol "Kelola Staff Piket", strip piket 7 hari, dan modal piket).
      - Kelas baru/salinan yang dibuat dari Timetable Online otomatis diset `defaultDeliveryMode: 'ONLINE'`.
      - Rilis & Broadcast Jadwal mengirim `deliveryMode: 'ONLINE'`.
    - Saat `deliveryMode === 'OFFLINE'`:
      - Menampilkan hanya kelas `OFFLINE`, piket tetap tampil, dan Rilis & Broadcast mengirim `deliveryMode: 'OFFLINE'`.
  - **Halaman `/admin/timetable-online`:** `page.tsx` dan `loading.tsx` memanggil `loadTimetablePageData('ONLINE')`.
  - **Modal Sinkronisasi di `/admin/schedules`:** Menambahkan pilihan mode (`Semua Kelas` / `Khusus Offline` / `Khusus Online`) sebelum sinkronisasi.
