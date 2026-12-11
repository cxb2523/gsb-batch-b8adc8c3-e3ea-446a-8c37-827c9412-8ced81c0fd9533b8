import * as Tone from 'tone'

export default {
  name: 'Noise',

  data: () => ({
    mainPlayLoading: true,
    isTimerValid: false,
    selectedProfile: {},
    profileItems: [],
    profileDialog: false,
    profileName: '',
    isProfileValid: false,
    profileMoreDialog: false,
    importDialog: false,
    isImportValid: false,
    exportDialog: false,
    importedProfile: null,
    importedProfileName: '',
    exportedProfile: {},
    infoSnackbar: false,
    infoSnackbarText: '',
    playDisabled: false,
    isTimerEnabled: false,
    hours: 0,
    minutes: 0,
    seconds: 30,
    duration: 30,
    timeRemaining: 0,
    noiseColor: 'pink',
    noiseColorItems: ['pink', 'white', 'brown'],
    volume: -10,
    isFilterEnabled: false,
    filterCutoff: 1000,
    filterType: 'lowpass',
    filterTypeItems: ['lowpass', 'highpass', 'bandpass', 'lowshelf', 'highshelf', 'notch', 'allpass', 'peaking'],
    isLFOFilterCutoffEnabled: false,
    lfoFilterCutoffFrequency: 0.5,
    lfoFilterCutoffMin: 0,
    lfoFilterCutoffMax: 5000,
    lfoFilterCutoffRange: [100, 5000],
    isTremoloEnabled: false,
    tremoloFrequency: 0.5,
    tremoloDepth: 0.5,
    isReverbEnabled: false,
    allSamples: [],
    loadedSamples: [],
    selectedSample: null,
    uploadSampleDialog: false,
    addSampleDialog: false,
    checkedSamples: [],
    sampleName: '',
    isSampleUploadValid: false,
    canUpload: false,
    editSampleDialog: false,
    previewSampleLoopPointsEnabled: false,
    previewSampleLoopStart: 0,
    previewSampleLoopEnd: 0,
    previewSampleFadeIn: 0,
    previewSamplePlaying: false,
    selectedPreviewSample: {},
    previewSampleItems: [],
    isEditSampleValid: false,
    previewSampleButtonText: 'Preview Sample',
    previewSampleLoading: true,
    previewSampleLength: 0,
    startRecordingDialog: false,
    recordingDialog: false,
    recordingTimeElapsed: 0,
    recordedProfile: {},
    recordingFileName: '',
    isRecordingValid: false,
    // 'idle' | 'starting' | 'active' | 'finishing'
    recordingPhase: 'idle',
    unsavedWork: false,
    saveProfileText: 'Save Profile',
    unwatch: null,
    confirmSwitchProfileDialog: false,
    activeProfile: {},
    isSporadicValid: false,
    errorSnackbar: false,
    errorSnackbarText: '',
    rules: {
      lt (n) {
        return value => (!isNaN(parseInt(value, 10)) && value < n) || 'Must be less than ' + n
      },
      gt (n) {
        return value => (!isNaN(parseInt(value, 10)) && value > n) || 'Must be greater than ' + n
      },
      required () {
        return value => !!value || 'Required'
      }
    }
  }),
  computed: {
    unloadedSamples: function () {
      const samples = []
      this.allSamples.forEach(s1 => {
        const result = this.loadedSamples.find(s2 => s2.id === s1.id)
        if (!result) {
          samples.push(s1)
        }
      })
      return samples
    },
    changeableSettings: function () {
      const settings = [
        this.isTimerEnabled,
        this.hours,
        this.minutes,
        this.seconds,
        this.volume,
        this.noiseColor,
        this.isFilterEnabled,
        this.filterType,
        this.filterCutoff,
        this.isLFOFilterCutoffEnabled,
        this.lfoFilterCutoffFrequency,
        this.lfoFilterCutoffRange,
        this.isTremoloEnabled,
        this.tremoloDepth,
        this.tremoloFrequency,
        this.isTimerEnabled,
        this.loadedSamples
      ]

      this.loadedSamples.forEach(s => {
        settings.push(s.volume)
        settings.push(s.reverbEnabled)
        settings.push(s.reverbPreDelay)
        settings.push(s.reverbDecay)
        settings.push(s.reverbWet)
        settings.push(s.playbackMode)
        settings.push(s.sporadicMin)
        settings.push(s.sporadicMax)
      })

      return settings
    }
  },
  watch: {
    // The start dialog can be dismissed (Close button, ESC, overlay) while the
    // recording run is still initializing over HTTP. That dismissal cancels the
    // pending run so it cannot pop up the recording dialog and start audio later.
    startRecordingDialog (open) {
      if (!open && this.recordingPhase === 'starting' && !this.recordingDialog) {
        this.recordingRunId += 1
        this.recordingPhase = 'idle'
        this.sceneSnapshot = null
      }
    }
  },
  created () {
    // Long-lived sample bank. Individual Player nodes are re-routed and
    // reconfigured on every playback/recording session.
    this.players = new Tone.Players()
    this.samplePreviewPlayer = new Tone.Player().toDestination()
    this.samplePreviewPlayer.loop = true

    // Non-reactive runtime state (Tone nodes must never be made reactive).
    this.audioSession = null
    this.sessionSeq = 0
    this.recordingRunId = 0
    this.recordingFinishPromise = null
    this.sceneSnapshot = null
    this.recordingInterval = null
    this.transportInterval = null
    this.timeRemainingInterval = null

    this.populateProfileItems(0)
    this.populatePreviewSampleItems()
    this.getSamples()
    this.getCurrentUser()
  },
  beforeDestroy () {
    this.teardownAllAudio()
  },
  methods: {
    // -------------------------------------------------------------------------
    // Scene state snapshots / application
    // -------------------------------------------------------------------------
    captureScene () {
      return {
        isTimerEnabled: this.isTimerEnabled,
        hours: this.hours,
        minutes: this.minutes,
        seconds: this.seconds,
        duration: this.duration,
        volume: this.volume,
        noiseColor: this.noiseColor,
        isFilterEnabled: this.isFilterEnabled,
        filterType: this.filterType,
        filterCutoff: this.filterCutoff,
        isLFOFilterCutoffEnabled: this.isLFOFilterCutoffEnabled,
        lfoFilterCutoffFrequency: this.lfoFilterCutoffFrequency,
        lfoFilterCutoffRange: [this.lfoFilterCutoffRange[0], this.lfoFilterCutoffRange[1]],
        isTremoloEnabled: this.isTremoloEnabled,
        tremoloFrequency: this.tremoloFrequency,
        tremoloDepth: this.tremoloDepth,
        samples: this.loadedSamples.map(s => Object.assign({}, s))
      }
    },
    sceneFromProfile (profile) {
      return {
        isTimerEnabled: profile.isTimerEnabled,
        // The profile only persists the total duration; the h/m/s fields are
        // page-local inputs, so keep the current ones.
        hours: this.hours,
        minutes: this.minutes,
        seconds: this.seconds,
        duration: profile.duration,
        volume: profile.volume,
        noiseColor: profile.noiseColor,
        isFilterEnabled: profile.isFilterEnabled,
        filterType: profile.filterType,
        filterCutoff: profile.filterCutoff,
        isLFOFilterCutoffEnabled: profile.isLFOFilterCutoffEnabled,
        lfoFilterCutoffFrequency: profile.lfoFilterCutoffFrequency,
        lfoFilterCutoffRange: [profile.lfoFilterCutoffLow, profile.lfoFilterCutoffHigh],
        isTremoloEnabled: profile.isTremoloEnabled,
        tremoloFrequency: profile.tremoloFrequency,
        tremoloDepth: profile.tremoloDepth,
        samples: (profile.samples || []).map(s => Object.assign({}, s))
      }
    },
    applyScene (scene, profile) {
      // Re-create the change watcher around the programmatic assignment so the
      // bulk restore does not immediately flag the scene as unsaved work.
      if (this.unwatch) {
        this.unwatch()
        this.unwatch = null
      }

      this.isTimerEnabled = !!scene.isTimerEnabled
      if (scene.hours !== undefined) this.hours = scene.hours
      if (scene.minutes !== undefined) this.minutes = scene.minutes
      if (scene.seconds !== undefined) this.seconds = scene.seconds
      this.duration = scene.duration
      this.volume = scene.volume
      this.noiseColor = scene.noiseColor
      this.isFilterEnabled = !!scene.isFilterEnabled
      this.filterType = scene.filterType
      this.filterCutoff = scene.filterCutoff
      this.isLFOFilterCutoffEnabled = !!scene.isLFOFilterCutoffEnabled
      this.lfoFilterCutoffFrequency = scene.lfoFilterCutoffFrequency
      this.lfoFilterCutoffRange = [scene.lfoFilterCutoffRange[0], scene.lfoFilterCutoffRange[1]]
      this.isTremoloEnabled = !!scene.isTremoloEnabled
      this.tremoloFrequency = scene.tremoloFrequency
      this.tremoloDepth = scene.tremoloDepth
      this.loadedSamples = (scene.samples || []).map(s => Object.assign({}, s))

      if (profile) {
        this.activeProfile = profile
      }

      this.unsavedWork = false

      this.unwatch = this.$watch('changeableSettings', function () {
        this.unsavedWork = true
      })
    },

    // -------------------------------------------------------------------------
    // Audio session lifecycle
    //
    // Every Play / Record run owns one session object. All timers are tracked
    // on the session and every Tone node it creates is registered for disposal.
    // Tearing a session down stops the transport, clears every timer, stops and
    // disconnects the sample players and disposes the whole effect graph, so
    // repeated runs never accumulate voices, oscillators, reverbs or timers.
    // -------------------------------------------------------------------------
    async play () {
      if (this.mainPlayLoading) {
        return
      }

      if (!this.players.loaded) {
        return
      }

      try {
        const session = await this.startAudioSession({ record: false })
        if (session.dead) {
          return
        }
      } catch (err) {
        this.teardownAudioSession()
        this.errorSnackbarText = 'Error Playing Audio'
        this.errorSnackbar = true
      }
    },
    async startAudioSession (options = {}) {
      // Any previous session (play or record) is fully cleaned first.
      this.teardownAudioSession()

      const session = {
        id: ++this.sessionSeq,
        record: options.record === true,
        dead: false,
        timeouts: new Set(),
        intervals: new Set(),
        nodes: [],
        recorder: options.recorder || null,
        timerDuration: 0
      }
      this.audioSession = session
      this.playDisabled = true

      Tone.Transport.cancel()

      await Tone.start()

      // A cancel/switch/destroy may have torn the session down while the
      // AudioContext was resuming. Do not build anything in that case.
      if (session.dead) {
        return session
      }

      if (!session.record && this.isTimerEnabled) {
        const hours = parseInt(this.hours, 10) || 0
        const minutes = parseInt(this.minutes, 10) || 0
        const seconds = parseInt(this.seconds, 10) || 0
        session.timerDuration = hours * 3600 + minutes * 60 + seconds
        this.duration = session.timerDuration
        this.timeRemaining = session.timerDuration
      }

      // Noise + its filter/tremolo/LFO chain.
      this.createNoiseChain(session)

      // Route and configure every sample player (volume, loop points, reverb).
      this.loadedSamples.forEach(s => this.configureSample(session, s))

      // Start the noise source (with the sleep-timer stop when applicable).
      if (session.timerDuration > 0) {
        this.noise.sync().start(0).stop(session.timerDuration)
        Tone.Transport.loopEnd = session.timerDuration
        this.startSleepTimer(session)
      } else {
        this.noise.sync().start(0)
      }

      // Start continuous loopers and arm the sporadic schedulers.
      this.startSamplePlayback(session)

      Tone.Transport.start('+0.1')

      return session
    },
    createNoiseChain (session) {
      const noise = new Tone.Noise({ volume: this.volume, type: this.noiseColor })
      session.nodes.push(noise)
      this.noise = noise
      this.wireNoiseChain(session, noise)
    },
    wireNoiseChain (session, noise) {
      const routeToOutputs = node => {
        if (session.record && session.recorder) {
          try {
            node.connect(session.recorder)
          } catch (err) {
            // Recorder may already be gone during a racing teardown.
          }
        }
        node.toDestination()
      }

      let filter = null
      let tremolo = null
      let lfo = null

      if (!this.isFilterEnabled && !this.isTremoloEnabled) {
        routeToOutputs(noise)
      } else if (!this.isFilterEnabled && this.isTremoloEnabled) {
        tremolo = new Tone.Tremolo({ frequency: this.tremoloFrequency, depth: this.tremoloDepth })
        tremolo.start()
        session.nodes.push(tremolo)
        routeToOutputs(tremolo)
        noise.connect(tremolo)
      } else if (this.isFilterEnabled && !this.isTremoloEnabled) {
        filter = new Tone.Filter(this.filterCutoff, this.filterType)
        session.nodes.push(filter)
        routeToOutputs(filter)
        noise.connect(filter)
      } else {
        tremolo = new Tone.Tremolo({ frequency: this.tremoloFrequency, depth: this.tremoloDepth })
        tremolo.start()
        session.nodes.push(tremolo)
        routeToOutputs(tremolo)

        filter = new Tone.Filter(this.filterCutoff, this.filterType)
        session.nodes.push(filter)
        filter.connect(tremolo)
        noise.connect(filter)
      }

      if (this.isFilterEnabled && this.isLFOFilterCutoffEnabled && filter) {
        lfo = new Tone.LFO({
          frequency: this.lfoFilterCutoffFrequency,
          min: this.lfoFilterCutoffRange[0],
          max: this.lfoFilterCutoffRange[1]
        })
        lfo.connect(filter.frequency).start()
        session.nodes.push(lfo)
      }

      this.filter = filter
      this.tremolo = tremolo
      this.lfo = lfo
    },
    configureSample (session, s) {
      const player = this.players.player(s.id)

      const fadeIn = Number(s.fadeIn)
      player.fadeIn = Number.isFinite(fadeIn) ? fadeIn : 0

      player.loop = true

      const loopStart = Number(s.loopStart)
      const loopEnd = Number(s.loopEnd)
      if (s.loopPointsEnabled && Number.isFinite(loopStart) && Number.isFinite(loopEnd)) {
        player.setLoopPoints(loopStart, loopEnd)
      } else {
        player.setLoopPoints(0, player.buffer.duration)
      }

      player.volume.value = Number(s.volume)

      // Detach from any previous routing (old reverb/destination/recorder).
      player.disconnect()

      if (s.reverbEnabled) {
        const decay = Number(s.reverbDecay)
        // Tone.Reverb asserts decay >= 0.001 in its setter; guard the UI's 0.
        const reverb = new Tone.Reverb(Number.isFinite(decay) && decay > 0 ? decay : 0.001)
        reverb.set({
          preDelay: Number(s.reverbPreDelay) || 0,
          wet: Number(s.reverbWet)
        })
        session.nodes.push(reverb)

        if (session.record && session.recorder) {
          try {
            reverb.connect(session.recorder)
          } catch (err) {
            // Ignore racing teardown.
          }
        }
        reverb.toDestination()
        player.connect(reverb)
      } else {
        if (session.record && session.recorder) {
          try {
            player.connect(session.recorder)
          } catch (err) {
            // Ignore racing teardown.
          }
        }
        player.toDestination()
      }
    },
    startSamplePlayback (session) {
      const timerDuration = session.timerDuration || 0

      this.loadedSamples.forEach(s => {
        const player = this.players.player(s.id)
        const minInt = parseInt(s.sporadicMin, 10)
        const maxInt = parseInt(s.sporadicMax, 10)
        const isSporadic = s.playbackMode === 'sporadic' &&
          Number.isFinite(minInt) && Number.isFinite(maxInt) && minInt <= maxInt

        if (isSporadic) {
          player.loop = false
          this.scheduleSporadic(session, s)
        } else {
          player.loop = true
          player.unsync().sync()
          if (timerDuration > 0) {
            player.start(0).stop(timerDuration)
          } else {
            player.start(0)
          }
        }
      })
    },
    scheduleSporadic (session, sample) {
      if (!session || session.dead) {
        return
      }

      const minInt = parseInt(sample.sporadicMin, 10)
      const maxInt = parseInt(sample.sporadicMax, 10)
      if (!Number.isFinite(minInt) || !Number.isFinite(maxInt) || minInt > maxInt) {
        return
      }

      const delaySeconds = Math.floor(Math.random() * (maxInt - minInt + 1) + minInt)
      const timerId = setTimeout(() => {
        session.timeouts.delete(timerId)
        if (session.dead) {
          return
        }
        this.playSporadicSample(sample.id)
      }, Math.max(0, delaySeconds) * 1000)

      session.timeouts.add(timerId)
    },
    playSporadicSample (id) {
      const session = this.audioSession
      if (!session || session.dead || !this.players || !this.players.has(id)) {
        return
      }

      const sample = this.loadedSamples.find(s => s.id === id)
      if (!sample) {
        return
      }

      const player = this.players.player(id)
      try {
        // unsync() stops any still-ringing previous hit and clears its
        // transport scheduling; sync() re-binds transport stop handling.
        player.unsync().sync().start()
      } catch (err) {
        // A failed trigger must not break the scheduling chain.
      }

      this.scheduleSporadic(session, sample)
    },
    startSleepTimer (session) {
      const countdownInterval = setInterval(() => this.startTimer(), 1000)
      const autoStopInterval = setInterval(() => this.stop(), session.timerDuration * 1000 + 100)

      session.intervals.add(countdownInterval)
      session.intervals.add(autoStopInterval)
      this.timeRemainingInterval = countdownInterval
      this.transportInterval = autoStopInterval
    },
    stop () {
      this.teardownAudioSession()

      clearInterval(this.timeRemainingInterval)
      this.timeRemainingInterval = null
      clearInterval(this.transportInterval)
      this.transportInterval = null

      this.timeRemaining = 0
      this.duration = 0
      this.playDisabled = false
    },
    teardownAudioSession () {
      const session = this.audioSession

      if (session) {
        session.dead = true
        session.timeouts.forEach(id => clearTimeout(id))
        session.timeouts.clear()
        session.intervals.forEach(id => clearInterval(id))
        session.intervals.clear()
      }

      // Stop the transport first: synced noise/players receive their stop
      // events. cancel() then removes any still-scheduled start/stop events.
      try {
        Tone.Transport.stop()
      } catch (err) {
        // Transport is always available once Tone is imported.
      }
      try {
        Tone.Transport.cancel()
      } catch (err) {
        // Ignore.
      }

      // Immediately stop and disconnect every sample player used by the scene.
      if (this.players && this.loadedSamples) {
        this.loadedSamples.forEach(s => {
          if (!this.players.has(s.id)) {
            return
          }
          const player = this.players.player(s.id)
          try {
            player.unsync()
          } catch (err) {
            // Ignore.
          }
          try {
            player.stop()
          } catch (err) {
            // Ignore.
          }
          try {
            player.disconnect()
          } catch (err) {
            // Ignore.
          }
        })
      }

      clearInterval(this.transportInterval)
      this.transportInterval = null
      clearInterval(this.timeRemainingInterval)
      this.timeRemainingInterval = null

      // Dispose the whole session graph: noise source, filters, tremolos with
      // their internal oscillators, cutoff LFOs and convolution reverbs.
      if (session) {
        session.nodes.forEach(node => {
          try {
            if (typeof node.stop === 'function') {
              node.stop()
            }
          } catch (err) {
            // Ignore.
          }
          try {
            node.dispose()
          } catch (err) {
            // Ignore.
          }
        })
        session.nodes = []
      }

      this.noise = null
      this.filter = null
      this.tremolo = null
      this.lfo = null
      this.audioSession = null
      this.playDisabled = false
    },
    teardownAllAudio () {
      // Invalidate any recording startup that may still be awaiting.
      this.recordingRunId += 1
      this.recordingPhase = 'idle'
      if (this.recordingInterval) {
        clearInterval(this.recordingInterval)
        this.recordingInterval = null
      }

      const session = this.audioSession
      const recorder = session ? session.recorder : null

      this.teardownAudioSession()

      if (recorder) {
        try {
          if (recorder.state !== 'stopped') {
            recorder.stop().catch(() => {})
          }
        } catch (err) {
          // Ignore.
        }
        try {
          recorder.dispose()
        } catch (err) {
          // Ignore.
        }
      }

      if (this.samplePreviewPlayer) {
        try {
          this.samplePreviewPlayer.stop()
        } catch (err) {
          // Ignore.
        }
        try {
          this.samplePreviewPlayer.dispose()
        } catch (err) {
          // Ignore.
        }
      }

      if (this.players) {
        try {
          this.players.dispose()
        } catch (err) {
          // Ignore.
        }
      }

      if (this.unwatch) {
        this.unwatch()
        this.unwatch = null
      }
    },
    startTimer () {
      this.timeRemaining -= 1
    },
    updateVolume () {
      if (this.noise) {
        this.noise.volume.value = this.volume
      }
    },
    updateNoiseColor () {
      if (this.noise) {
        this.noise.type = this.noiseColor
      }
    },
    updateFilterType () {
      if (this.filter) {
        this.filter.type = this.filterType
      }
    },
    updateFilterCutoff () {
      if (this.filter) {
        this.filter.set({ frequency: this.filterCutoff })
      }
    },
    updateLFOFilterCutoffFrequency () {
      if (this.lfo) {
        this.lfo.set({ frequency: this.lfoFilterCutoffFrequency })
      }
    },
    updateLFOFilterCutoffRange () {
      if (this.lfo) {
        this.lfo.set({ min: this.lfoFilterCutoffRange[0], max: this.lfoFilterCutoffRange[1] })
      }
    },
    updateTremoloFrequency () {
      if (this.tremolo) {
        this.tremolo.set({ frequency: this.tremoloFrequency })
      }
    },
    updateTremoloDepth () {
      if (this.tremolo) {
        this.tremolo.set({ depth: this.tremoloDepth })
      }
    },
    updateAudioChain () {
      const session = this.audioSession
      // When nothing is playing the settings are simply picked up when the
      // next session graph is built; never construct orphan nodes here.
      if (!session || session.dead || !this.noise) {
        return
      }

      const noise = this.noise
      const oldNodes = [this.lfo, this.tremolo, this.filter].filter(Boolean)

      // Detach the running noise from the old effect chain.
      try {
        noise.disconnect()
      } catch (err) {
        // Ignore.
      }

      // Dispose the replaced effect nodes (and their oscillators).
      oldNodes.forEach(node => {
        const index = session.nodes.indexOf(node)
        if (index !== -1) {
          session.nodes.splice(index, 1)
        }
        try {
          node.dispose()
        } catch (err) {
          // Ignore.
        }
      })

      this.filter = null
      this.tremolo = null
      this.lfo = null

      // Rebuild the chain around the still-running noise source.
      this.wireNoiseChain(session, noise)
    },
    populateProfileItems (profileId) {
      this.$http.get('/profiles')
        .then(response => {
          if (response.status === 200) {
            if (response.data.profiles.length === 0) {
              this.addDefaultProfile()
            } else {
              this.profileItems = response.data.profiles
              if (profileId === 0) {
                this.selectedProfile = this.profileItems[0]
              } else {
                this.selectedProfile = this.profileItems.find(p => p.id === profileId)
              }
              this.exportedProfile = this.profileItems[0]
              this.recordedProfile = this.profileItems[0]
              this.loadProfile(true)
            }
          }
        })
    },
    addDefaultProfile () {
      this.$http.post('/profiles/default')
        .then(response => {
          if (response.status === 200) {
            const defaultProfile = { id: response.data.id, text: 'Default' }
            this.profileItems = [defaultProfile]
            this.selectedProfile = defaultProfile
            this.recordedProfile = defaultProfile
            this.exportedProfile = defaultProfile
          }
        })
    },
    saveProfile () {
      this.$http.post('/profiles', {
        name: this.profileName,
        isTimerEnabled: this.isTimerEnabled,
        duration: this.duration,
        volume: this.volume,
        noiseColor: this.noiseColor,
        isFilterEnabled: this.isFilterEnabled,
        filterType: this.filterType,
        filterCutoff: this.filterCutoff,
        isLFOFilterCutoffEnabled: this.isLFOFilterCutoffEnabled,
        lfoFilterCutoffFrequency: this.lfoFilterCutoffFrequency,
        lfoFilterCutoffLow: this.lfoFilterCutoffRange[0],
        lfoFilterCutoffHigh: this.lfoFilterCutoffRange[1],
        isTremoloEnabled: this.isTremoloEnabled,
        tremoloFrequency: this.tremoloFrequency,
        tremoloDepth: this.tremoloDepth,
        samples: this.loadedSamples
      }).then(response => {
        if (response.status === 200) {
          this.profileDialog = false
          this.populateProfileItems(response.data.id)
          this.unsavedWork = false
          this.infoSnackbarText = 'Profile Saved'
          this.infoSnackbar = true
        }
      })
        .catch(() => {
          this.errorSnackbarText = 'Error Saving Profile'
          this.errorSnackbar = true
        })
    },
    updateProfile () {
      return this.$http.put('/profiles/'.concat(this.selectedProfile.id), {
        isTimerEnabled: this.isTimerEnabled,
        duration: this.duration,
        volume: this.volume,
        noiseColor: this.noiseColor,
        isFilterEnabled: this.isFilterEnabled,
        filterType: this.filterType,
        filterCutoff: this.filterCutoff,
        isLFOFilterCutoffEnabled: this.isLFOFilterCutoffEnabled,
        lfoFilterCutoffFrequency: this.lfoFilterCutoffFrequency,
        lfoFilterCutoffLow: this.lfoFilterCutoffRange[0],
        lfoFilterCutoffHigh: this.lfoFilterCutoffRange[1],
        isTremoloEnabled: this.isTremoloEnabled,
        tremoloFrequency: this.tremoloFrequency,
        tremoloDepth: this.tremoloDepth,
        samples: this.loadedSamples
      }).then(response => {
        if (response.status === 200) {
          this.unsavedWork = false
          this.infoSnackbarText = 'Profile Saved'
          this.infoSnackbar = true
        }
      })
        .catch(() => {
          this.errorSnackbarText = 'Error Saving Profile'
          this.errorSnackbar = true
        })
    },
    loadProfile (checkForUnsavedWork) {
      if (checkForUnsavedWork && this.unsavedWork) {
        this.confirmSwitchProfileDialog = true
      } else {
        this.$http.get('/profiles/'.concat(this.selectedProfile.id))
          .then(response => {
            if (response.status === 200) {
              const profile = response.data.profile

              // Switching scenes must silence and dispose the current session
              // before the sample objects and settings are replaced.
              this.stop()

              this.applyScene(this.sceneFromProfile(profile), profile)
            }
          })
          .catch(() => {
            this.errorSnackbarText = 'Error Loading Profile'
            this.errorSnackbar = true
          })
      }
    },
    deleteProfile () {
      this.$http.delete('/profiles/'.concat(this.selectedProfile.id))
        .then(response => {
          if (response.status === 200) {
            this.populateProfileItems(0)
            this.infoSnackbarText = 'Profile Deleted'
            this.infoSnackbar = true
          }
        })
        .catch(() => {
          this.errorSnackbarText = 'Error Deleting Profile'
          this.errorSnackbar = true
        })
    },
    getSamples () {
      this.$http.get('/samples')
        .then(response => {
          if (response.status === 200) {
            this.allSamples = response.data.samples
            this.allSamples.forEach(s => {
              if (!this.players.has(s.id)) {
                this.players.add(s.id, '/samples/' + s.user + '_' + s.name)
              }
            })
            this.mainPlayLoading = false
          }
        })
        .catch(() => {
          this.mainPlayLoading = false
        })
    },
    uploadSample () {
      const formData = new FormData()

      formData.append('name', this.sampleName)
      formData.append('sample', this.selectedSample)

      this.$http.post('/samples', formData, {
        headers: {
          'Content-Type': 'multipart/form-data'
        }
      })
        .then(response => {
          if (response.status === 200) {
            this.getSamples()
            this.populatePreviewSampleItems()
            this.infoSnackbarText = 'Sample Uploaded'
            this.infoSnackbar = true
          }
        })
        .catch((error) => {
          if (error.response && error.response.status === 409) {
            this.errorSnackbarText = 'Error Uploading Sample: Duplicate Sample Name'
          } else {
            this.errorSnackbarText = 'Error Uploading Sample'
          }
          this.errorSnackbar = true
        })

      this.uploadSampleDialog = false
    },
    addSample () {
      this.checkedSamples.forEach(i => {
        const load = this.allSamples.find(e => e.id === i)
        load.volume = -10
        load.sporadicMin = 30
        load.sporadicMax = 300
        this.loadedSamples.push(load)
      })

      this.addSampleDialog = false
      this.checkedSamples = []
    },
    updateSampleVolume (id, index) {
      if (this.players && this.players.has(id)) {
        this.players.player(id).volume.value = this.loadedSamples[index].volume
      }
      this.$forceUpdate()
    },
    removeSample (index) {
      const removed = this.loadedSamples[index]
      if (removed && this.audioSession && this.players && this.players.has(removed.id)) {
        const player = this.players.player(removed.id)
        try {
          player.unsync()
          player.disconnect()
        } catch (err) {
          // Ignore.
        }
      }
      this.loadedSamples.splice(index, 1)
    },
    getCurrentUser () {
      this.$http.get('/users/current')
        .then(response => {
          if (response.status === 200) {
            this.canUpload = response.data.user.canUpload
            this.$vuetify.theme.dark = response.data.user.darkMode
            const preferences = response.data.user.preferences
            this.$vuetify.theme.themes.dark.primary = preferences.accentColor.hex
            this.$vuetify.theme.themes.light.primary = preferences.accentColor.hex
          }
        })
        .catch(() => {
          // User state is optional for the audio page.
        })
    },
    resetProfileForm () {
      if (this.$refs.profileForm) {
        this.$refs.profileForm.reset()
      }
    },
    resetUploadSampleForm () {
      if (this.$refs.uploadSampleForm) {
        this.$refs.uploadSampleForm.reset()
      }
    },
    openImportDialog () {
      this.profileMoreDialog = false
      this.importDialog = true
    },
    openExportDialog () {
      this.profileMoreDialog = false
      this.exportDialog = true
    },
    async importProfile () {
      const fileContents = await this.readFile(this.importedProfile)
      const profileJSON = JSON.parse(fileContents)

      this.$http.post('/profiles/import', {
        name: this.importedProfileName,
        isTimerEnabled: profileJSON.isTimerEnabled,
        duration: profileJSON.duration,
        volume: profileJSON.volume,
        noiseColor: profileJSON.noiseColor,
        isFilterEnabled: profileJSON.isFilterEnabled,
        filterType: profileJSON.filterType,
        filterCutoff: profileJSON.filterCutoff,
        isLFOFilterCutoffEnabled: profileJSON.isLFOFilterCutoffEnabled,
        lfoFilterCutoffFrequency: profileJSON.lfoFilterCutoffFrequency,
        lfoFilterCutoffLow: profileJSON.lfoFilterCutoffLow,
        lfoFilterCutoffHigh: profileJSON.lfoFilterCutoffHigh,
        isTremoloEnabled: profileJSON.isTremoloEnabled,
        tremoloFrequency: profileJSON.tremoloFrequency,
        tremoloDepth: profileJSON.tremoloDepth
      }).then(response => {
        if (response.status === 200) {
          this.importDialog = false
          this.populateProfileItems(response.data.id)
          this.infoSnackbarText = 'Profile Imported and Saved'
          this.infoSnackbar = true
        }
      })
        .catch(() => {
          this.errorSnackbarText = 'Error Importing Profile'
          this.errorSnackbar = true
        })

      if (this.$refs.importForm) {
        this.$refs.importForm.reset()
      }
    },
    readFile (file) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader()

        reader.onload = res => {
          resolve(res.target.result)
        }
        reader.onerror = err => reject(err)

        reader.readAsText(file)
      })
    },
    exportProfile () {
      this.$http.get('/profiles/'.concat(this.exportedProfile.id))
        .then(response => {
          if (response.status === 200) {
            const profile = response.data.profile

            const profileJSON = {}
            profileJSON.name = this.exportedProfile.text
            profileJSON.isTimerEnabled = profile.isTimerEnabled
            profileJSON.duration = profile.duration
            profileJSON.volume = profile.volume
            profileJSON.noiseColor = profile.noiseColor
            profileJSON.isFilterEnabled = profile.isFilterEnabled
            profileJSON.filterType = profile.filterType
            profileJSON.filterCutoff = profile.filterCutoff
            profileJSON.isLFOFilterCutoffEnabled = profile.isLFOFilterCutoffEnabled
            profileJSON.lfoFilterCutoffFrequency = profile.lfoFilterCutoffFrequency
            profileJSON.lfoFilterCutoffLow = profile.lfoFilterCutoffLow
            profileJSON.lfoFilterCutoffHigh = profile.lfoFilterCutoffHigh
            profileJSON.isTremoloEnabled = profile.isTremoloEnabled
            profileJSON.tremoloFrequency = profile.tremoloFrequency
            profileJSON.tremoloDepth = profile.tremoloDepth

            const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(profileJSON))
            const downloadAnchorNode = document.createElement('a')
            downloadAnchorNode.setAttribute('href', dataStr)
            downloadAnchorNode.setAttribute('download', profileJSON.name + '.json')
            document.body.appendChild(downloadAnchorNode) // required for firefox
            downloadAnchorNode.click()
            downloadAnchorNode.remove()
          }
        })
        .catch(() => {
          this.errorSnackbarText = 'Error Exporting Profile'
          this.errorSnackbar = true
        })

      this.exportDialog = false
    },
    populatePreviewSampleItems () {
      this.$http.get('/samples')
        .then(response => {
          if (response.status === 200) {
            this.previewSampleItems = response.data.samples
            if (this.previewSampleItems.length > 0) {
              this.selectedPreviewSample = this.previewSampleItems[0]
            }
          }
        })
        .catch(() => {
          // Preview list is optional.
        })
    },
    openEditSampleForm () {
      if (this.previewSampleItems.length > 0) {
        this.selectedPreviewSample = this.previewSampleItems[0]
      }
      this.loadPreviewSample()
    },
    closeEditSampleForm () {
      this.editSampleDialog = false
      this.previewSampleLoading = true
      if (this.previewSamplePlaying) {
        this.previewSamplePlaying = false
        this.previewSampleButtonText = 'Preview Sample'
        this.samplePreviewPlayer.stop()
      }
    },
    loadPreviewSample () {
      this.previewSampleLoading = true
      this.$http.get('/samples/'.concat(this.selectedPreviewSample.id))
        .then(async response => {
          if (response.status === 200) {
            const sample = response.data.sample

            await this.samplePreviewPlayer.load('/samples/' + sample.user + '_' + sample.name)

            this.previewSampleFadeIn = sample.fadeIn
            this.previewSampleLoopPointsEnabled = sample.loopPointsEnabled
            if (sample.loopPointsEnabled) {
              this.previewSampleLoopStart = sample.loopStart
              this.previewSampleLoopEnd = sample.loopEnd
              this.samplePreviewPlayer.setLoopPoints(this.previewSampleLoopStart, this.previewSampleLoopEnd)
            } else {
              this.previewSampleLoopStart = 0
              this.previewSampleLoopEnd = 0
            }
            this.samplePreviewPlayer.fadeIn = this.previewSampleFadeIn
            this.previewSampleLength = this.samplePreviewPlayer.buffer.duration
            this.previewSampleLoading = false
          }
        })
        .catch(() => {
          this.previewSampleLoading = false
          this.errorSnackbarText = 'Error Loading Sample'
          this.errorSnackbar = true
        })
    },
    updatePreviewSampleLoopPoints () {
      if (this.previewSampleLoopPointsEnabled) {
        this.samplePreviewPlayer.setLoopPoints(this.previewSampleLoopStart, this.previewSampleLoopEnd)
      } else {
        this.samplePreviewPlayer.setLoopPoints(0, this.samplePreviewPlayer.buffer.duration)
      }
    },
    previewSample () {
      if (this.previewSamplePlaying) {
        this.previewSamplePlaying = false
        this.previewSampleButtonText = 'Preview Sample'
        this.samplePreviewPlayer.stop()
      } else {
        this.previewSamplePlaying = true
        this.previewSampleButtonText = 'Stop'
        this.samplePreviewPlayer.start()
      }
    },
    editSample () {
      this.$http.put('/samples/'.concat(this.selectedPreviewSample.id), {
        fadeIn: this.previewSampleFadeIn,
        loopPointsEnabled: this.previewSampleLoopPointsEnabled,
        loopStart: this.previewSampleLoopStart,
        loopEnd: this.previewSampleLoopEnd
      }).then(response => {
        if (response.status === 200) {
          this.getSamples()

          //  Update sample if it's already loaded in current profile
          const sample = this.loadedSamples.find(s => s.id === this.selectedPreviewSample.id)
          if (sample) {
            sample.fadeIn = this.previewSampleFadeIn
            sample.loopPointsEnabled = this.previewSampleLoopPointsEnabled
            sample.loopStart = this.previewSampleLoopStart
            sample.loopEnd = this.previewSampleLoopEnd
          }

          this.closeEditSampleForm()
          this.infoSnackbarText = 'Sample Saved'
          this.infoSnackbar = true
        }
      })
        .catch(() => {
          this.errorSnackbarText = 'Error Saving Sample'
          this.errorSnackbar = true
        })
    },
    updatePreviewSamplePlayerFadeIn () {
      this.samplePreviewPlayer.fadeIn = this.previewSampleFadeIn
    },
    updatePreviewSamplePlayerLoopPoints () {
      if (this.previewSampleLoopStart >= 0 && this.previewSampleLoopEnd <= this.previewSampleLength) {
        this.samplePreviewPlayer.setLoopPoints(this.previewSampleLoopStart, this.previewSampleLoopEnd)
      }
    },
    openStartRecordingDialog () {
      this.startRecordingDialog = true
      this.profileMoreDialog = false
    },

    // -------------------------------------------------------------------------
    // Recording flow
    //
    // A run is identified by recordingRunId. Every asynchronous step checks
    // the id so a Cancel that lands during startup cannot be followed by a
    // late graph/recorder start. finishRecording is single-flight and always
    // runs the same idempotent cleanup + snapshot restore for both Save and
    // Cancel, so the UI can never get stuck or keep making sound.
    // -------------------------------------------------------------------------
    async startRecording () {
      if (this.recordingPhase === 'starting' ||
        this.recordingPhase === 'active' ||
        this.recordingPhase === 'finishing') {
        return
      }

      const runId = ++this.recordingRunId
      this.recordingPhase = 'starting'
      this.sceneSnapshot = this.captureScene()

      try {
        // Persist the scene currently on the page (the dialog promises the
        // current profile is saved first). updateProfile swallows its own
        // HTTP errors and always resolves; the snapshot below is the source
        // of truth for restoring the page regardless.
        await this.updateProfile()
        if (runId !== this.recordingRunId) {
          return
        }

        const response = await this.$http.get('/profiles/'.concat(this.recordedProfile.id))
        if (runId !== this.recordingRunId) {
          return
        }
        if (response.status !== 200) {
          throw new Error('Unexpected profile response status')
        }

        const profile = response.data.profile

        // Load the profile chosen for recording into the page. The pre-record
        // scene is preserved in sceneSnapshot and restored on finish.
        this.applyScene(this.sceneFromProfile(profile), profile)

        this.startRecordingDialog = false
        this.recordingDialog = true
        this.recordingTimeElapsed = 0

        const recorder = new Tone.Recorder()
        const session = await this.startAudioSession({ record: true, recorder })
        if (runId !== this.recordingRunId || session.dead) {
          return
        }

        await recorder.start()
        if (runId !== this.recordingRunId) {
          return
        }

        this.recordingPhase = 'active'
        this.recordingInterval = setInterval(() => {
          this.recordingTimeElapsed += 1
        }, 1000)
      } catch (err) {
        if (runId !== this.recordingRunId) {
          return
        }
        this.errorSnackbarText = 'Error Recording Profile'
        this.errorSnackbar = true
        // Route through the guarded finish so cleanup/restore always happens.
        await this.finishRecording('cancel')
      }
    },
    cancelRecording () {
      return this.finishRecording('cancel')
    },
    stopRecording () {
      return this.finishRecording('save')
    },
    finishRecording (mode) {
      if (this.recordingPhase === 'idle') {
        return Promise.resolve()
      }

      // Rapid Cancel/Stop clicks share the same finishing run.
      if (this.recordingPhase === 'finishing' && this.recordingFinishPromise) {
        return this.recordingFinishPromise
      }

      this.recordingPhase = 'finishing'
      // Invalidate the in-flight startRecording continuation.
      this.recordingRunId += 1

      const completion = this.completeRecording(mode)
      this.recordingFinishPromise = completion
      completion.then(() => {
        if (this.recordingFinishPromise === completion) {
          this.recordingFinishPromise = null
        }
        this.recordingPhase = 'idle'
      }).catch(() => {
        this.recordingFinishPromise = null
        this.recordingPhase = 'idle'
      })

      return completion
    },
    async completeRecording (mode) {
      try {
        if (this.recordingInterval) {
          clearInterval(this.recordingInterval)
          this.recordingInterval = null
        }

        const session = this.audioSession
        const recorder = session ? session.recorder : null
        let recordingBlob = null

        if (recorder) {
          // Tone.Recorder.stop() asserts when the MediaRecorder is inactive
          // (e.g. Cancel during the startup window). Check the state and never
          // let a recorder failure abort the rest of the cleanup.
          try {
            if (recorder.state !== 'stopped') {
              recordingBlob = await recorder.stop()
            }
          } catch (err) {
            recordingBlob = null
          }
          try {
            recorder.dispose()
          } catch (err) {
            // Ignore.
          }
          if (session) {
            session.recorder = null
          }
        }

        // Stop every voice/timer and dispose the recording graph.
        this.teardownAudioSession()

        // Return the page to the exact scene that was active before recording.
        if (this.sceneSnapshot) {
          const snapshot = this.sceneSnapshot
          this.sceneSnapshot = null
          this.applyScene(snapshot)
        }

        this.recordingDialog = false
        this.startRecordingDialog = false

        if (mode === 'save') {
          if (recordingBlob && recordingBlob.size > 0) {
            this.downloadRecording(recordingBlob)
          } else {
            this.errorSnackbarText = 'Error Recording Audio'
            this.errorSnackbar = true
          }
        }
      } catch (err) {
        // Last-resort recovery: never leave the dialog, timers or audio stuck.
        try {
          this.teardownAudioSession()
        } catch (cleanupErr) {
          // Ignore.
        }
        if (this.sceneSnapshot) {
          const snapshot = this.sceneSnapshot
          this.sceneSnapshot = null
          try {
            this.applyScene(snapshot)
          } catch (restoreErr) {
            // Ignore.
          }
        }
        this.recordingDialog = false
        this.startRecordingDialog = false
        this.errorSnackbarText = 'Error Recording Profile'
        this.errorSnackbar = true
      } finally {
        this.playDisabled = false
      }
    },
    downloadRecording (blob) {
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.download = (this.recordingFileName || 'recording') + '.webm'
      anchor.href = url
      document.body.appendChild(anchor) // required for firefox
      anchor.click()
      anchor.remove()
      // Release the blob URL after the browser has started the download.
      setTimeout(() => {
        try {
          URL.revokeObjectURL(url)
        } catch (err) {
          // Ignore.
        }
      }, 10000)
    },
    discardChanges () {
      this.unsavedWork = false
      this.confirmSwitchProfileDialog = false
      this.loadProfile(true)
    },
    saveChanges () {
      // Set active profile back to previously selected one before saving
      this.selectedProfile = this.profileItems.find(p => p.text === this.activeProfile.name)
      this.confirmSwitchProfileDialog = false
      this.updateProfile()
    }
  }
}
