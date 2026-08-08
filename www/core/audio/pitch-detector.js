/**
 * Détection de hauteur (pitch) et conversion en notes musicales réelles
 * (ex: "A4", "C#3") à partir d'un AudioBuffer déjà décodé.
 *
 * Optimisations volontaires pour que l'analyse reste rapide et n'allonge
 * pas significativement le temps d'export :
 *  - le signal est sous-échantillonné avant l'autocorrélation (la hauteur
 *    d'une note ne nécessite pas la pleine résolution audio) ;
 *  - la recherche de période est bornée à la plage de fréquences utiles
 *    (80 Hz – 1500 Hz) au lieu de parcourir tout le buffer ;
 *  - les détections consécutives sur la même note sont fusionnées en un
 *    seul segment, ce qui limite aussi le nombre d'images superposées
 *    générées ensuite pour l'export vidéo.
 */

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export class PitchDetector {
  /**
   * Analyse l'AudioBuffer et retourne une liste de segments temporels
   * { start, end, note } où une hauteur stable a été détectée.
   */
  static analyze(audioBuffer, options = {}) {
    const targetRate = options.targetRate || 11025;
    const hopSeconds = options.hopSeconds || 0.15;
    const windowSeconds = options.windowSeconds || 0.09;
    const minFreq = options.minFreq || 80;
    const maxFreq = options.maxFreq || 1500;

    const sourceRate = audioBuffer.sampleRate;
    const source = audioBuffer.getChannelData(0);

    const decimation = Math.max(1, Math.round(sourceRate / targetRate));
    const effRate = sourceRate / decimation;

    const decimated = PitchDetector._decimate(source, decimation);

    const windowSize = Math.max(64, Math.round(windowSeconds * effRate));
    const hopSize = Math.max(1, Math.round(hopSeconds * effRate));

    const detections = [];
    for (let start = 0; start + windowSize <= decimated.length; start += hopSize) {
      const frame = decimated.subarray(start, start + windowSize);
      const freq = PitchDetector._autoCorrelate(frame, effRate, minFreq, maxFreq);
      const time = (start * decimation) / sourceRate;
      detections.push({ time, note: freq ? PitchDetector.frequencyToNote(freq) : null });
    }

    return PitchDetector._mergeIntoSegments(detections, hopSeconds);
  }

  /** Moyenne simple par blocs pour réduire la résolution avant l'autocorrélation. */
  static _decimate(source, factor) {
    if (factor <= 1) return source;
    const outLength = Math.floor(source.length / factor);
    const out = new Float32Array(outLength);
    for (let i = 0; i < outLength; i++) {
      let sum = 0;
      const base = i * factor;
      for (let k = 0; k < factor; k++) sum += source[base + k];
      out[i] = sum / factor;
    }
    return out;
  }

  /**
   * Autocorrélation bornée à la plage [minFreq, maxFreq] : ne cherche que
   * les décalages (lags) plausibles pour une note de musique, ce qui rend
   * l'analyse rapide même sur un morceau entier.
   */
  static _autoCorrelate(buf, sampleRate, minFreq, maxFreq) {
    const size = buf.length;

    let rms = 0;
    for (let i = 0; i < size; i++) rms += buf[i] * buf[i];
    rms = Math.sqrt(rms / size);
    if (rms < 0.01) return null; // silence ou bruit trop faible

    const minLag = Math.max(1, Math.floor(sampleRate / maxFreq));
    const maxLag = Math.min(size - 2, Math.ceil(sampleRate / minFreq));
    if (maxLag <= minLag) return null;

    const corrAt = (lag) => {
      let sum = 0;
      for (let i = 0; i < size - lag; i++) sum += buf[i] * buf[i + lag];
      return sum / (size - lag);
    };

    let bestLag = -1;
    let bestCorr = 0;
    for (let lag = minLag; lag <= maxLag; lag++) {
      const corr = corrAt(lag);
      if (corr > bestCorr) {
        bestCorr = corr;
        bestLag = lag;
      }
    }

    if (bestLag <= 0 || bestCorr < rms * rms * 0.35) return null;

    // Interpolation parabolique autour du pic pour affiner la fréquence
    const prev = bestLag > minLag ? corrAt(bestLag - 1) : bestCorr;
    const next = bestLag < maxLag ? corrAt(bestLag + 1) : bestCorr;
    const denom = prev + next - 2 * bestCorr;
    const shift = denom ? 0.5 * (prev - next) / denom : 0;

    const period = bestLag + shift;
    if (period <= 0) return null;

    return sampleRate / period;
  }

  /** Convertit une fréquence (Hz) en nom de note réelle avec octave, ex: "A4". */
  static frequencyToNote(freq) {
    const midi = Math.round(12 * Math.log2(freq / 440) + 69);
    const octave = Math.floor(midi / 12) - 1;
    const name = NOTE_NAMES[((midi % 12) + 12) % 12];
    return `${name}${octave}`;
  }

  /** Fusionne les détections consécutives de même note en segments temporels. */
  static _mergeIntoSegments(detections, hopSeconds) {
    const segments = [];
    let current = null;

    detections.forEach((d) => {
      if (!d.note) {
        if (current) { segments.push(current); current = null; }
        return;
      }
      if (current && current.note === d.note) {
        current.end = d.time + hopSeconds;
      } else {
        if (current) segments.push(current);
        current = { note: d.note, start: d.time, end: d.time + hopSeconds };
      }
    });
    if (current) segments.push(current);

    // Écarte les segments trop courts (fluctuations isolées) : garde le
    // nombre d'images superposées à l'export raisonnable.
    const minDuration = hopSeconds * 1.5;
    return segments.filter((s) => (s.end - s.start) >= minDuration);
  }
}
