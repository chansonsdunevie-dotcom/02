/**
 * Moteur de rendu de l'aperçu vidéo sur Canvas
 * Dessine le fond, les paroles synchronisées et la waveform
 */

import { WaveformRenderer } from '../audio/waveform.js';

/**
 * Convertit un chemin de fichier disque local en URL exploitable par la WebView
 * Android (voir native-bridge.js / app.js).
 */
function toFileUrl(filePath) {
  return window.toWebViewUrl(filePath);
}

export class VideoPreview {
  constructor(canvasId) {
    this.canvas = document.getElementById(canvasId);
    this.ctx = this.canvas.getContext('2d');
    this.width = 1080;
    this.height = 1920;
    this.waveformRenderer = new WaveformRenderer();

    // État
    this.bgImage = null;
    this.bgVideo = null;
    this.lyrics = [];
    this.textStyle = {};
    this.waveformEnabled = false;
    this.currentTime = 0;
    this.audioData = null;

    // Notes réelles détectées (affichage optionnel dans l'aperçu ET l'export)
    this.notesEnabled = false;
    this.noteSegments = [];
    this.notePosition = { x: 50, y: 8 };
    this.noteStyle = { size: 49, color: '#00ff88' };

    // Texte personnalisé (overlay libre, affiché en continu, indépendant des paroles LRC)
    this.customTextEnabled = false;
    this.customText = { text: '', font: 'Arial', size: 60, color: '#ffcc00' };
    this.customTextPosition = { x: 50, y: 50 };

    // Fond par défaut
    this.bgColor = '#1a1a2e';
  }

  setBackground(type, source) {
    if (type === 'color') {
      this.bgColor = source;
      this.bgImage = null;
      this.bgVideo = null;
    } else if (type === 'image') {
      const img = new Image();
      img.onload = () => { this.bgImage = img; this.render(); };
      img.src = toFileUrl(source);
      this.bgVideo = null;
    } else if (type === 'video') {
      const vid = document.createElement('video');
      vid.src = toFileUrl(source);
      vid.loop = true;
      vid.muted = true;
      vid.play().catch(() => {});
      this.bgVideo = vid;
      this.bgImage = null;
    }
  }

  setLyrics(lyrics) {
    this.lyrics = lyrics || [];
  }

  setTextStyle(style) {
    this.textStyle = { ...this.textStyle, ...style };
  }

  setWaveform(enabled, options = {}) {
    this.waveformEnabled = enabled;
    if (enabled) {
      this.waveformRenderer.type = options.type || 'bars';
      this.waveformRenderer.color = options.color || '#00ff88';
      this.waveformRenderer.size = options.size || 150;
      this.waveformRenderer.positionY = (options.y || 75) / 100;
    }
  }

  setAudioData(data) {
    this.audioData = data;
  }

  /** Active/désactive l'affichage des notes détectées dans l'aperçu. */
  setNotesEnabled(enabled) {
    this.notesEnabled = enabled;
  }

  /** Fournit les segments de notes déjà analysés (voir PitchDetector.analyze). */
  setNoteSegments(segments) {
    this.noteSegments = segments || [];
  }

  /** Position du badge de note, en pourcentage de la largeur/hauteur (0-100). */
  setNotePosition(position) {
    this.notePosition = { ...this.notePosition, ...position };
  }

  /** Taille (px, référence largeur 1080) et couleur du badge de note. */
  setNoteStyle(style) {
    this.noteStyle = { ...this.noteStyle, ...style };
  }

  /** Active/désactive l'affichage du texte personnalisé (overlay libre). */
  setCustomTextEnabled(enabled) {
    this.customTextEnabled = enabled;
  }

  /** Contenu, police, taille (px, référence largeur 1080) et couleur du texte personnalisé. */
  setCustomTextStyle(style) {
    this.customText = { ...this.customText, ...style };
  }

  /** Position du texte personnalisé, en pourcentage de la largeur/hauteur (0-100). */
  setCustomTextPosition(position) {
    this.customTextPosition = { ...this.customTextPosition, ...position };
  }

  seek(time) {
    this.currentTime = time;
    if (this.bgVideo) {
      this.bgVideo.currentTime = time;
    }
  }

  render() {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;

    // 1. Fond
    ctx.clearRect(0, 0, w, h);

    if (this.bgVideo) {
      this._drawVideoBackground(ctx, w, h);
    } else if (this.bgImage) {
      this._drawImageBackground(ctx, w, h);
    } else {
      ctx.fillStyle = this.bgColor;
      ctx.fillRect(0, 0, w, h);
    }

    // 2. Paroles
    this._drawLyrics(ctx, w, h);

    // 3. Notes réelles détectées (si activé)
    if (this.notesEnabled) {
      this._drawNotes(ctx, w, h);
    }

    // 3b. Texte personnalisé (overlay libre, affiché en continu)
    if (this.customTextEnabled && this.customText.text) {
      VideoPreview.drawFreeText(ctx, w, h, this.customText.text, this.customText, this.customTextPosition);
    }

    // 4. Waveform
    if (this.waveformEnabled && this.audioData) {
      this.waveformRenderer.render(ctx, w, h, this.audioData, this.currentTime);
    }

    // 4. Overlay vignette pour le style
    const gradient = ctx.createLinearGradient(0, 0, 0, h);
    gradient.addColorStop(0, 'rgba(0,0,0,0.3)');
    gradient.addColorStop(0.5, 'rgba(0,0,0,0)');
    gradient.addColorStop(1, 'rgba(0,0,0,0.4)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, w, h);
  }

  _drawVideoBackground(ctx, w, h) {
    if (!this.bgVideo) return;
    const vid = this.bgVideo;
    const scale = Math.max(w / vid.videoWidth, h / vid.videoHeight);
    const dw = vid.videoWidth * scale;
    const dh = vid.videoHeight * scale;
    const dx = (w - dw) / 2;
    const dy = (h - dh) / 2;
    ctx.drawImage(vid, dx, dy, dw, dh);
  }

  _drawImageBackground(ctx, w, h) {
    if (!this.bgImage) return;
    const img = this.bgImage;
    const scale = Math.max(w / img.width, h / img.height);
    const dw = img.width * scale;
    const dh = img.height * scale;
    const dx = (w - dw) / 2;
    const dy = (h - dh) / 2;
    ctx.drawImage(img, dx, dy, dw, dh);
  }

  _drawLyrics(ctx, w, h) {
    if (!this.lyrics.length) return;

    // Trouver la ligne active
    const activeLine = this.lyrics.find((line, idx) => {
      const next = this.lyrics[idx + 1];
      const end = next ? next.startTime : this.currentTime + 10;
      return this.currentTime >= line.startTime && this.currentTime < end;
    });

    if (!activeLine) return;

    VideoPreview.drawLyricText(ctx, w, h, activeLine.text, this.textStyle);
  }

  /**
   * Dessine une ligne de paroles avec le style donné sur un contexte 2D quelconque.
   * Méthode statique et indépendante du temps : utilisée à la fois par l'aperçu
   * (ligne active courante) et par le rendu d'export image-par-image (une image PNG
   * par ligne, pour un rendu Canvas identique quel que soit le script utilisé,
   * y compris l'arabe et les autres écritures que FFmpeg ne sait pas mettre en forme).
   */
  static drawLyricText(ctx, w, h, text, textStyle) {
    if (!text) return;

    const style = textStyle || {};
    const fontSize = style.size || 48;
    const fontFamily = style.font || 'Arial';
    const fontWeight = style.weight || 'normal';
    const color = style.color || '#ffffff';
    const align = style.alignment || 'center';
    const pos = style.position || 'center';
    const borderColor = style.borderColor || '#000000';
    const borderWidth = style.borderWidth || 2;

    ctx.font = `${fontWeight} ${fontSize}px "${fontFamily}", Arial, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.direction = VideoPreview._isRTL(text) ? 'rtl' : 'ltr';

    // Position Y
    let y;
    if (pos === 'top') y = h * 0.15;
    else if (pos === 'bottom') y = h * 0.85;
    else y = h * 0.5;

    // Position X
    let x;
    if (align === 'center') x = w / 2;
    else if (align === 'left') x = 60;
    else x = w - 60;

    const maxWidth = w - 120;

    // Gestion multi-lignes
    const words = text.split(' ');
    const lines = [];
    let currentLine = '';

    words.forEach(word => {
      const test = currentLine + (currentLine ? ' ' : '') + word;
      if (ctx.measureText(test).width > maxWidth && currentLine) {
        lines.push(currentLine);
        currentLine = word;
      } else {
        currentLine = test;
      }
    });
    if (currentLine) lines.push(currentLine);

    const lineHeight = fontSize * 1.3;
    const totalHeight = lines.length * lineHeight;
    const startY = y - totalHeight / 2 + lineHeight / 2;

    lines.forEach((line, idx) => {
      const ly = startY + idx * lineHeight;

      // Contour
      if (borderWidth > 0) {
        ctx.strokeStyle = borderColor;
        ctx.lineWidth = borderWidth * 2;
        ctx.lineJoin = 'round';
        ctx.strokeText(line, x, ly);
      }

      // Ombre
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.fillText(line, x + 3, ly + 3);

      // Texte principal
      ctx.fillStyle = color;
      ctx.fillText(line, x, ly);
    });
  }

  /**
   * Détection simple d'un texte à écriture RTL (arabe, hébreu...) pour orienter
   * correctement l'alignement du Canvas (ctx.direction).
   */
  static _isRTL(text) {
    return /[\u0591-\u07FF\u200F\uFB1D-\uFDFD\uFE70-\uFEFC]/.test(text);
  }

  /**
   * Rend une ligne de paroles isolée sur un canvas transparent à la résolution
   * d'export demandée, et retourne un PNG en data URL. Utilisé pour générer les
   * images superposées par FFmpeg lors de l'export (voir app.js: exportVideo).
   */
  static renderLyricLineToDataURL(text, textStyle, width, height) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, width, height);
    VideoPreview.drawLyricText(ctx, width, height, text, textStyle);
    return canvas.toDataURL('image/png');
  }

  /**
   * Trouve le segment de note actif à l'instant courant et dessine son badge,
   * exactement comme les paroles actives (voir _drawLyrics).
   */
  _drawNotes(ctx, w, h) {
    if (!this.noteSegments.length) return;

    const active = this.noteSegments.find(
      (seg) => this.currentTime >= seg.start && this.currentTime < seg.end
    );
    if (!active) return;

    VideoPreview.drawNoteBadge(ctx, w, h, active.note, this.notePosition, this.noteStyle);
  }

  /**
   * Dessine un badge affichant la note réelle détectée (ex: "♪ A4") à la
   * position donnée (x, y en pourcentage de la largeur/hauteur, 0-100), avec
   * la taille et la couleur données (taille exprimée en px pour une largeur
   * de référence de 1080, mise à l'échelle ici selon la largeur réelle w
   * pour rester cohérente entre l'aperçu et les différentes résolutions
   * d'export). Utilisé pour l'aperçu optionnel et pour générer les images
   * superposées par FFmpeg lors de l'export (une image par segment de note,
   * voir app.js: exportVideo), afin de garantir un rendu identique.
   */
  static drawNoteBadge(ctx, w, h, note, position, style) {
    if (!note) return;

    const pos = position || { x: 50, y: 8 };
    const s = style || {};
    const fontSize = Math.round((s.size || 49) * (w / 1080));
    const color = s.color || '#00ff88';
    ctx.font = `700 ${fontSize}px 'Segoe UI', Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const label = `♪ ${note}`;
    const paddingX = fontSize * 0.7;
    const textWidth = ctx.measureText(label).width;
    const boxW = textWidth + paddingX * 2;
    const boxH = fontSize * 1.8;
    const x = (pos.x / 100) * w;
    const y = (pos.y / 100) * h;

    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    VideoPreview._roundRect(ctx, x - boxW / 2, y - boxH / 2, boxW, boxH, boxH / 2);
    ctx.fill();

    ctx.fillStyle = color;
    ctx.fillText(label, x, y + fontSize * 0.05);
  }

  static _roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  /**
   * Rend un segment de note isolé sur un canvas transparent à la résolution
   * d'export demandée, et retourne un PNG en data URL.
   */
  static renderNoteSegmentToDataURL(note, width, height, position, style) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, width, height);
    VideoPreview.drawNoteBadge(ctx, width, height, note, position, style);
    return canvas.toDataURL('image/png');
  }

  /**
   * Dessine un texte libre (police, taille, couleur au choix) centré sur le
   * point (x, y) donné en pourcentage de la largeur/hauteur (0-100). Les
   * retours à la ligne du texte (\n) sont respectés tels quels. La taille
   * est exprimée en px pour une largeur de référence de 1080 et mise à
   * l'échelle ici selon la largeur réelle w, pour rester cohérente entre
   * l'aperçu et les différentes résolutions d'export.
   */
  static drawFreeText(ctx, w, h, text, style, position) {
    if (!text) return;

    const s = style || {};
    const pos = position || { x: 50, y: 50 };
    const fontSize = (s.size || 60) * (w / 1080);
    const fontFamily = s.font || 'Arial';
    const color = s.color || '#ffffff';

    ctx.font = `${fontSize}px "${fontFamily}", Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.direction = VideoPreview._isRTL(text) ? 'rtl' : 'ltr';

    const x = (pos.x / 100) * w;
    const y = (pos.y / 100) * h;

    const lines = String(text).split('\n');
    const lineHeight = fontSize * 1.25;
    const totalHeight = lines.length * lineHeight;
    const startY = y - totalHeight / 2 + lineHeight / 2;

    lines.forEach((line, idx) => {
      const ly = startY + idx * lineHeight;

      // Ombre portée pour la lisibilité, comme pour les paroles.
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.fillText(line, x + 3, ly + 3);

      ctx.fillStyle = color;
      ctx.fillText(line, x, ly);
    });
  }

  /**
   * Rend le texte personnalisé sur un canvas transparent à la résolution
   * d'export demandée, et retourne un PNG en data URL (même principe que
   * renderLyricLineToDataURL / renderNoteSegmentToDataURL).
   */
  static renderCustomTextToDataURL(text, style, width, height, position) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, width, height);
    VideoPreview.drawFreeText(ctx, width, height, text, style, position);
    return canvas.toDataURL('image/png');
  }

  startRenderLoop(callback) {
    const loop = () => {
      this.render();
      if (callback) callback();
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }
}
