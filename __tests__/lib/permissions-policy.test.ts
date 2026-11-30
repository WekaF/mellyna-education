import { readFileSync } from 'fs'
import { join } from 'path'

// ponytail: cek teks config, bukan import next.config (withPWA berat di jest). Ganti ke import kalau securityHeaders dipindah ke modul sendiri.
describe('Permissions-Policy header', () => {
  const config = readFileSync(join(process.cwd(), 'next.config.ts'), 'utf8')

  it('allows geolocation for own origin (needed for tutor check-in)', () => {
    expect(config).toMatch(/geolocation=\(self\)/)
  })

  it('does not block geolocation for every origin', () => {
    expect(config).not.toMatch(/geolocation=\(\)/)
  })

  it('allows camera, microphone, and display-capture for own origin (needed for LiveKit online class)', () => {
    expect(config).toMatch(/camera=\(self\)/)
    expect(config).toMatch(/microphone=\(self\)/)
    expect(config).toMatch(/display-capture=\(self\)/)
  })

  it('does not block camera or microphone for every origin', () => {
    expect(config).not.toMatch(/camera=\(\)/)
    expect(config).not.toMatch(/microphone=\(\)/)
  })

  it('allows LiveKit WebSocket connections (wss://) in CSP connect-src', () => {
    expect(config).toMatch(/connect-src[^;\n]*wss:\/\//)
  })
})
