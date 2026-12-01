# Implementation Plan: Whiteboard & Screen Share Annotation

**Spec:** `docs/superpowers/specs/2026-12-01-whiteboard-and-screen-annotation-design.md`

## Task 1: Core Vector Board Logic, Geometry & Protocol (`lib/live-board.ts` + TDD)
1. Buat `__tests__/lib/live-board.test.ts` menguji:
   - `computeMediaFitRect(containerW, containerH, mediaW, mediaH)` untuk landscape-inside-portrait, portrait-inside-landscape, dan zero fallback
   - `compactPoints` (pembulatan 4 desimal & deduplikasi titik berdekatan)
   - `findHitItemIds` untuk pen/highlighter segment hit-test dan bounding box teks
   - `encodeBoardMessage` / `decodeBoardMessage` (validasi payload & reject pesan rusak/asing)
   - `applyBoardMessage` untuk `item-add`, `item-erase`, `board-clear`, `board-toggle`, `lock-toggle`, `sync-batch` (idempoten, respektif scope & `allowStudentDraw`)
2. Jalankan `npx jest __tests__/lib/live-board.test.ts` → verifikasi fail (Red).
3. Implementasikan `lib/live-board.ts` hingga seluruh unit test lulus (Green).

## Task 2: Komponen Kanvas & Toolbar (`AnnotationCanvas.tsx` & `BoardToolbar.tsx`)
1. Buat `components/live/BoardToolbar.tsx`:
   - Tool selector: Pena, Stabilo, Teks, Penghapus
   - 7 warna kontras + 3 ketebalan kuas
   - Aksi: Undo, Hapus Semua (`clear`), plus toggle Kunci Peserta untuk host
2. Buat `components/live/AnnotationCanvas.tsx`:
   - Render 2D Canvas dengan `devicePixelRatio` agar tajam di layar Retina/HP
   - Smoothing kurva kuadratik untuk pena & stabilo; render teks dengan background ringan agar terbaca di atas share screen
   - Live draft stream (throttled ~45ms) + committed reliable message saat pointer up
   - Mode inline `<input>` saat tool Teks diklik di kanvas
   - Mode pasif (`pointer-events-none`) saat pengguna hanya menonton tanpa mengaktifkan mode corat-coret

## Task 3: Stage Kelas Terpadu (`ClassroomStage.tsx`) & Integrasi (`LiveClassroomClient.tsx`)
1. Buat `components/live/ClassroomStage.tsx`:
   - `useTracks` memantau kamera & screen share
   - `useDataChannel('live-board-v1', ...)` mengelola state papan tulis, anotasi screen share, sinkronisasi late-joiner, dan auto-clear anotasi screen share saat share screen berhenti
   - `ResizeObserver` + video metadata listener menjaga overlay kanvas share screen tepat di atas piksel video
   - Menyediakan tombol **Papan Tulis** & **Corat-coret** bersama `ControlBar` + `Chat` + `RoomAudioRenderer`
2. Perbarui `components/live/LiveClassroomClient.tsx` untuk merender `ClassroomStage`.

## Task 4: Verifikasi Penuh
1. Jalankan seluruh test suite (`npx jest --testPathIgnorePatterns "\.claude"`).
2. Jalankan `npx tsc --noEmit`, `npx eslint` pada file terkait, dan `npm run build`.
