import type { SceneId } from '../types'

export type ChimeKind = 'focusComplete' | 'breakComplete'

interface ActiveBed {
  gain: GainNode
  stop: () => void
  binauralGain?: GainNode
}

const FADE_SECONDS = 0.65
const ZEN_PENTATONIC_HZ = [293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25]

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.min(1, Math.max(0, value))
}

function fadeParam(param: AudioParam, target: number, duration: number, ctx: AudioContext): void {
  const now = ctx.currentTime
  const safeDuration = Math.max(0.015, duration)
  const cancellable = param as AudioParam & { cancelAndHoldAtTime?: (t: number) => AudioParam }
  if (typeof cancellable.cancelAndHoldAtTime === 'function') {
    cancellable.cancelAndHoldAtTime(now)
    param.linearRampToValueAtTime(target, now + safeDuration)
  } else {
    param.cancelScheduledValues(now)
    param.setTargetAtTime(target, now, Math.max(0.01, safeDuration / 3))
  }
}

function isResumableState(state: AudioContextState): boolean {
  return state === 'suspended' || (state as string) === 'interrupted'
}

function createNoiseBuffer(
  ctx: AudioContext,
  kind: 'pink' | 'brown',
  durationSeconds = 4
): AudioBuffer {
  const sampleRate = ctx.sampleRate
  const length = Math.floor(sampleRate * durationSeconds)
  const fadeSamples = Math.min(2048, Math.floor(length * 0.05))
  const totalLength = length + fadeSamples
  const buffer = ctx.createBuffer(2, length, sampleRate)

  for (let ch = 0; ch < 2; ch++) {
    const raw = new Float32Array(totalLength)
    if (kind === 'pink') {
      let b0 = 0
      let b1 = 0
      let b2 = 0
      let b3 = 0
      let b4 = 0
      let b5 = 0
      let b6 = 0
      for (let i = 0; i < totalLength; i++) {
        const white = Math.random() * 2 - 1
        b0 = 0.99886 * b0 + white * 0.0555179
        b1 = 0.99332 * b1 + white * 0.0750759
        b2 = 0.96900 * b2 + white * 0.1538520
        b3 = 0.86650 * b3 + white * 0.3104856
        b4 = 0.55000 * b4 + white * 0.5329522
        b5 = -0.7616 * b5 - white * 0.0168980
        raw[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.08
        b6 = white * 0.115926
      }
    } else {
      let lastOut = 0
      for (let i = 0; i < totalLength; i++) {
        const white = Math.random() * 2 - 1
        lastOut = (lastOut + 0.02 * white) / 1.02
        raw[i] = lastOut * 2.2
      }
    }

    // Equal-power overlap-add wrap so sample [length - 1] joins [0] seamlessly
    const data = buffer.getChannelData(ch)
    for (let i = 0; i < length; i++) {
      data[i] = raw[i]
    }
    for (let i = 0; i < fadeSamples; i++) {
      const theta = (i / fadeSamples) * (Math.PI * 0.5)
      data[i] = raw[i] * Math.sin(theta) + raw[length + i] * Math.cos(theta)
    }
  }

  return buffer
}

export class SoundEngine {
  private ctx: AudioContext | null = null
  private masterGain: GainNode | null = null
  private bedBus: GainNode | null = null
  private analyser: AnalyserNode | null = null
  private analyserData: Uint8Array<ArrayBuffer> | null = null

  private pinkBuffer: AudioBuffer | null = null
  private brownBuffer: AudioBuffer | null = null

  private activeBed: ActiveBed | null = null
  private currentScene: SceneId = 'cosmos'
  private volume = 0.45
  private enabled = false
  private binauralEnabled = false
  private smoothedEnergy = 0
  private hasUserGesture = false
  private disposed = false
  private lifecycleId = 0
  private readonly pendingTimers = new Set<number>()

  private scheduleTimeout(callback: () => void, delayMs: number): number {
    const id = window.setTimeout(() => {
      this.pendingTimers.delete(id)
      callback()
    }, delayMs)
    this.pendingTimers.add(id)
    return id
  }

  private clearTimer(id: number): void {
    window.clearTimeout(id)
    this.pendingTimers.delete(id)
  }

  private clearPendingTimers(): void {
    for (const id of this.pendingTimers) {
      window.clearTimeout(id)
    }
    this.pendingTimers.clear()
  }

  private ensureContext(): AudioContext | null {
    if (this.disposed || typeof window === 'undefined') return null
    if (this.ctx) return this.ctx
    if (!this.hasUserGesture) return null

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return null

    let ctx: AudioContext
    try {
      ctx = new AudioCtx()
    } catch {
      return null
    }
    const masterGain = ctx.createGain()
    const bedBus = ctx.createGain()
    const analyser = ctx.createAnalyser()

    analyser.fftSize = 256
    analyser.smoothingTimeConstant = 0.82

    masterGain.gain.setValueAtTime(this.enabled ? this.volume : 0, ctx.currentTime)
    bedBus.gain.setValueAtTime(1, ctx.currentTime)

    bedBus.connect(masterGain)
    masterGain.connect(analyser)
    analyser.connect(ctx.destination)

    this.ctx = ctx
    this.masterGain = masterGain
    this.bedBus = bedBus
    this.analyser = analyser
    this.analyserData = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount))

    return ctx
  }

  private ensureNoiseBuffers(ctx: AudioContext): void {
    if (!this.pinkBuffer) {
      this.pinkBuffer = createNoiseBuffer(ctx, 'pink', 5)
    }
    if (!this.brownBuffer) {
      this.brownBuffer = createNoiseBuffer(ctx, 'brown', 5)
    }
  }

  public async unlock(): Promise<void> {
    if (this.disposed) return
    const cycle = this.lifecycleId
    this.hasUserGesture = true
    const ctx = this.ensureContext()
    if (!ctx) return

    if (isResumableState(ctx.state)) {
      try {
        await ctx.resume()
      } catch {
        return
      }
    }

    if (this.disposed || this.lifecycleId !== cycle || this.ctx !== ctx || ctx.state === 'closed') {
      return
    }

    if (this.enabled) {
      this.syncEnabledState()
    }
  }

  public setScene(scene: SceneId): void {
    if (this.disposed) return
    if (this.currentScene === scene && this.activeBed) return
    this.currentScene = scene
    if (this.enabled && this.ctx && this.ctx.state === 'running') {
      this.ensureNoiseBuffers(this.ctx)
      this.startSceneBed(scene)
    }
  }

  public setVolume(volume: number): void {
    this.volume = clamp01(volume)
    if (!this.ctx || !this.masterGain) return
    if (this.enabled) {
      fadeParam(this.masterGain.gain, this.volume, 0.2, this.ctx)
    }
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled
    if (this.disposed) return

    if (enabled) {
      const cycle = this.lifecycleId
      const ctx = this.ensureContext()
      if (!ctx) return
      if (isResumableState(ctx.state)) {
        void ctx
          .resume()
          .then(() => {
            if (
              !this.disposed &&
              this.lifecycleId === cycle &&
              this.ctx === ctx &&
              ctx.state !== 'closed' &&
              this.enabled
            ) {
              this.syncEnabledState()
            }
          })
          .catch(() => {})
      } else {
        this.syncEnabledState()
      }
    } else {
      if (this.ctx && this.masterGain) {
        fadeParam(this.masterGain.gain, 0, 0.35, this.ctx)
      }
      this.stopActiveBed(0.4)
    }
  }

  private syncEnabledState(): void {
    if (!this.ctx || !this.masterGain || !this.enabled || this.disposed) return
    if (this.currentScene !== 'cosmos') {
      this.ensureNoiseBuffers(this.ctx)
    }
    if (!this.activeBed) {
      this.startSceneBed(this.currentScene)
    }
    fadeParam(this.masterGain.gain, this.volume, 0.45, this.ctx)
  }

  public setBinaural(enabled: boolean): void {
    this.binauralEnabled = enabled
    if (!this.ctx || !this.activeBed?.binauralGain) return
    fadeParam(this.activeBed.binauralGain.gain, enabled ? 0.055 : 0, 0.5, this.ctx)
  }

  public playChime(kind: ChimeKind): void {
    if (this.disposed || this.volume <= 0.001) return
    const cycle = this.lifecycleId
    const ctx = this.ensureContext()
    if (!ctx) return

    const trigger = () => {
      if (this.disposed || this.lifecycleId !== cycle || this.ctx !== ctx || ctx.state === 'closed') {
        return
      }
      const now = ctx.currentTime
      const chimeGain = ctx.createGain()
      const level = this.volume * 0.32
      chimeGain.gain.setValueAtTime(level, now)
      chimeGain.connect(ctx.destination)

      const freqs =
        kind === 'focusComplete'
          ? [528, 660, 792, 1056]
          : [396, 495, 594, 792]

      const nodes: AudioNode[] = [chimeGain]

      freqs.forEach((freq, index) => {
        const osc = ctx.createOscillator()
        const partialGain = ctx.createGain()
        osc.type = index === 0 ? 'sine' : 'triangle'
        osc.frequency.setValueAtTime(freq, now)
        osc.detune.setValueAtTime((index % 2 === 0 ? 1 : -1) * 2.5, now)

        const startOffset = index * 0.09
        const amp = 0.36 / (index + 1)
        const tail = kind === 'focusComplete' ? 3.4 : 2.6

        partialGain.gain.setValueAtTime(0.0001, now)
        partialGain.gain.setValueAtTime(0.0001, now + startOffset)
        partialGain.gain.linearRampToValueAtTime(amp, now + startOffset + 0.035)
        partialGain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + tail)

        osc.connect(partialGain)
        partialGain.connect(chimeGain)

        osc.start(now + startOffset)
        osc.stop(now + startOffset + tail + 0.08)
        nodes.push(osc, partialGain)
      })

      this.scheduleTimeout(() => {
        nodes.forEach((node) => {
          try {
            node.disconnect()
          } catch {
            // ignore already disconnected
          }
        })
      }, 4200)
    }

    if (isResumableState(ctx.state)) {
      void ctx.resume().then(trigger).catch(() => {})
    } else {
      trigger()
    }
  }

  public getEnergy(): number {
    if (
      this.disposed ||
      !this.enabled ||
      this.volume <= 0.001 ||
      !this.ctx ||
      this.ctx.state !== 'running' ||
      !this.analyser ||
      !this.analyserData
    ) {
      this.smoothedEnergy *= 0.85
      if (this.smoothedEnergy < 0.005) this.smoothedEnergy = 0
      return this.smoothedEnergy
    }

    this.analyser.getByteTimeDomainData(this.analyserData)
    let sumSq = 0
    for (let i = 0; i < this.analyserData.length; i++) {
      const sample = (this.analyserData[i] - 128) / 128
      sumSq += sample * sample
    }
    const rms = Math.sqrt(sumSq / this.analyserData.length)
    const normalized = clamp01(rms * 4.2)
    this.smoothedEnergy = this.smoothedEnergy * 0.86 + normalized * 0.14
    return this.smoothedEnergy
  }

  private stopActiveBed(fadeDuration = FADE_SECONDS): void {
    const bed = this.activeBed
    if (!bed || !this.ctx) return
    this.activeBed = null

    fadeParam(bed.gain.gain, 0, fadeDuration, this.ctx)
    const stopDelayMs = Math.round((fadeDuration + 0.08) * 1000)
    this.scheduleTimeout(() => {
      bed.stop()
    }, stopDelayMs)
  }

  private startSceneBed(scene: SceneId): void {
    const ctx = this.ctx
    const bedBus = this.bedBus
    if (!ctx || !bedBus || this.disposed) return

    this.stopActiveBed(FADE_SECONDS)

    const bedGain = ctx.createGain()
    const now = ctx.currentTime
    bedGain.gain.setValueAtTime(0, now)
    bedGain.connect(bedBus)

    let bed: ActiveBed
    switch (scene) {
      case 'cosmos':
        bed = this.buildCosmosBed(ctx, bedGain)
        break
      case 'airplane':
        bed = this.buildAirplaneBed(ctx, bedGain)
        break
      case 'sanctuary':
        bed = this.buildSanctuaryBed(ctx, bedGain)
        break
      case 'zen':
        bed = this.buildZenBed(ctx, bedGain)
        break
    }

    this.activeBed = bed
    fadeParam(bedGain.gain, 1, FADE_SECONDS, ctx)
  }

  private buildCosmosBed(ctx: AudioContext, bedGain: GainNode): ActiveBed {
    const now = ctx.currentTime
    const filter = ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.setValueAtTime(280, now)
    filter.Q.setValueAtTime(0.8, now)

    const lfo = ctx.createOscillator()
    const lfoGain = ctx.createGain()
    lfo.type = 'sine'
    lfo.frequency.setValueAtTime(0.055, now)
    lfoGain.gain.setValueAtTime(90, now)
    lfo.connect(lfoGain)
    lfoGain.connect(filter.frequency)

    const droneSpecs: Array<{ freq: number; type: OscillatorType; gain: number; detune: number }> = [
      { freq: 65, type: 'sine', gain: 0.24, detune: 0 },
      { freq: 98, type: 'triangle', gain: 0.11, detune: -3 },
      { freq: 196, type: 'sine', gain: 0.06, detune: 4 },
    ]

    const oscs: OscillatorNode[] = [lfo]
    const nodes: AudioNode[] = [filter, lfo, lfoGain]

    for (const spec of droneSpecs) {
      const osc = ctx.createOscillator()
      const g = ctx.createGain()
      osc.type = spec.type
      osc.frequency.setValueAtTime(spec.freq, now)
      osc.detune.setValueAtTime(spec.detune, now)
      g.gain.setValueAtTime(spec.gain, now)
      osc.connect(g)
      g.connect(filter)
      osc.start(now)
      oscs.push(osc)
      nodes.push(osc, g)
    }

    filter.connect(bedGain)
    lfo.start(now)

    // Optional 200L / 210R binaural alpha layer
    const binauralGain = ctx.createGain()
    binauralGain.gain.setValueAtTime(this.binauralEnabled ? 0.055 : 0, now)
    binauralGain.connect(bedGain)

    const oscL = ctx.createOscillator()
    const panL = ctx.createStereoPanner()
    oscL.type = 'sine'
    oscL.frequency.setValueAtTime(200, now)
    panL.pan.setValueAtTime(-1, now)
    oscL.connect(panL)
    panL.connect(binauralGain)

    const oscR = ctx.createOscillator()
    const panR = ctx.createStereoPanner()
    oscR.type = 'sine'
    oscR.frequency.setValueAtTime(210, now)
    panR.pan.setValueAtTime(1, now)
    oscR.connect(panR)
    panR.connect(binauralGain)

    oscL.start(now)
    oscR.start(now)
    oscs.push(oscL, oscR)
    nodes.push(binauralGain, oscL, panL, oscR, panR, bedGain)

    return {
      gain: bedGain,
      binauralGain,
      stop: () => {
        for (const osc of oscs) {
          try {
            osc.stop()
          } catch {
            // ignore
          }
        }
        for (const node of nodes) {
          try {
            node.disconnect()
          } catch {
            // ignore
          }
        }
      },
    }
  }

  private buildAirplaneBed(ctx: AudioContext, bedGain: GainNode): ActiveBed {
    const now = ctx.currentTime
    const nodes: AudioNode[] = [bedGain]
    const stoppables: Array<AudioScheduledSourceNode> = []

    if (this.brownBuffer) {
      const brownSrc = ctx.createBufferSource()
      brownSrc.buffer = this.brownBuffer
      brownSrc.loop = true

      const lowpass = ctx.createBiquadFilter()
      lowpass.type = 'lowpass'
      lowpass.frequency.setValueAtTime(165, now)

      const brownGain = ctx.createGain()
      brownGain.gain.setValueAtTime(0.42, now)

      brownSrc.connect(lowpass)
      lowpass.connect(brownGain)
      brownGain.connect(bedGain)
      brownSrc.start(now)
      stoppables.push(brownSrc)
      nodes.push(brownSrc, lowpass, brownGain)
    }

    if (this.pinkBuffer) {
      const pinkSrc = ctx.createBufferSource()
      pinkSrc.buffer = this.pinkBuffer
      pinkSrc.loop = true

      const lowpass = ctx.createBiquadFilter()
      lowpass.type = 'lowpass'
      lowpass.frequency.setValueAtTime(460, now)

      const pinkGain = ctx.createGain()
      pinkGain.gain.setValueAtTime(0.2, now)

      pinkSrc.connect(lowpass)
      lowpass.connect(pinkGain)
      pinkGain.connect(bedGain)
      pinkSrc.start(now)
      stoppables.push(pinkSrc)
      nodes.push(pinkSrc, lowpass, pinkGain)
    }

    // Soft ~110Hz cabin turbine hum
    const turbineFilter = ctx.createBiquadFilter()
    turbineFilter.type = 'lowpass'
    turbineFilter.frequency.setValueAtTime(240, now)

    const osc110 = ctx.createOscillator()
    const g110 = ctx.createGain()
    osc110.type = 'sine'
    osc110.frequency.setValueAtTime(110, now)
    g110.gain.setValueAtTime(0.065, now)
    osc110.connect(g110)
    g110.connect(turbineFilter)

    const osc220 = ctx.createOscillator()
    const g220 = ctx.createGain()
    osc220.type = 'triangle'
    osc220.frequency.setValueAtTime(220, now)
    g220.gain.setValueAtTime(0.014, now)
    osc220.connect(g220)
    g220.connect(turbineFilter)

    turbineFilter.connect(bedGain)
    osc110.start(now)
    osc220.start(now)
    stoppables.push(osc110, osc220)
    nodes.push(turbineFilter, osc110, g110, osc220, g220)

    return {
      gain: bedGain,
      stop: () => {
        for (const src of stoppables) {
          try {
            src.stop()
          } catch {
            // ignore
          }
        }
        for (const node of nodes) {
          try {
            node.disconnect()
          } catch {
            // ignore
          }
        }
      },
    }
  }

  private buildSanctuaryBed(ctx: AudioContext, bedGain: GainNode): ActiveBed {
    const now = ctx.currentTime
    const nodes: AudioNode[] = [bedGain]
    const stoppables: Array<AudioScheduledSourceNode> = []
    let active = true
    let dropletTimer: number | null = null

    // Rain-on-glass filtered pink noise
    if (this.pinkBuffer) {
      const rainSrc = ctx.createBufferSource()
      rainSrc.buffer = this.pinkBuffer
      rainSrc.loop = true

      const hp = ctx.createBiquadFilter()
      hp.type = 'highpass'
      hp.frequency.setValueAtTime(520, now)

      const lp = ctx.createBiquadFilter()
      lp.type = 'lowpass'
      lp.frequency.setValueAtTime(3400, now)

      const rainGain = ctx.createGain()
      rainGain.gain.setValueAtTime(0.32, now)

      rainSrc.connect(hp)
      hp.connect(lp)
      lp.connect(rainGain)
      rainGain.connect(bedGain)
      rainSrc.start(now)
      stoppables.push(rainSrc)
      nodes.push(rainSrc, hp, lp, rainGain)
    }

    // Warm low rumble behind cabin glass
    if (this.brownBuffer) {
      const rumbleSrc = ctx.createBufferSource()
      rumbleSrc.buffer = this.brownBuffer
      rumbleSrc.loop = true

      const lp = ctx.createBiquadFilter()
      lp.type = 'lowpass'
      lp.frequency.setValueAtTime(115, now)

      const rumbleGain = ctx.createGain()
      rumbleGain.gain.setValueAtTime(0.28, now)

      rumbleSrc.connect(lp)
      lp.connect(rumbleGain)
      rumbleGain.connect(bedGain)
      rumbleSrc.start(now)
      stoppables.push(rumbleSrc)
      nodes.push(rumbleSrc, lp, rumbleGain)
    }

    // Sparse procedural glass droplets
    const scheduleDroplet = () => {
      if (!active || this.disposed) return
      if (this.enabled && ctx.state === 'running') {
        const t = ctx.currentTime
        const dropOsc = ctx.createOscillator()
        const dropFilter = ctx.createBiquadFilter()
        const dropGain = ctx.createGain()
        const pan = ctx.createStereoPanner()

        const baseFreq = 950 + Math.random() * 1650
        dropOsc.type = 'sine'
        dropOsc.frequency.setValueAtTime(baseFreq, t)
        dropOsc.frequency.exponentialRampToValueAtTime(baseFreq * 1.45, t + 0.032)

        dropFilter.type = 'bandpass'
        dropFilter.frequency.setValueAtTime(baseFreq * 1.2, t)
        dropFilter.Q.setValueAtTime(3.2, t)

        const amp = 0.012 + Math.random() * 0.02
        dropGain.gain.setValueAtTime(0.0001, t)
        dropGain.gain.linearRampToValueAtTime(amp, t + 0.006)
        dropGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.055)

        pan.pan.setValueAtTime((Math.random() * 2 - 1) * 0.8, t)

        dropOsc.connect(dropFilter)
        dropFilter.connect(dropGain)
        dropGain.connect(pan)
        pan.connect(bedGain)

        dropOsc.start(t)
        dropOsc.stop(t + 0.07)

        this.scheduleTimeout(() => {
          [dropOsc, dropFilter, dropGain, pan].forEach((n) => {
            try {
              n.disconnect()
            } catch {
              // ignore
            }
          })
        }, 140)
      }
      dropletTimer = this.scheduleTimeout(scheduleDroplet, 120 + Math.random() * 420)
    }

    dropletTimer = this.scheduleTimeout(scheduleDroplet, 240)

    return {
      gain: bedGain,
      stop: () => {
        active = false
        if (dropletTimer !== null) {
          this.clearTimer(dropletTimer)
        }
        for (const src of stoppables) {
          try {
            src.stop()
          } catch {
            // ignore
          }
        }
        for (const node of nodes) {
          try {
            node.disconnect()
          } catch {
            // ignore
          }
        }
      },
    }
  }

  private buildZenBed(ctx: AudioContext, bedGain: GainNode): ActiveBed {
    const now = ctx.currentTime
    const nodes: AudioNode[] = [bedGain]
    const stoppables: Array<AudioScheduledSourceNode> = []
    let active = true
    let bellTimer: number | null = null

    if (this.pinkBuffer) {
      const windSrc = ctx.createBufferSource()
      windSrc.buffer = this.pinkBuffer
      windSrc.loop = true

      const sweepFilter = ctx.createBiquadFilter()
      sweepFilter.type = 'bandpass'
      sweepFilter.frequency.setValueAtTime(420, now)
      sweepFilter.Q.setValueAtTime(1.15, now)

      const lfo = ctx.createOscillator()
      const lfoGain = ctx.createGain()
      lfo.type = 'sine'
      lfo.frequency.setValueAtTime(0.068, now)
      lfoGain.gain.setValueAtTime(210, now)
      lfo.connect(lfoGain)
      lfoGain.connect(sweepFilter.frequency)

      const windGain = ctx.createGain()
      windGain.gain.setValueAtTime(0.24, now)

      windSrc.connect(sweepFilter)
      sweepFilter.connect(windGain)
      windGain.connect(bedGain)

      windSrc.start(now)
      lfo.start(now)
      stoppables.push(windSrc, lfo)
      nodes.push(windSrc, sweepFilter, lfo, lfoGain, windGain)
    }

    if (this.brownBuffer) {
      const airSrc = ctx.createBufferSource()
      airSrc.buffer = this.brownBuffer
      airSrc.loop = true

      const lp = ctx.createBiquadFilter()
      lp.type = 'lowpass'
      lp.frequency.setValueAtTime(140, now)

      const airGain = ctx.createGain()
      airGain.gain.setValueAtTime(0.14, now)

      airSrc.connect(lp)
      lp.connect(airGain)
      airGain.connect(bedGain)
      airSrc.start(now)
      stoppables.push(airSrc)
      nodes.push(airSrc, lp, airGain)
    }

    // Sparse pentatonic harmonic bell tones
    const scheduleBell = () => {
      if (!active || this.disposed) return
      if (this.enabled && ctx.state === 'running') {
        const t = ctx.currentTime
        const freq = ZEN_PENTATONIC_HZ[Math.floor(Math.random() * ZEN_PENTATONIC_HZ.length)]

        const osc1 = ctx.createOscillator()
        const osc2 = ctx.createOscillator()
        const g1 = ctx.createGain()
        const g2 = ctx.createGain()
        const pan = ctx.createStereoPanner()

        osc1.type = 'sine'
        osc1.frequency.setValueAtTime(freq, t)
        osc2.type = 'sine'
        osc2.frequency.setValueAtTime(freq * 2, t)

        g1.gain.setValueAtTime(0.0001, t)
        g1.gain.linearRampToValueAtTime(0.045, t + 0.03)
        g1.gain.exponentialRampToValueAtTime(0.0001, t + 2.8)

        g2.gain.setValueAtTime(0.0001, t)
        g2.gain.linearRampToValueAtTime(0.014, t + 0.02)
        g2.gain.exponentialRampToValueAtTime(0.0001, t + 1.5)

        pan.pan.setValueAtTime((Math.random() * 2 - 1) * 0.5, t)

        osc1.connect(g1)
        osc2.connect(g2)
        g1.connect(pan)
        g2.connect(pan)
        pan.connect(bedGain)

        osc1.start(t)
        osc2.start(t)
        osc1.stop(t + 2.9)
        osc2.stop(t + 1.6)

        this.scheduleTimeout(() => {
          [osc1, osc2, g1, g2, pan].forEach((n) => {
            try {
              n.disconnect()
            } catch {
              // ignore
            }
          })
        }, 3100)
      }
      bellTimer = this.scheduleTimeout(scheduleBell, 4200 + Math.random() * 4800)
    }

    bellTimer = this.scheduleTimeout(scheduleBell, 1800)

    return {
      gain: bedGain,
      stop: () => {
        active = false
        if (bellTimer !== null) {
          this.clearTimer(bellTimer)
        }
        for (const src of stoppables) {
          try {
            src.stop()
          } catch {
            // ignore
          }
        }
        for (const node of nodes) {
          try {
            node.disconnect()
          } catch {
            // ignore
          }
        }
      },
    }
  }

  // React StrictMode mounts, disposes, then remounts the same instance in dev.
  public activate(): void {
    this.disposed = false
    this.lifecycleId += 1
  }

  public dispose(): void {
    this.disposed = true
    this.lifecycleId += 1
    this.clearPendingTimers()
    if (this.activeBed) {
      this.activeBed.stop()
      this.activeBed = null
    }
    if (this.ctx) {
      const ctx = this.ctx
      this.ctx = null
      void ctx.close().catch(() => {})
    }
    this.masterGain = null
    this.bedBus = null
    this.analyser = null
    this.analyserData = null
    this.pinkBuffer = null
    this.brownBuffer = null
    this.hasUserGesture = false
    this.smoothedEnergy = 0
  }
}
