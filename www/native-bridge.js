/**
 * Pont entre l'UI web (app.js, réutilisée depuis la version Electron) et le
 * monde natif Android, via un plugin Capacitor personnalisé ("NativeBridge").
 *
 * Reproduit volontairement la même forme d'API que window.electronAPI côté
 * Electron (canceled/filePaths/filePath, etc.) pour minimiser les
 * changements dans app.js, video-preview.js et audio-engine.js.
 */
import { registerPlugin, Capacitor } from '@capacitor/core';

const NativeBridge = registerPlugin('NativeBridge');

// Convertit un chemin de fichier local (retourné par le plugin natif) en URL
// que la WebView Android autorise à charger (audio, images, polices, vidéo de fond).
window.toWebViewUrl = function toWebViewUrl(filePath) {
  if (!filePath) return filePath;
  return Capacitor.convertFileSrc(filePath);
};

window.nativeAPI = {
  /**
   * Ouvre un sélecteur de fichier système (Storage Access Framework) et copie
   * le fichier choisi dans le stockage privé de l'app pour obtenir un chemin
   * disque stable exploitable par FFmpeg. Retourne la même forme que
   * dialog.showOpenDialog() côté Electron.
   */
  openFile: async (options) => {
    const extensions = (options?.filters || []).flatMap((f) => f.extensions || []);
    const res = await NativeBridge.openFile({ extensions });
    if (res.canceled) return { canceled: true, filePaths: [] };
    return { canceled: false, filePaths: [res.filePath] };
  },

  /**
   * "Enregistrer sous" : demande juste un nom de fichier, le rendu est écrit
   * dans le stockage privé de l'app puis copié vers le dossier public
   * "Téléchargements/LRC Lyrics Video Maker" à la fin de l'export (voir
   * NativeBridgePlugin côté Kotlin). Retourne { canceled, filePath }.
   */
  saveFile: async (options) => {
    const res = await NativeBridge.prepareSaveFile({
      defaultName: options?.defaultPath || 'video_lyrics.mp4'
    });
    if (res.canceled) return { canceled: true };
    return { canceled: false, filePath: res.filePath };
  },

  getMetadata: async (filePath) => {
    return await NativeBridge.getMetadata({ filePath });
  },

  saveLyricImages: async (images) => {
    return await NativeBridge.saveLyricImages({ images });
  },

  cleanupTemp: async (dir) => {
    return await NativeBridge.cleanupTemp({ dir });
  },

  exportVideo: async (options) => {
    return await NativeBridge.exportVideo(options);
  },

  onExportProgress: (callback) => {
    NativeBridge.addListener('exportProgress', (data) => callback(null, data));
  },

  removeExportProgress: () => {
    NativeBridge.removeAllListeners();
  }
};
