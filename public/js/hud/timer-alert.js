/**
 * Alerta visual futurista exibido quando um timer zera.
 */
export class TimerAlert {
  constructor({ onDismiss } = {}) {
    this.root = document.getElementById('timerAlert');
    this.labelEl = document.getElementById('timerAlertLabel');
    this.closeBtn = document.getElementById('timerAlertClose');
    this.onDismiss = onDismiss;
    this.hideTimer = null;

    this.closeBtn?.addEventListener('click', () => this.hide());
  }

  show(label) {
    if (!this.root) return;
    this.labelEl.textContent = label ? `Timer de ${label}` : 'Timer finalizado';
    this.root.hidden = false;
    const box = this.root.querySelector('.timer-alert-box');
    box?.classList.remove('leaving');

    clearTimeout(this.hideTimer);
    this.hideTimer = setTimeout(() => this.hide(), 12000);
  }

  hide() {
    if (!this.root || this.root.hidden) return;
    const box = this.root.querySelector('.timer-alert-box');
    box?.classList.add('leaving');
    clearTimeout(this.hideTimer);
    setTimeout(() => {
      this.root.hidden = true;
      box?.classList.remove('leaving');
      this.onDismiss?.();
    }, 400);
  }
}
