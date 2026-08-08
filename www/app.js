import { LRCParser } from '../core/parsers/lrc-parser.js';
import { AudioEngine } from '../core/audio/audio-engine.js';
import { VideoPreview } from '../core/video/video-preview.js';
import { PitchDetector } from '../core/audio/pitch-detector.js';

/**
 * Convertit un chemin de fichier disque local en URL exploitable par la WebView
 * Android (via Capacitor.convertFileSrc). Remplace l'ancienne version Electron
 * qui construisait une URL file:// directe (bloquée par la sandbox WebView).
 */
function toFileUrl(filePath) {
  return window.toWebViewUrl(filePath);
}

class App {
  constructor() {
    this.audioEngine = new AudioEngine();
    this.preview = new VideoPreview('preview-canvas');

    // Fichiers
    this.audioPath = null;
    this.lrcPath = null;
    this.bgPath = null;
    this.bgType = 'color';

    // Police personnalisée (.otf / .ttf) pour les paroles
    this.customFontPath = null;
    this.customFontFamily = null;

    // Police personnalisée (.otf / .ttf) pour le texte libre
    this.customTextFontPath = null;
    this.customTextFontFamily = null;

    // État
    this.lyrics = [];
    this.duration = 0;
    this.isExporting = false;

    // Notes réelles détectées
    this.noteSegments = null;
    this.noteSegmentsAudioPath = null;

    this.initUI();
    this.initPreviewLoop();
  }

  initUI() {
    // Boutons import
    document.getElementById('btn-import-audio').addEventListener('click', () => this.importAudio());
    document.getElementById('btn-import-lrc').addEventListener('click', () => this.importLRC());
    document.getElementById('btn-import-bg').addEventListener('click', () => this.importBackground());
    document.getElementById('btn-import-font').addEventListener('click', () => this.importFont());
    document.getElementById('btn-reset-font').addEventListener('click', () => this.resetFont());
    document.getElementById('btn-import-customtext-font').addEventListener('click', () => this.importCustomTextFont());
    document.getElementById('btn-reset-customtext-font').addEventListener('click', () => this.resetCustomTextFont());

    // Contrôles texte
    this.bindTextControls();

    // Contrôles fond
    this.bindBackgroundControls();

    // Contrôles waveform
    this.bindWaveformControls();

    // Contrôles notes
    this.bindNotesControls();

    // Contrôles texte personnalisé
    this.bindCustomTextControls();

    // Playback
    document.getElementById('btn-play').addEventListener('click', () => this.play());
    document.getElementById('btn-pause').addEventListener('click', () => this.pause());
    document.getElementById('btn-stop').addEventListener('click', () => this.stop());

    // Timeline
    const timeline = document.getElementById('timeline');
    timeline.addEventListener('input', (e) => {
      const time = (e.target.value / 100) * this.duration;
      this.seek(time);
    });
    timeline.addEventListener('change', (e) => {
      const time = (e.target.value / 100) * this.duration;
      this.audioEngine.seek(time);
      this.preview.seek(time);
    });

    // Export
    document.getElementById('btn-export').addEventListener('click', () => this.exportVideo());

    // Progress export
    window.nativeAPI.onExportProgress((event, progress) => {
      this.updateExportProgress(progress);
    });
  }

  bindTextControls() {
    const updateStyle = () => {
      this.preview.setTextStyle({
        font: this.customFontFamily || document.getElementById('font-family').value,
        size: parseInt(document.getElementById('font-size').value),
        weight: document.getElementById('font-weight').value,
        color: document.getElementById('font-color').value,
        borderColor: document.getElementById('border-color').value,
        borderWidth: parseInt(document.getElementById('border-width').value),
        alignment: document.getElementById('text-align').value,
        position: document.getElementById('text-position').value
      });
      document.getElementById('size-value').textContent = document.getElementById('font-size').value;
    };
    this._updateTextStyle = updateStyle;

    ['font-family', 'font-size', 'font-weight', 'font-color', 'border-color', 'border-width', 'text-align', 'text-position']
      .forEach(id => document.getElementById(id).addEventListener('input', updateStyle));

    updateStyle();
  }

  /**
   * Ouvre un sélecteur de fichier pour importer une police .otf/.ttf,
   * la charge dynamiquement (FontFace API) pour l'aperçu Canvas,
   * et conserve son chemin disque pour l'export FFmpeg (drawtext fontfile).
   */
  async importFont() {
    const result = await window.nativeAPI.openFile({
      properties: ['openFile'],
      filters: [
        { name: 'Polices', extensions: ['otf', 'ttf'] }
      ]
    });

    if (result.canceled || result.filePaths.length === 0) return;

    const fontPath = result.filePaths[0];
    const fileName = fontPath.split(/[\\/]/).pop();
    // Nom de famille unique dérivé du fichier pour ne pas entrer en conflit
    // avec les polices système déjà présentes dans document.fonts.
    const familyName = 'CustomLyricsFont-' + fileName.replace(/[^a-zA-Z0-9]/g, '');

    try {
      const fontFace = new FontFace(familyName, `url('${toFileUrl(fontPath)}')`);
      const loaded = await fontFace.load();
      document.fonts.add(loaded);

      this.customFontPath = fontPath;
      this.customFontFamily = familyName;

      document.getElementById('font-name').textContent = fileName;
      document.getElementById('font-info').classList.remove('hidden');
      document.getElementById('font-family').disabled = true;

      if (this._updateTextStyle) this._updateTextStyle();
    } catch (err) {
      alert('Erreur lors du chargement de la police: ' + err.message);
    }
  }

  resetFont() {
    this.customFontPath = null;
    this.customFontFamily = null;
    document.getElementById('font-info').classList.add('hidden');
    document.getElementById('font-family').disabled = false;
    if (this._updateTextStyle) this._updateTextStyle();
  }

  /**
   * Équivalent de importFont() mais pour la police du texte personnalisé
   * (overlay libre), indépendante de celle des paroles.
   */
  async importCustomTextFont() {
    const result = await window.nativeAPI.openFile({
      properties: ['openFile'],
      filters: [
        { name: 'Polices', extensions: ['otf', 'ttf'] }
      ]
    });

    if (result.canceled || result.filePaths.length === 0) return;

    const fontPath = result.filePaths[0];
    const fileName = fontPath.split(/[\\/]/).pop();
    const familyName = 'CustomFreeTextFont-' + fileName.replace(/[^a-zA-Z0-9]/g, '');

    try {
      const fontFace = new FontFace(familyName, `url('${toFileUrl(fontPath)}')`);
      const loaded = await fontFace.load();
      document.fonts.add(loaded);

      this.customTextFontPath = fontPath;
      this.customTextFontFamily = familyName;

      document.getElementById('customtext-font-name').textContent = fileName;
      document.getElementById('customtext-font-info').classList.remove('hidden');
      document.getElementById('customtext-font').disabled = true;

      if (this._updateCustomTextStyle) this._updateCustomTextStyle();
    } catch (err) {
      alert('Erreur lors du chargement de la police: ' + err.message);
    }
  }

  resetCustomTextFont() {
    this.customTextFontPath = null;
    this.customTextFontFamily = null;
    document.getElementById('customtext-font-info').classList.add('hidden');
    document.getElementById('customtext-font').disabled = false;
    if (this._updateCustomTextStyle) this._updateCustomTextStyle();
  }

  bindBackgroundControls() {
    const bgType = document.getElementById('bg-type');
    const bgColorWrap = document.getElementById('bg-color-wrapper');
    const bgBtn = document.getElementById('btn-import-bg');

    bgType.addEventListener('change', () => {
      const type = bgType.value;
      this.bgType = type;

      if (type === 'color') {
        bgColorWrap.classList.remove('hidden');
        bgBtn.classList.add('hidden');
        this.preview.setBackground('color', document.getElementById('bg-color').value);
      } else {
        bgColorWrap.classList.add('hidden');
        bgBtn.classList.remove('hidden');
        if (this.bgPath) {
          this.preview.setBackground(type, this.bgPath);
        }
      }
    });

    document.getElementById('bg-color').addEventListener('input', (e) => {
      if (this.bgType === 'color') {
        this.preview.setBackground('color', e.target.value);
      }
    });
  }

  bindWaveformControls() {
    const enabled = document.getElementById('waveform-enabled');
    const options = document.getElementById('waveform-options');

    const updateWaveform = () => {
      const isEnabled = enabled.checked;
      options.classList.toggle('hidden', !isEnabled);

      this.preview.setWaveform(isEnabled, {
        type: document.getElementById('waveform-type').value,
        color: document.getElementById('waveform-color').value,
        size: parseInt(document.getElementById('waveform-size').value),
        y: parseInt(document.getElementById('waveform-y').value)
      });
    };

    enabled.addEventListener('change', updateWaveform);
    ['waveform-type', 'waveform-color', 'waveform-size', 'waveform-y'].forEach(id => {
      document.getElementById(id).addEventListener('input', updateWaveform);
    });
  }

  bindNotesControls() {
    const enabled = document.getElementById('notes-enabled');
    const options = document.getElementById('notes-options');
    const status = document.getElementById('notes-status');

    const updatePosition = () => {
      this.preview.setNotePosition({
        x: parseInt(document.getElementById('notes-x').value),
        y: parseInt(document.getElementById('notes-y').value)
      });
    };

    const updateStyle = () => {
      this.preview.setNoteStyle({
        size: parseInt(document.getElementById('notes-size').value),
        color: document.getElementById('notes-color').value
      });
      document.getElementById('notes-size-value').textContent = document.getElementById('notes-size').value;
    };

    const toggleNotes = async () => {
      const isEnabled = enabled.checked;
      options.classList.toggle('hidden', !isEnabled);

      if (!isEnabled) {
        this.preview.setNotesEnabled(false);
        return;
      }

      if (!this.audioEngine.audioBuffer) {
        status.textContent = 'Importez un audio pour détecter les notes.';
        status.classList.remove('hidden');
        this.preview.setNotesEnabled(false);
        enabled.checked = false;
        options.classList.add('hidden');
        return;
      }

      status.textContent = 'Analyse des notes en cours...';
      status.classList.remove('hidden');
      updatePosition();
      updateStyle();

      // Laisse le texte "Analyse en cours..." s'afficher avant l'analyse
      // (synchrone et un peu lourde) pour ne pas donner l'impression que
      // l'interface est figée.
      await new Promise(r => setTimeout(r, 0));

      const segments = await this.getNoteSegments();
      this.preview.setNoteSegments(segments);
      this.preview.setNotesEnabled(true);

      status.textContent = `${segments.length} note(s) détectée(s).`;
    };

    enabled.addEventListener('change', toggleNotes);
    ['notes-x', 'notes-y'].forEach(id => {
      document.getElementById(id).addEventListener('input', updatePosition);
    });
    ['notes-size', 'notes-color'].forEach(id => {
      document.getElementById(id).addEventListener('input', updateStyle);
    });
  }

  bindCustomTextControls() {
    const enabled = document.getElementById('customtext-enabled');
    const options = document.getElementById('customtext-options');

    const updateCustomText = () => {
      this.preview.setCustomTextStyle({
        text: document.getElementById('customtext-content').value,
        font: this.customTextFontFamily || document.getElementById('customtext-font').value,
        size: parseInt(document.getElementById('customtext-size').value),
        color: document.getElementById('customtext-color').value
      });
      this.preview.setCustomTextPosition({
        x: parseInt(document.getElementById('customtext-x').value),
        y: parseInt(document.getElementById('customtext-y').value)
      });
      document.getElementById('customtext-size-value').textContent = document.getElementById('customtext-size').value;
    };
    this._updateCustomTextStyle = updateCustomText;

    enabled.addEventListener('change', () => {
      const isEnabled = enabled.checked;
      options.classList.toggle('hidden', !isEnabled);
      this.preview.setCustomTextEnabled(isEnabled);
      if (isEnabled) updateCustomText();
    });

    ['customtext-content', 'customtext-font', 'customtext-size', 'customtext-color', 'customtext-x', 'customtext-y']
      .forEach(id => document.getElementById(id).addEventListener('input', updateCustomText));

    updateCustomText();
  }

  /**
   * Retourne les segments de notes déjà analysés pour l'audio courant
   * (mise en cache pour éviter de relancer l'analyse à chaque fois :
   * une fois pour l'aperçu en direct, réutilisée à l'export si demandé).
   */
  async getNoteSegments() {
    if (this.noteSegments && this.noteSegmentsAudioPath === this.audioPath) {
      return this.noteSegments;
    }
    const segments = PitchDetector.analyze(this.audioEngine.audioBuffer);
    this.noteSegments = segments;
    this.noteSegmentsAudioPath = this.audioPath;
    return segments;
  }

  async importAudio() {
    const result = await window.nativeAPI.openFile({
      properties: ['openFile'],
      filters: [
        { name: 'Audio', extensions: ['mp3', 'wav', 'm4a', 'aac'] }
      ]
    });

    if (!result.canceled && result.filePaths.length > 0) {
      this.audioPath = result.filePaths[0];

      try {
        this.duration = await this.audioEngine.loadFile(this.audioPath);

        // Nouvel audio : les notes déjà détectées ne sont plus valables
        this.noteSegments = null;
        this.noteSegmentsAudioPath = null;
        const notesEnabled = document.getElementById('notes-enabled');
        if (notesEnabled.checked) {
          notesEnabled.checked = false;
          notesEnabled.dispatchEvent(new Event('change'));
        }

        // Métadonnées
        const meta = await window.nativeAPI.getMetadata(this.audioPath);
        const format = meta.format;

        document.getElementById('audio-name').textContent = this.audioPath.split('\\').pop();
        document.getElementById('audio-duration').textContent = this.formatDuration(this.duration);
        document.getElementById('audio-info').classList.remove('hidden');

        this.updateTimeDisplay();
        this.checkReady();
      } catch (err) {
        alert('Erreur lors du chargement audio: ' + err.message);
      }
    }
  }

  async importLRC() {
    const result = await window.nativeAPI.openFile({
      properties: ['openFile'],
      filters: [
        { name: 'Fichiers LRC', extensions: ['lrc'] },
        { name: 'Texte', extensions: ['txt'] }
      ]
    });

    if (!result.canceled && result.filePaths.length > 0) {
      this.lrcPath = result.filePaths[0];

      try {
        const response = await fetch(toFileUrl(this.lrcPath));
        const content = await response.text();

        const parsed = LRCParser.parse(content);
        this.lyrics = parsed.lyrics;
        this.preview.setLyrics(this.lyrics);

        document.getElementById('lrc-lines-count').textContent = this.lyrics.length;
        document.getElementById('lrc-info').classList.remove('hidden');

        this.checkReady();
      } catch (err) {
        alert('Erreur lors du chargement LRC: ' + err.message);
      }
    }
  }

  async importBackground() {
    const type = document.getElementById('bg-type').value;
    const extensions = type === 'image' 
      ? ['jpg', 'jpeg', 'png', 'webp'] 
      : ['mp4'];

    const result = await window.nativeAPI.openFile({
      properties: ['openFile'],
      filters: [
        { name: type === 'image' ? 'Images' : 'Vidéos', extensions }
      ]
    });

    if (!result.canceled && result.filePaths.length > 0) {
      this.bgPath = result.filePaths[0];
      this.preview.setBackground(type, this.bgPath);

      document.getElementById('bg-info').textContent = this.bgPath.split('\\').pop();
      document.getElementById('bg-info').classList.remove('hidden');
    }
  }

  checkReady() {
    const ready = this.audioPath && this.lyrics.length > 0;
    document.getElementById('btn-play').disabled = !ready;
    document.getElementById('btn-pause').disabled = !ready;
    document.getElementById('btn-stop').disabled = !ready;
    document.getElementById('timeline').disabled = !ready;
    document.getElementById('btn-export').disabled = !ready || this.isExporting;

    if (ready) {
      document.getElementById('preview-overlay').classList.add('hidden');
    }
  }

  play() {
    if (!this.audioEngine.isPlaying) {
      this.audioEngine.play();
      this.audioEngine.onTimeUpdate = (time) => {
        this.currentTime = time;
        this.preview.seek(time);
        this.updateTimeDisplay();
        document.getElementById('timeline').value = (time / this.duration) * 100;
      };
    }
  }

  pause() {
    this.audioEngine.pause();
  }

  stop() {
    this.audioEngine.stop();
    this.preview.seek(0);
    document.getElementById('timeline').value = 0;
    this.updateTimeDisplay();
  }

  seek(time) {
    this.preview.seek(time);
    this.updateTimeDisplay();
  }

  updateTimeDisplay() {
    const current = this.audioEngine.getCurrentTime();
    document.getElementById('time-display').textContent = 
      `${this.formatDuration(current)} / ${this.formatDuration(this.duration)}`;
  }

  formatDuration(seconds) {
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    return `${m.toString().padStart(2,'0')}:${s.toString().padStart(2,'0')}`;
  }

  initPreviewLoop() {
    const loop = () => {
      // Mettre à jour les données audio pour la waveform
      if (this.audioEngine.isPlaying && this.audioEngine.analyser) {
        const data = this.audioEngine.getAnalyserData();
        this.preview.setAudioData(data);
      }

      this.preview.render();
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  /**
   * Affiche la modal posant les deux questions avant chaque export
   * (musique ou non, analyse des notes réelles ou non) et résout avec
   * les choix de l'utilisateur, ou null si l'export est annulé.
   */
  askExportOptions() {
    return new Promise((resolve) => {
      const modal = document.getElementById('export-options-modal');
      const confirmBtn = document.getElementById('btn-export-confirm');
      const cancelBtn = document.getElementById('btn-export-cancel');
      const buttons = Array.from(modal.querySelectorAll('.btn-choice'));
      const choices = { withMusic: null, analyzeNotes: null };

      buttons.forEach(btn => btn.classList.remove('selected'));
      confirmBtn.disabled = true;

      const onChoiceClick = (e) => {
        const btn = e.currentTarget;
        const field = btn.dataset.field;
        choices[field] = btn.dataset.value === 'true';

        modal.querySelectorAll(`.btn-choice[data-field="${field}"]`)
          .forEach(b => b.classList.remove('selected'));
        btn.classList.add('selected');

        confirmBtn.disabled = !(choices.withMusic !== null && choices.analyzeNotes !== null);
      };

      const cleanup = () => {
        buttons.forEach(btn => btn.removeEventListener('click', onChoiceClick));
        confirmBtn.removeEventListener('click', onConfirm);
        cancelBtn.removeEventListener('click', onCancel);
        modal.classList.add('hidden');
      };

      const onConfirm = () => {
        cleanup();
        resolve({ withMusic: choices.withMusic, analyzeNotes: choices.analyzeNotes });
      };
      const onCancel = () => {
        cleanup();
        resolve(null);
      };

      buttons.forEach(btn => btn.addEventListener('click', onChoiceClick));
      confirmBtn.addEventListener('click', onConfirm);
      cancelBtn.addEventListener('click', onCancel);

      modal.classList.remove('hidden');
    });
  }

  async exportVideo() {
    if (this.isExporting) return;

    // On demande toujours d'abord si on exporte avec ou sans musique, et si
    // on analyse/affiche les notes réelles du son, avant de choisir le fichier.
    const exportChoices = await this.askExportOptions();
    if (!exportChoices) return;

    const result = await window.nativeAPI.saveFile({
      defaultPath: 'video_lyrics.mp4',
      filters: [
        { name: 'MP4', extensions: ['mp4'] }
      ]
    });

    if (result.canceled) return;

    this.isExporting = true;
    this.checkReady();

    const progressContainer = document.getElementById('export-progress');
    const progressFill = progressContainer.querySelector('.progress-fill');
    const progressText = progressContainer.querySelector('.progress-text');
    progressContainer.classList.remove('hidden');
    progressFill.style.width = '0%';
    progressText.textContent = 'Préparation du rendu...';

    const resolution = document.getElementById('export-resolution').value.split('x');
    const width = parseInt(resolution[0]);
    const height = parseInt(resolution[1]);
    const fps = parseInt(document.getElementById('export-fps').value);

    // Style du texte utilisé pour le rendu Canvas (identique à l'aperçu),
    // y compris la police personnalisée importée si elle est active.
    const textStyle = {
      font: this.customFontFamily || document.getElementById('font-family').value,
      size: parseInt(document.getElementById('font-size').value),
      weight: document.getElementById('font-weight').value,
      color: document.getElementById('font-color').value,
      borderColor: document.getElementById('border-color').value,
      borderWidth: parseInt(document.getElementById('border-width').value),
      alignment: document.getElementById('text-align').value,
      position: document.getElementById('text-position').value
    };

    let tempDir = null;
    let notesDir = null;
    let customTextDir = null;

    try {
      progressText.textContent = 'Rendu des paroles (police, arabe, etc.)...';

      // Chaque ligne de paroles est dessinée par le Canvas (comme l'aperçu) puis
      // exportée en PNG transparent. FFmpeg superpose ensuite ces images plutôt que
      // de redessiner le texte lui-même : ça garantit un rendu identique à l'aperçu,
      // quel que soit le script (arabe, etc.), la police, ou les ligatures.
      const linesForExport = this.lyrics.map((l, i) => {
        const end = l.endTime || (this.lyrics[i + 1] ? this.lyrics[i + 1].startTime : this.duration);
        return { text: l.text, start: l.startTime, end };
      });

      const images = linesForExport.map((l, i) => ({
        index: i,
        dataUrl: VideoPreview.renderLyricLineToDataURL(l.text, textStyle, width, height)
      }));

      const { dir, paths } = await window.nativeAPI.saveLyricImages(images);
      tempDir = dir;

      const lyricsImages = linesForExport.map((l, i) => ({
        path: paths[i],
        start: l.start,
        end: l.end
      }));

      // Analyse des notes réelles du son, uniquement si l'utilisateur l'a
      // demandé (l'analyse et les images supplémentaires ajoutent du temps
      // d'export, d'où la question posée avant chaque export). Réutilise
      // l'analyse déjà faite pour l'aperçu en direct si elle est disponible.
      let notesImages = [];
      if (exportChoices.analyzeNotes) {
        progressText.textContent = 'Analyse des notes réelles du son...';

        const segments = await this.getNoteSegments();
        const noteImages = segments.map((seg, i) => ({
          index: i,
          dataUrl: VideoPreview.renderNoteSegmentToDataURL(seg.note, width, height, this.preview.notePosition, this.preview.noteStyle)
        }));

        if (noteImages.length > 0) {
          const savedNotes = await window.nativeAPI.saveLyricImages(noteImages);
          notesDir = savedNotes.dir;
          notesImages = segments.map((seg, i) => ({
            path: savedNotes.paths[i],
            start: seg.start,
            end: seg.end
          }));
        }
      }

      // Texte personnalisé (overlay libre) : une seule image, affichée sur
      // toute la durée de la vidéo, comme pour un fond fixe.
      let customTextImages = [];
      if (this.preview.customTextEnabled && this.preview.customText.text) {
        progressText.textContent = 'Rendu du texte personnalisé...';

        const dataUrl = VideoPreview.renderCustomTextToDataURL(
          this.preview.customText.text,
          this.preview.customText,
          width,
          height,
          this.preview.customTextPosition
        );

        const savedCustomText = await window.nativeAPI.saveLyricImages([{ index: 0, dataUrl }]);
        customTextDir = savedCustomText.dir;
        customTextImages = [{ path: savedCustomText.paths[0], start: 0, end: this.duration }];
      }

      progressText.textContent = 'Préparation du rendu vidéo...';

      const exportResult = await window.nativeAPI.exportVideo({
        audioPath: this.audioPath,
        outputPath: result.filePath,
        width,
        height,
        fps,
        duration: this.duration,
        backgroundType: this.bgType,
        backgroundPath: this.bgPath,
        bgColor: document.getElementById('bg-color').value.replace('#', ''),
        lyricsImages,
        notesImages,
        customTextImages,
        withMusic: exportChoices.withMusic
      });

      progressFill.style.width = '100%';
      progressText.textContent = 'Export terminé !';

      setTimeout(() => {
        progressContainer.classList.add('hidden');
      }, 3000);

    } catch (err) {
      progressText.textContent = 'Erreur: ' + (err.error || err.message);
      console.error(err);
    } finally {
      if (tempDir) {
        window.nativeAPI.cleanupTemp(tempDir).catch(() => {});
      }
      if (notesDir) {
        window.nativeAPI.cleanupTemp(notesDir).catch(() => {});
      }
      if (customTextDir) {
        window.nativeAPI.cleanupTemp(customTextDir).catch(() => {});
      }
      this.isExporting = false;
      this.checkReady();
    }
  }

  updateExportProgress(progress) {
    const percent = progress.percent ? Math.round(progress.percent) : 0;
    const fill = document.querySelector('.progress-fill');
    const text = document.querySelector('.progress-text');
    if (fill) fill.style.width = percent + '%';
    if (text) text.textContent = `Rendu en cours... ${percent}%`;
  }
}

// Démarrage
new App();
