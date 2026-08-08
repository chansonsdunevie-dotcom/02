/**
 * Moteur de rendu des visualisations audio
 * Types: bars, wave, circle, spectrum
 */

export class WaveformRenderer {
  constructor() {
    this.type = 'bars';
    this.color = '#00ff88';
    this.size = 150;
    this.positionY = 0.75;
  }

  render(ctx, width, height, audioData, currentTime) {
    if (!audioData || audioData.length === 0) return;

    const centerX = width / 2;
    const baseY = height * this.positionY;
    const barWidth = Math.max(2, (width * 0.8) / audioData.length);

    ctx.save();
    ctx.fillStyle = this.color;
    ctx.strokeStyle = this.color;

    switch (this.type) {
      case 'bars':
        this._renderBars(ctx, centerX, baseY, width, audioData, barWidth);
        break;
      case 'wave':
        this._renderWave(ctx, centerX, baseY, width, audioData);
        break;
      case 'circle':
        this._renderCircle(ctx, centerX, baseY, audioData);
        break;
      case 'spectrum':
        this._renderSpectrum(ctx, centerX, baseY, width, audioData, barWidth);
        break;
    }

    ctx.restore();
  }

  _renderBars(ctx, centerX, baseY, width, data, barWidth) {
    const maxBarHeight = this.size;
    const spacing = 2;
    const totalBars = Math.min(data.length, Math.floor(width * 0.8 / (barWidth + spacing)));
    const startX = centerX - (totalBars * (barWidth + spacing)) / 2;

    for (let i = 0; i < totalBars; i++) {
      const value = data[i] / 255;
      const barHeight = value * maxBarHeight;
      const x = startX + i * (barWidth + spacing);

      // Barre symétrique (haut et bas)
      ctx.globalAlpha = 0.8;
      ctx.fillRect(x, baseY - barHeight / 2, barWidth, barHeight);
    }
  }

  _renderWave(ctx, centerX, baseY, width, data) {
    const sliceWidth = (width * 0.8) / data.length;
    const amplitude = this.size / 2;
    const startX = centerX - (width * 0.4);

    ctx.beginPath();
    ctx.lineWidth = 3;
    ctx.globalAlpha = 0.9;

    for (let i = 0; i < data.length; i++) {
      const v = data[i] / 128.0;
      const y = baseY + (v - 1) * amplitude;
      const x = startX + i * sliceWidth;

      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }

    ctx.stroke();

    // Ligne de base
    ctx.globalAlpha = 0.3;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(startX, baseY);
    ctx.lineTo(startX + width * 0.8, baseY);
    ctx.stroke();
  }

  _renderCircle(ctx, centerX, baseY, data) {
    const radius = this.size / 2;
    const bars = 64;
    const step = Math.floor(data.length / bars);

    for (let i = 0; i < bars; i++) {
      const value = data[i * step] / 255;
      const angle = (i / bars) * Math.PI * 2;
      const barHeight = value * radius * 0.8;

      const x1 = centerX + Math.cos(angle) * radius;
      const y1 = baseY + Math.sin(angle) * radius;
      const x2 = centerX + Math.cos(angle) * (radius + barHeight);
      const y2 = baseY + Math.sin(angle) * (radius + barHeight);

      ctx.globalAlpha = 0.7;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }

    // Cercle central
    ctx.globalAlpha = 0.3;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(centerX, baseY, radius, 0, Math.PI * 2);
    ctx.stroke();
  }

  _renderSpectrum(ctx, centerX, baseY, width, data, barWidth) {
    const maxBarHeight = this.size;
    const spacing = 1;
    const totalBars = Math.min(data.length, Math.floor(width * 0.8 / (barWidth + spacing)));
    const startX = centerX - (totalBars * (barWidth + spacing)) / 2;

    for (let i = 0; i < totalBars; i++) {
      const value = data[i] / 255;
      const barHeight = value * maxBarHeight;
      const x = startX + i * (barWidth + spacing);

      // Dégradé de couleur selon la hauteur
      const hue = 120 + (value * 120);
      ctx.fillStyle = `hsl(${hue}, 80%, 60%)`;
      ctx.globalAlpha = 0.85;

      // Barre montante depuis le bas
      ctx.fillRect(x, baseY - barHeight, barWidth, barHeight);
    }
  }
}
