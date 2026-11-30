import { createVoiceNoiseFilterProcessor } from '@/lib/audio-noise-filter'
import { Track } from 'livekit-client'

describe('createVoiceNoiseFilterProcessor', () => {
  const originalMediaStream = global.MediaStream

  beforeEach(() => {
    ;(global as unknown as { MediaStream: unknown }).MediaStream = jest.fn((tracks) => ({
      getTracks: () => tracks ?? [],
      getAudioTracks: () => tracks ?? [],
    }))
  })

  afterEach(() => {
    ;(global as unknown as { MediaStream: unknown }).MediaStream = originalMediaStream
  })

  function makeMockAudioContext() {
    const makeNode = (extra: Record<string, unknown> = {}) => ({
      connect: jest.fn(),
      disconnect: jest.fn(),
      ...extra,
    })

    const filters: Array<ReturnType<typeof makeNode>> = []
    const processedTrack = { id: 'processed-track', stop: jest.fn() }
    const destination = {
      stream: {
        getAudioTracks: () => [processedTrack],
        getTracks: () => [processedTrack],
      },
    }
    const source = makeNode()
    const compressor = makeNode({
      threshold: { value: 0 },
      knee: { value: 0 },
      ratio: { value: 0 },
      attack: { value: 0 },
      release: { value: 0 },
    })

    const audioContext = {
      state: 'running',
      resume: jest.fn().mockResolvedValue(undefined),
      createMediaStreamSource: jest.fn(() => source),
      createBiquadFilter: jest.fn(() => {
        const node = makeNode({ type: '', frequency: { value: 0 }, Q: { value: 0 } })
        filters.push(node)
        return node
      }),
      createDynamicsCompressor: jest.fn(() => compressor),
      createMediaStreamDestination: jest.fn(() => destination),
    }

    return { audioContext, source, filters, compressor, processedTrack }
  }

  it('wires high-pass, low-pass, and compressor nodes and outputs a processed track', async () => {
    const { audioContext, source, filters, compressor, processedTrack } = makeMockAudioContext()
    const rawTrack = { id: 'raw-mic-track', stop: jest.fn() } as unknown as MediaStreamTrack

    const processor = createVoiceNoiseFilterProcessor()
    await processor.init({
      kind: Track.Kind.Audio,
      track: rawTrack,
      audioContext: audioContext as unknown as AudioContext,
    })

    expect(filters).toHaveLength(2)
    expect(filters[0]).toMatchObject({ type: 'highpass', frequency: { value: 100 } })
    expect(filters[1]).toMatchObject({ type: 'lowpass', frequency: { value: 7500 } })
    expect(source.connect).toHaveBeenCalledWith(filters[0])
    expect(filters[0].connect).toHaveBeenCalledWith(filters[1])
    expect(filters[1].connect).toHaveBeenCalledWith(compressor)
    expect(compressor.connect).toHaveBeenCalled()
    expect(processor.processedTrack).toBe(processedTrack)

    await processor.destroy()
    expect(processedTrack.stop).toHaveBeenCalled()
    expect(rawTrack.stop).not.toHaveBeenCalled()
    expect(processor.processedTrack).toBeUndefined()
  })

  it('gracefully skips when audioContext is missing', async () => {
    const processor = createVoiceNoiseFilterProcessor()
    await processor.init({
      kind: Track.Kind.Audio,
      track: {} as MediaStreamTrack,
      audioContext: undefined as unknown as AudioContext,
    })
    expect(processor.processedTrack).toBeUndefined()
  })
})
