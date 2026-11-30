import { POST } from '@/app/api/schedules/[id]/excuse/route'

describe('POST /api/schedules/[id]/excuse', () => {
  it('returns 410 because parent excuse submission is disabled', async () => {
    const res = await POST()
    expect(res.status).toBe(410)
    const body = await res.json()
    expect(body.error).toContain('dinonaktifkan')
  })
})
