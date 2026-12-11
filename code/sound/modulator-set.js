// Microtonal Fabric
//
// Copyright (c) Sergey A Kryukov, 2017-2021
//
// http://www.SAKryukov.org
// http://www.codeproject.com/Members/SAKryukov
// https://github.com/SAKryukov
// https://github.com/SAKryukov/microtonal-fabric

class ModulatorSet {

    #implementation = { isFmEnabled: true, isAmEnabled: true, fmMasterDepth: 1, amMasterDepth: 1 };

    constructor(audioContext, soundSourceFrequency) {
        if (audioContext)
            this.context = audioContext;
        this.#implementation.soundSourceFrequency = soundSourceFrequency; // undefined for absolute-frequency modulator
        this.#implementation.frequencyModulatorList = [];
        this.#implementation.amplitudeModulatorList = [];
        this.#implementation.applyMasterDepth = (masterDepthNode, isEnabled, masterDepth) => {
            if (!masterDepthNode) return;
            const value = isEnabled ? masterDepth : 0;
            if (this.context && this.context.state != "closed")
                masterDepthNode.gain.setTargetAtTime(
                    value, this.context.currentTime, soundDefinitionSet.playControl.parameterSmoothing);
            else
                masterDepthNode.gain.value = value;
        }; //this.#implementation.applyMasterDepth
        this.#implementation.populate = (modulatorList, isFrequencyModulation, modulationData) => {
            for (let modulator of modulatorList)
                modulator.deactivate(); // stop and disconnect, otherwise replaced modulators keep running and accumulate
            modulatorList.splice(0);
            for (let dataElement of modulationData.modes) {
                let frequency = dataElement.frequency;
                if (soundSourceFrequency)
                    frequency *= soundSourceFrequency;
                const modulator = new Modulator(this.context);
                modulator.depth = dataElement.depth;
                modulator.frequency = frequency;
                modulatorList.push(modulator);
            } //loop
            // remember the user's master depth and re-apply it honoring the current enabled state,
            // so repopulating never silently re-enables a disabled modulation or resets the depth:
            if (isFrequencyModulation) {
                this.#implementation.fmMasterDepth = modulationData.masterDepth;
                this.#implementation.applyMasterDepth(
                    this.#implementation.frequencyModulatatioMasterDepth,
                    this.#implementation.isFmEnabled, this.#implementation.fmMasterDepth);
            } else {
                this.#implementation.amMasterDepth = modulationData.masterDepth;
                this.#implementation.applyMasterDepth(
                    this.#implementation.amplitudeModulatatioMasterDepth,
                    this.#implementation.isAmEnabled, this.#implementation.amMasterDepth);
            } //if
        } //this.#implementation.populate
        this.#implementation.baseDeactivate = _ => {
            for (let modulatorList of [this.#implementation.frequencyModulatorList, this.#implementation.amplitudeModulatorList]) {
                for (let modulator of modulatorList)
                    modulator.deactivate();
                modulatorList.splice(0);
            } //loop
            if (this.#implementation.frequencyModulatatioMasterDepth)
                this.#implementation.frequencyModulatatioMasterDepth.disconnect();
            if (this.#implementation.amplitudeModulatatioMasterDepth)
                this.#implementation.amplitudeModulatatioMasterDepth.disconnect();
        }; //baseDeactivate
    } //constructor

    // interface:

    set frequencyModulationData(dataset) {
        this.#implementation.populate(this.#implementation.frequencyModulatorList, true, dataset);
    } //set frequencyModulationData
    set amplitudeModulationData(dataset) {
        this.#implementation.populate(this.#implementation.amplitudeModulatorList, false, dataset);
    } //set amplitudeModulationData

    connectToAudioParameters(frequencyAudioParameter, amplitudeAudioParameter) {
        this.#implementation.frequencyAudioParameter = frequencyAudioParameter;
        this.#implementation.amplitudeAudioParameter = amplitudeAudioParameter;
        const connectTo = (list, masterDepthMode, audioParameter) => {
            for (let modulator of list)
                modulator.connect(masterDepthMode);
            masterDepthMode.connect(audioParameter);
        } //connectTo
        if (frequencyAudioParameter) {
            if (!this.#implementation.frequencyModulatatioMasterDepth) {
                this.#implementation.frequencyModulatatioMasterDepth = new GainNode(this.context, { gain: 1 });
                this.#implementation.applyMasterDepth(
                    this.#implementation.frequencyModulatatioMasterDepth,
                    this.#implementation.isFmEnabled, this.#implementation.fmMasterDepth);
            } //if
            connectTo(this.#implementation.frequencyModulatorList, this.#implementation.frequencyModulatatioMasterDepth, frequencyAudioParameter);
        } //if
        if (amplitudeAudioParameter) {
            if (!this.#implementation.amplitudeModulatatioMasterDepth) {
                this.#implementation.amplitudeModulatatioMasterDepth = new GainNode(this.context, { gain: 1 });
                this.#implementation.applyMasterDepth(
                    this.#implementation.amplitudeModulatatioMasterDepth,
                    this.#implementation.isAmEnabled, this.#implementation.amMasterDepth);
            } //if
            connectTo(this.#implementation.amplitudeModulatorList, this.#implementation.amplitudeModulatatioMasterDepth, amplitudeAudioParameter);
        } //if
    } //connectToAudioParameters

    set frequencyModulationEnable(enable) {
        this.#implementation.isFmEnabled = enable;
        this.#implementation.applyMasterDepth(
            this.#implementation.frequencyModulatatioMasterDepth, enable, this.#implementation.fmMasterDepth);
    } //set frequencyModulationEnable
    get frequencyModulationEnable() { return this.#implementation.isFmEnabled; }

    set amplitudeModulationEnable(enable) {
        this.#implementation.isAmEnabled = enable;
        this.#implementation.applyMasterDepth(
            this.#implementation.amplitudeModulatatioMasterDepth, enable, this.#implementation.amMasterDepth);
    } //set amplitudeModulationEnable
    get amplitudeModulationEnable() { return this.#implementation.isAmEnabled; }

    baseDeactivate() { this.#implementation.baseDeactivate(); }

} //class ModulatorSet
