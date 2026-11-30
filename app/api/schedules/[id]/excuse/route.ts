import { NextResponse } from 'next/server'

// Pengajuan izin oleh orang tua dinonaktifkan agar orang tua tidak request ganti jadwal lewat portal.
export async function POST() {
  return NextResponse.json(
    { error: 'Fitur pengajuan izin oleh orang tua dinonaktifkan.' },
    { status: 410 }
  )
}
