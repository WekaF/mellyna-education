import { AudioProcessorOptions, Track, TrackProcessor } from 'livekit-client'

/**
 * Web Audio DSP noise-reduction processor for microphone tracks.
 * Runs locally in the browser audio thread (no external cloud dependency):
 * - High-pass filter (100 Hz) strips AC/fan hum and desk rumble
 * - Low-pass filter (7500 Hz) reduces high-frequency hiss/static
 * - Dynamics compressor stabilizes vocal loudness without clipping
 */
export function createVoiceNoiseFilterProcessor(): TrackProcessor<
  Track.Kind.Audio,
  AudioProcessorOptions
> {
  let sourceNode: MediaStreamAudioSourceNode | null = null
  let highPassNode: BiquadFilterNode | null = null
  let lowPassNode: BiquadFilterNode | null = null
  let compressorNode: DynamicsCompressorNode | null = null
  let destinationNode: MediaStreamAudioDestinationNode | null = null

  const teardownGraph = () => {
    try {
      sourceNode?.disconnect()
      highPassNode?.disconnect()
      lowPassNode?.disconnect()
      compressorNode?.disconnect()
    } catch {
      // ignore disconnect errors during teardown
    }

    if (destinationNode) {
      destinationNode.stream.getTracks().forEach((t) => t.stop())
    }

    sourceNode = null
    highPassNode = null
    lowPassNode = null
    compressorNode = null
    destinationNode = null
  }

  const processor: TrackProcessor<Track.Kind.Audio, AudioProcessorOptions> = {
    name: 'mellyna-voice-noise-filter',
    processedTrack: undefined,

    async init(opts: AudioProcessorOptions) {
      teardownGraph()
      processor.processedTrack = undefined

      if (!opts?.audioContext || !opts?.track || typeof MediaStream === 'undefined') {
        return
      }

      const ctx = opts.audioContext
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {})
      }

      sourceNode = ctx.createMediaStreamSource(new MediaStream([opts.track]))

      highPassNode = ctx.createBiquadFilter()
      highPassNode.type = 'highpass'
      highPassNode.frequency.value = 100
      highPassNode.Q.value = 0.707

      lowPassNode = ctx.createBiquadFilter()
      lowPassNode.type = 'lowpass'
      lowPassNode.frequency.value = 7500
      lowPassNode.Q.value = 0.707

      compressorNode = ctx.createDynamicsCompressor()
      compressorNode.threshold.value = -28
      compressorNode.knee.value = 12
      compressorNode.ratio.value = 4
      compressorNode.attack.value = 0.003
      compressorNode.release.value = 0.25

      destinationNode = ctx.createMediaStreamDestination()

      sourceNode.connect(highPassNode)
      highPassNode.connect(lowPassNode)
      lowPassNode.connect(compressorNode)
      compressorNode.connect(destinationNode)

      processor.processedTrack = destinationNode.stream.getAudioTracks()[0]
    },

    async restart(opts: AudioProcessorOptions) {
      await processor.init(opts)
    },

    async destroy() {
      teardownGraph()
      processor.processedTrack = undefined
    },
  }

  return processor
}
