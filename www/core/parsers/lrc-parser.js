/**
 * Parseur de fichiers LRC
 * Format: [mm:ss.xx] Texte de la ligne
 * Supporte aussi [mm:ss.xxx] et tags ID [ar:], [ti:], etc.
 */

export class LRCParser {
  static parse(content) {
    const lines = content.split(/\r?\n/);
    const lyrics = [];
    const metadata = {};

    const timeRegex = /\[(\d{1,2}):(\d{2})\.(\d{2,3})\]/g;
    const metaRegex = /\[(\w+):(.*?)\]/;

    lines.forEach(line => {
      line = line.trim();
      if (!line) return;

      // Métadonnées
      const metaMatch = line.match(metaRegex);
      if (metaMatch && !line.match(timeRegex)) {
        metadata[metaMatch[1]] = metaMatch[2];
        return;
      }

      // Timestamps multiples sur une ligne
      const times = [];
      let match;
      while ((match = timeRegex.exec(line)) !== null) {
        const min = parseInt(match[1], 10);
        const sec = parseInt(match[2], 10);
        const ms = parseInt(match[3].padEnd(3, '0'), 10);
        times.push(min * 60 + sec + ms / 1000);
      }

      if (times.length > 0) {
        const text = line.replace(/\[\d{1,2}:\d{2}\.\d{2,3}\]/g, '').trim();
        times.forEach(time => {
          lyrics.push({ startTime: time, text, endTime: null });
        });
      }
    });

    // Trier par temps
    lyrics.sort((a, b) => a.startTime - b.startTime);

    // Calculer les endTime
    for (let i = 0; i < lyrics.length - 1; i++) {
      lyrics[i].endTime = lyrics[i + 1].startTime;
    }

    return { lyrics, metadata };
  }

  static formatTime(seconds) {
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    const ms = Math.floor((seconds % 1) * 100);
    return `${m.toString().padStart(2,'0')}:${s.toString().padStart(2,'0')}.${ms.toString().padStart(2,'0')}`;
  }
}
