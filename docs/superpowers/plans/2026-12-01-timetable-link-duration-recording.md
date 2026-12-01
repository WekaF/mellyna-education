# Implementation Plan: Link Kelas, Durasi Fleksibel, & Rekam Waktu Live di Timetable

**Spec:** `docs/superpowers/specs/2026-12-01-timetable-link-duration-recording-design.md`

## Task 1: Migrasi Schema + TDD Helper, Webhook, Generate, & Live Logs API
1. Tambah `durationMinutes Int @default(60)` pada `model Class` di `prisma/schema.prisma` dan buat file migrasi SQL additive `prisma/migrations/20261201102000_add_class_duration_minutes/migration.sql`.
2. Tulis test di:
   - `__tests__/lib/timetable-utils.test.ts`: `computeEndTime` (30/45/60/90 mnt + `JAM` fallback), `formatDurationLabel`, `summarizeLiveSession`
   - Tambah test di `__tests__/api/livekit-webhook.test.ts`: host `ADMIN`/`SUPER_ADMIN` mengisi `liveStartedAt`, `room_finished` menutup log terbuka
   - `__tests__/api/admin/timetable-live-logs.test.ts`: auth guard, resolusi nama user/student, dan ringkasan durasi
3. Jalankan test → verifikasi gagal (Red), lalu implementasikan helper, webhook, dan endpoint `/api/admin/timetable/live-logs` → lulus (Green).

## Task 2: Update API Classes, Loader, & Timetable Generator
1. Update `app/api/classes/route.ts`, `app/api/classes/[id]/route.ts`, dan `lib/timetable-data.ts` untuk `durationMinutes` + ringkasan jadwal terbaru & `liveSessionLogs`.
2. Update `app/api/admin/timetable/generate/route.ts` dan `app/api/cron/timetable-generate/route.ts` memakai `computeEndTime(c.timeSlot, c.durationMinutes)`.

## Task 3: Update UI `TimetableClient.tsx`
1. Tambah dropdown `durationMinutes` di Modal Tambah/Ubah Sesi & tampilkan jam akhir dinamis di kartu grid.
2. Pada mode `ONLINE`, tampilkan link kelas terbaru + tombol Salin Link + Buka + badge ringkasan durasi live + Modal Riwayat Sesi Live (`GET /api/admin/timetable/live-logs`).

## Task 4: Verifikasi Penuh
1. `npx prisma generate` & `npx prisma migrate deploy` (lokal)
2. `npx tsc --noEmit`, `npx eslint`, `npx jest --testPathIgnorePatterns "\.claude"`, `npm run build`
