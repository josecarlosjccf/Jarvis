const MAX_FILES = 5;
const MAX_TOTAL_BYTES = 20 * 1024 * 1024;
const ALLOWED_EXTS = ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.heic', '.heif', '.pdf', '.csv', '.docx'];

function formatMb(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(1)}`;
}

function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function isSupportedFile(file) {
  if (file.type && file.type.startsWith('image/')) return true;
  const lower = (file.name || '').toLowerCase();
  return ALLOWED_EXTS.some((ext) => lower.endsWith(ext));
}

export class UploadManager {
  constructor({ onStateChange, onAnalysisComplete }) {
    this.onStateChange = onStateChange;
    this.onAnalysisComplete = onAnalysisComplete;

    this.dropZone = document.getElementById('dropZone');
    this.fileInput = document.getElementById('fileInput');
    this.uploadQuotaText = document.getElementById('uploadQuotaText');
    this.uploadQuotaBar = document.getElementById('uploadQuotaBar');
    this.uploadAlert = document.getElementById('uploadAlert');
    this.uploadChips = document.getElementById('uploadChips');
    this.uploadActions = document.getElementById('uploadActions');
    this.uploadPromptInput = document.getElementById('uploadPromptInput');
    this.analyzeBtn = document.getElementById('analyzeBtn');
    this.analysisResult = document.getElementById('analysisResult');

    this.files = []; // { file, previewUrl }
    this.#bindEvents();
    this.#render();
  }

  #bindEvents() {
    this.dropZone.addEventListener('click', () => this.fileInput.click());
    this.dropZone.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        this.fileInput.click();
      }
    });

    this.fileInput.addEventListener('change', (e) => {
      if (e.target.files?.length) {
        this.addFiles(Array.from(e.target.files));
        this.fileInput.value = '';
      }
    });

    this.dropZone.addEventListener('dragover', (e) => {
      e.preventDefault();
      this.dropZone.classList.add('dragover');
    });

    this.dropZone.addEventListener('dragleave', () => {
      this.dropZone.classList.remove('dragover');
    });

    this.dropZone.addEventListener('drop', (e) => {
      e.preventDefault();
      this.dropZone.classList.remove('dragover');
      if (e.dataTransfer?.files?.length) {
        this.addFiles(Array.from(e.dataTransfer.files));
      }
    });

    this.analyzeBtn.addEventListener('click', () => this.submitForAnalysis());
  }

  #showAlert(msg) {
    this.uploadAlert.textContent = msg;
    this.uploadAlert.hidden = false;
    clearTimeout(this.alertTimer);
    this.alertTimer = setTimeout(() => {
      this.uploadAlert.hidden = true;
    }, 4500);
  }

  addFiles(incoming) {
    const warnings = [];
    let currentBytes = this.files.reduce((sum, item) => sum + item.file.size, 0);

    for (const file of incoming) {
      if (!isSupportedFile(file)) {
        warnings.push(`Formato não aceito: ${file.name}`);
        continue;
      }
      if (this.files.length >= MAX_FILES) {
        warnings.push(`Limite de ${MAX_FILES} arquivos atingido. Excedentes ignorados.`);
        break;
      }
      if (currentBytes + file.size > MAX_TOTAL_BYTES) {
        warnings.push(`"${file.name}" excede o limite total de 20 MB.`);
        continue;
      }

      const previewUrl = file.type?.startsWith('image/') ? URL.createObjectURL(file) : null;
      this.files.push({ file, previewUrl });
      currentBytes += file.size;
    }

    if (warnings.length > 0) {
      this.#showAlert(warnings[0]);
    }
    this.#render();
  }

  removeFile(index) {
    const removed = this.files.splice(index, 1)[0];
    if (removed?.previewUrl) URL.revokeObjectURL(removed.previewUrl);
    this.#render();
  }

  #render() {
    const totalBytes = this.files.reduce((sum, item) => sum + item.file.size, 0);
    const pct = Math.min(100, (totalBytes / MAX_TOTAL_BYTES) * 100);

    this.uploadQuotaText.textContent = `${this.files.length}/${MAX_FILES} • ${formatMb(totalBytes)} / 20 MB`;
    this.uploadQuotaBar.style.width = `${pct}%`;
    this.uploadQuotaBar.classList.toggle('warn', pct > 85 || this.files.length >= MAX_FILES);

    this.uploadChips.innerHTML = '';
    this.files.forEach((item, idx) => {
      const chip = document.createElement('div');
      chip.className = 'upload-chip';

      const extLabel = (item.file.name.split('.').pop() || 'ARQ').toUpperCase().slice(0, 4);
      const mediaHtml = item.previewUrl
        ? `<img class="chip-thumb" src="${item.previewUrl}" alt="" />`
        : `<span class="chip-badge">${extLabel}</span>`;

      chip.innerHTML = `
        <div class="chip-left">
          ${mediaHtml}
          <div class="chip-meta">
            <span class="chip-name" title="${item.file.name}">${item.file.name}</span>
            <span class="chip-size">${formatSize(item.file.size)}</span>
          </div>
        </div>
        <button class="chip-remove" type="button" aria-label="Remover ${item.file.name}">✕</button>
      `;

      chip.querySelector('.chip-remove').addEventListener('click', () => this.removeFile(idx));
      this.uploadChips.appendChild(chip);
    });

    this.uploadActions.hidden = this.files.length === 0;
  }

  async submitForAnalysis() {
    if (this.files.length === 0) return;

    const formData = new FormData();
    for (const item of this.files) {
      formData.append('files', item.file);
    }
    const prompt = this.uploadPromptInput.value.trim();
    if (prompt) formData.append('prompt', prompt);

    try {
      this.analyzeBtn.disabled = true;
      this.analyzeBtn.textContent = 'Analisando...';
      this.onStateChange?.('thinking', 'ANALISANDO ARQUIVOS');

      const res = await fetch('/api/analyze-upload', {
        method: 'POST',
        body: formData
      });
      const data = await res.json();

      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Falha ao analisar arquivos.');
      }

      this.analysisResult.hidden = false;
      this.analysisResult.textContent = data.analysis;
      this.onAnalysisComplete?.(data);
    } catch (err) {
      this.#showAlert(err.message);
      this.onStateChange?.('standby');
    } finally {
      this.analyzeBtn.disabled = false;
      this.analyzeBtn.textContent = 'Enviar para Análise';
    }
  }
}
