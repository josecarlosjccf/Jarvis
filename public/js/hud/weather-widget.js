/**
 * Widget flutuante de clima (Liquid Glass neon).
 * Recebe dados estruturados via evento WebSocket `jarvisWeather`.
 */
export class WeatherWidget {
  constructor() {
    this.root = document.getElementById('weatherWidget');
    this.iconEl = document.getElementById('weatherIcon');
    this.cityEl = document.getElementById('weatherCity');
    this.condEl = document.getElementById('weatherCond');
    this.tempEl = document.getElementById('weatherTemp');
    this.feelsEl = document.getElementById('weatherFeels');
    this.humEl = document.getElementById('weatherHum');
    this.precipEl = document.getElementById('weatherPrecip');
    this.daysEl = document.getElementById('weatherDays');
    this.closeBtn = document.getElementById('weatherClose');

    this.autoHideTimer = null;
    this.closeBtn?.addEventListener('click', () => this.hide());
  }

  show(data) {
    if (!this.root || !data) return;

    this.iconEl.textContent = data.icon || '🌡️';
    this.cityEl.textContent = data.city || '—';
    this.condEl.textContent = data.condition || '';
    this.tempEl.textContent = `${data.temperature ?? '--'}°`;
    this.feelsEl.textContent = `${data.feelsLike ?? '--'}°`;
    this.humEl.textContent = `${data.humidity ?? '--'}%`;
    this.precipEl.textContent = `${data.daily?.[0]?.precipProb ?? 0}%`;

    this.daysEl.innerHTML = '';
    for (const day of (data.daily || []).slice(0, 4)) {
      const el = document.createElement('div');
      el.className = 'weather-day';
      el.innerHTML = `
        <span class="wd-name">${day.weekday || ''}</span>
        <span class="wd-icon">${day.icon || '🌡️'}</span>
        <span class="wd-temp">${day.tMin}°/${day.tMax}°</span>
        <span class="wd-precip">💧${day.precipProb}%</span>
      `;
      this.daysEl.appendChild(el);
    }

    this.root.classList.remove('hiding');
    this.root.hidden = false;

    // Some suavemente após ~45s sem nova consulta.
    clearTimeout(this.autoHideTimer);
    this.autoHideTimer = setTimeout(() => this.hide(), 45000);
  }

  hide() {
    if (!this.root || this.root.hidden) return;
    this.root.classList.add('hiding');
    clearTimeout(this.autoHideTimer);
    setTimeout(() => {
      this.root.hidden = true;
      this.root.classList.remove('hiding');
    }, 420);
  }
}
