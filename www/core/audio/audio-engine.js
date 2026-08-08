/**
 * Moteur audio utilisant Web Audio API
 * Gère la lecture, la pause, le seek et l'analyse pour la waveform
 */

export class AudioEngine {
  constructor() {
    this.audioContext = null;
    this.audioBuffer = null;
    this.sourceNode = null;
    this.gainNode = null;
    this.analyser = null;
    this.startTime = 0;
    this.pauseTime = 0;
    this.isPlaying = false;
    this.duration = 0;
    this.onTimeUpdate = null;
    this.animationFrame = null;
  }

  async loadFile(filePath) {
    // Pour Electron, on charge via fetch sur file://
    const response = await fetch(window.toWebViewUrl(filePath));
    const arrayBuffer = await response.arrayBuffer();

    if (!this.audioContext) {
      this.audioContext = new AudioContext();
    }

    this.audioBuffer = await this.audioContext.decodeAudioData(arrayBuffer);
    this.duration = this.audioBuffer.duration;
    this.pauseTime = 0;

    return this.duration;
  }

  play() {
    if (!this.audioBuffer) return;

    this.sourceNode = this.audioContext.createBufferSource();
    this.sourceNode.buffer = this.audioBuffer;

    this.gainNode = this.audioContext.createGain();
    this.gainNode.gain.value = 1.0;

    this.analyser = this.audioContext.createAnalyser();
    this.analyser.fftSize = 2048;
    this.analyser.smoothingTimeConstant = 0.8;

    this.sourceNode.connect(this.analyser);
    this.analyser.connect(this.gainNode);
    this.gainNode.connect(this.audioContext.destination);

    this.sourceNode.start(0, this.pauseTime);
    this.startTime = this.audioContext.currentTime - this.pauseTime;
    this.isPlaying = true;

    this._scheduleTimeUpdates();

    this.sourceNode.onended = () => {
      if (this.isPlaying) {
        this.isPlaying = false;
        this.pauseTime = 0;
      }
    };
  }

  pause() {
    if (!this.isPlaying) return;
    this.pauseTime = this.getCurrentTime();
    this.sourceNode.stop();
    this.isPlaying = false;
    cancelAnimationFrame(this.animationFrame);
  }

  stop() {
    if (this.sourceNode) {
      try { this.sourceNode.stop(); } catch(e) {}
    }
    this.isPlaying = false;
    this.pauseTime = 0;
    cancelAnimationFrame(this.animationFrame);
  }

  seek(time) {
    const wasPlaying = this.isPlaying;
    this.stop();
    this.pauseTime = Math.max(0, Math.min(time, this.duration));
    if (wasPlaying) this.play();
  }

  getCurrentTime() {
    if (!this.isPlaying) return this.pauseTime;
    return this.audioContext.currentTime - this.startTime;
  }

  getAnalyserData() {
    if (!this.analyser) return new Uint8Array(0);
    const data = new Uint8Array(this.analyser.frequencyBinCount);
    this.analyser.getByteFrequencyData(data);
    return data;
  }

  getWaveformData() {
    if (!this.analyser) return new Uint8Array(0);
    const data = new Uint8Array(this.analyser.frequencyBinCount);
    this.analyser.getByteTimeDomainData(data);
    return data;
  }

  _scheduleTimeUpdates() {
    const update = () => {
      if (!this.isPlaying) return;
      if (this.onTimeUpdate) {
        this.onTimeUpdate(this.getCurrentTime());
      }
      this.animationFrame = requestAnimationFrame(update);
    };
    this.animationFrame = requestAnimationFrame(update);
  }

  dispose() {
    this.stop();
    if (this.audioContext) {
      this.audioContext.close();
    }
  }
}
