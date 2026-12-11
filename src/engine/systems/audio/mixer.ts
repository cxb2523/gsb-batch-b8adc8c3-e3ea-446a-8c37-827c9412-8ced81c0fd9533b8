import type { GainBus, ReadyFn, RuntimeAudio } from './types';

export interface AudioMixer {
  makeGain: (value: number) => GainNode;
  masterIn: GainNode;
  masterVolumeGain: GainNode;
  muffleFilter: BiquadFilterNode;
  pauseFadeGain: GainNode;
  buses: Record<GainBus, GainNode>;
  musicDuckGain: GainNode;
  outdoorSend: GainNode;
  indoorSend: GainNode;
  outdoorReverb: ConvolverNode;
  indoorReverb: ConvolverNode;
  connectToBus: (node: AudioNode, bus: string | undefined) => void;
}

export function setNodePosition(node: PannerNode, x: number, y: number, z: number): void {
  if (node.positionX) {
    node.positionX.value = x;
    node.positionY.value = y;
    node.positionZ.value = z;
  } else {
    node.setPosition(x, y, z);
  }
}

export function makePanner(audioCtx: RuntimeAudio, hrtf: boolean): PannerNode {
  const panner = audioCtx.createPanner();
  panner.panningModel = hrtf ? 'HRTF' : 'equalpower';
  panner.distanceModel = 'inverse';
  panner.refDistance = 3;
  panner.rolloffFactor = 0.6;
  panner.maxDistance = 400;
  panner.coneInnerAngle = 360;
  return panner;
}

export function createAudioMixer(
  audioCtx: RuntimeAudio,
  whenBufferReady: (name: string, variant: number, cb: ReadyFn) => void,
): AudioMixer {
  const makeGain = (value: number): GainNode => {
    const node = audioCtx.createGain();
    node.gain.value = value;
    return node;
  };
  const masterIn = makeGain(1);
  const compressor = audioCtx.createDynamicsCompressor();
  const preDriveGain = makeGain(0.45);
  const softClipper = audioCtx.createWaveShaper();
  const masterVolumeGain = makeGain(0.9);
  compressor.threshold.value = -10;
  compressor.knee.value = 6;
  compressor.ratio.value = 6;
  compressor.attack.value = 0.002;
  compressor.release.value = 0.14;
  {
    const curve = new Float32Array(2_049);
    for (let i = 0; i < 2_049; i += 1) {
      const x = ((i / 2_048) * 2 - 1) * 2;
      const ax = Math.abs(x);
      curve[i] = Math.sign(x) * (ax <= 0.6 ? ax : 0.6 + 0.4 * Math.tanh((ax - 0.6) / 0.4));
    }
    softClipper.curve = curve;
    try {
      softClipper.oversample = '2x';
    } catch {
      // some browsers reject oversample values; the clipper still works without it
    }
  }
  masterIn.connect(compressor);
  compressor.connect(preDriveGain);
  preDriveGain.connect(softClipper);
  softClipper.connect(masterVolumeGain);
  masterVolumeGain.connect(audioCtx.destination);
  const muffleFilter = audioCtx.createBiquadFilter();
  muffleFilter.type = 'lowpass';
  muffleFilter.frequency.value = 2e4;
  muffleFilter.Q.value = 0.5;
  const pauseFadeGain = makeGain(1);
  muffleFilter.connect(pauseFadeGain);
  pauseFadeGain.connect(masterIn);
  const buses: Record<GainBus, GainNode> = {
    world: makeGain(1),
    near: makeGain(0.95),
    amb: makeGain(0.55),
    dry: makeGain(1),
    music: makeGain(0.62),
  };
  buses.world.connect(muffleFilter);
  buses.near.connect(muffleFilter);
  buses.amb.connect(muffleFilter);
  buses.dry.connect(masterIn);
  const musicDuckGain = makeGain(1);
  buses.music.connect(musicDuckGain);
  musicDuckGain.connect(masterIn);
  const reverbSend = makeGain(1);
  const outdoorSend = makeGain(1);
  const indoorSend = makeGain(0);
  const outdoorReverb = audioCtx.createConvolver();
  const indoorReverb = audioCtx.createConvolver();
  const outdoorReturn = makeGain(0.75);
  const indoorReturn = makeGain(0.95);
  const worldReverbSend = makeGain(0.9);
  const nearReverbSend = makeGain(0.32);
  const musicReverbSend = makeGain(0.2);
  buses.world.connect(worldReverbSend);
  worldReverbSend.connect(reverbSend);
  buses.near.connect(nearReverbSend);
  nearReverbSend.connect(reverbSend);
  reverbSend.connect(outdoorSend);
  reverbSend.connect(indoorSend);
  outdoorSend.connect(outdoorReverb);
  indoorSend.connect(indoorReverb);
  outdoorReverb.connect(outdoorReturn);
  indoorReverb.connect(indoorReturn);
  outdoorReturn.connect(muffleFilter);
  indoorReturn.connect(muffleFilter);
  buses.music.connect(musicReverbSend);
  musicReverbSend.connect(indoorReverb);
  whenBufferReady('ir_outdoor', 0, (buf: AudioBuffer): void => {
    outdoorReverb.buffer = buf;
  });
  whenBufferReady('ir_shed', 0, (buf: AudioBuffer): void => {
    indoorReverb.buffer = buf;
  });
  const connectToBus = (node: AudioNode, bus: string | undefined): void => {
    const name: GainBus =
      bus === 'near' || bus === 'amb' || bus === 'dry' || bus === 'music' ? bus : 'world';
    node.connect(buses[name]);
  };
  return {
    makeGain,
    masterIn,
    masterVolumeGain,
    muffleFilter,
    pauseFadeGain,
    buses,
    musicDuckGain,
    outdoorSend,
    indoorSend,
    outdoorReverb,
    indoorReverb,
    connectToBus,
  };
}
