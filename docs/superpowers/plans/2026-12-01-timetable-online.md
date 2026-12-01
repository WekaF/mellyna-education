# Implementation Plan: Timetable Terpisah Kelas Online

**Spec:** `docs/superpowers/specs/2026-12-01-timetable-online-design.md`

## Task 1: TDD Backend Filter & Loader (`lib/timetable-data.ts`, `generate/route.ts`, `cron/timetable-generate/route.ts`)
1. Buat `__tests__/api/admin/timetable-generate-delivery-mode.test.ts` menguji:
   - `POST /api/admin/timetable/generate` memfilter `defaultDeliveryMode: 'ONLINE'` saat body mengirim `{ deliveryMode: 'ONLINE' }`
   - Memfilter `defaultDeliveryMode: 'OFFLINE'` saat body mengirim `{ deliveryMode: 'OFFLINE' }`
   - Tidak menambahkan filter `defaultDeliveryMode` saat `deliveryMode` tidak dikirim (backward-compat)
   - `filterClassesByDeliveryMode` menyaring daftar kelas dengan fallback `'OFFLINE'`
   - `cron/timetable-generate` membuat jadwal `ONLINE` dengan link `/live/[id]` dan mendukung filter `?deliveryMode=ONLINE`
2. Jalankan test → verifikasi gagal (Red).
3. Implementasikan `lib/timetable-data.ts`, update `app/api/admin/timetable/route.ts`, `app/api/admin/timetable/generate/route.ts`, dan `app/api/cron/timetable-generate/route.ts` → verifikasi lulus (Green).

## Task 2: UI Timetable Online, Timetable Offline, Sidebar & Schedules Modal
1. Update `app/(dashboard)/admin/timetable/TimetableClient.tsx` agar mendukung prop `deliveryMode?: 'OFFLINE' | 'ONLINE'`:
   - Filter `classes` lewat `filterClassesByDeliveryMode`
   - Kirim `defaultDeliveryMode: deliveryMode` saat buat/copy kelas
   - Kirim `deliveryMode` saat generate mingguan
   - Sembunyikan semua UI Piket saat `deliveryMode === 'ONLINE'`
2. Update `app/(dashboard)/admin/timetable/page.tsx` untuk memakai `loadTimetablePageData('OFFLINE')`.
3. Buat `app/(dashboard)/admin/timetable-online/page.tsx` dan `loading.tsx` memakai `loadTimetablePageData('ONLINE')`.
4. Tambahkan menu `Timetable Offline` (`/admin/timetable`) dan `Timetable Online` (`/admin/timetable-online`) di `components/dashboard/sidebar.tsx` untuk `SUPER_ADMIN` dan `ADMIN`.
5. Tambahkan filter `deliveryMode` opsional pada modal Ambil Jadwal dari Timetable di `app/(dashboard)/admin/schedules/SchedulesClient.tsx`.

## Task 3: Verifikasi Lengkap
1. Jalankan `npx tsc --noEmit`
2. Jalankan `npx eslint` pada seluruh file yang diubah/dibuat
3. Jalankan `npx jest --testPathIgnorePatterns "\.claude"`
4. Jalankan `npm run build`
