function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export class WorkspacePanel {
  constructor() {
    this.networkUrlLink = document.getElementById('networkUrlLink');
    this.copyUrlBtn = document.getElementById('copyUrlBtn');
    this.workspacePathText = document.getElementById('workspacePathText');
    this.historyList = document.getElementById('historyList');
    this.historyCount = document.getElementById('historyCount');
    this.filesList = document.getElementById('filesList');
    this.refreshFilesBtn = document.getElementById('refreshFilesBtn');

    this.actionHistoryCount = 0;

    this.copyUrlBtn.addEventListener('click', () => this.copyNetworkUrl());
    this.refreshFilesBtn.addEventListener('click', () => this.loadWorkspaceFiles());
  }

  async copyNetworkUrl() {
    const url = this.networkUrlLink.textContent;
    if (!url) return;
    await navigator.clipboard.writeText(url);
    this.copyUrlBtn.textContent = 'Copiado!';
    setTimeout(() => {
      this.copyUrlBtn.textContent = 'Copiar';
    }, 1500);
  }

  async loadNetworkInfo() {
    try {
      const res = await fetch('/api/info');
      const data = await res.json();
      this.networkUrlLink.href = data.primaryNetworkUrl;
      this.networkUrlLink.textContent = data.primaryNetworkUrl;
      this.workspacePathText.textContent = `Pasta local: ${data.workspacePath}`;
    } catch {
      this.networkUrlLink.textContent = window.location.origin;
    }
  }

  async loadWorkspaceFiles() {
    try {
      const res = await fetch('/api/files');
      const data = await res.json();
      const items = data.items || [];

      if (items.length === 0) {
        this.filesList.innerHTML = '<li class="empty-state">Pasta JARVIS_Workspace vazia.</li>';
        return;
      }

      this.filesList.innerHTML = '';
      for (const item of items) {
        const li = document.createElement('li');
        li.className = 'file-item';

        if (item.type === 'folder') {
          li.innerHTML = `
            <div class="file-info">
              <span class="file-name">📁 ${escapeHtml(item.path)}</span>
              <span class="file-meta">Subpasta</span>
            </div>
          `;
        } else {
          li.innerHTML = `
            <div class="file-info">
              <span class="file-name" title="${escapeHtml(item.path)}">📄 ${escapeHtml(item.path)}</span>
              <span class="file-meta">${formatBytes(item.size)}</span>
            </div>
            <div class="file-actions">
              <a class="file-link" href="${item.viewUrl}" target="_blank" rel="noopener">Abrir</a>
              <a class="file-link" href="${item.downloadUrl}">Baixar</a>
            </div>
          `;
        }
        this.filesList.appendChild(li);
      }
    } catch {
      this.filesList.innerHTML = '<li class="empty-state">Erro ao carregar arquivos.</li>';
    }
  }

  addAction(action) {
    if (this.actionHistoryCount === 0) {
      this.historyList.innerHTML = '';
    }
    this.actionHistoryCount++;
    this.historyCount.textContent = String(this.actionHistoryCount);

    const li = document.createElement('li');
    li.className = 'history-item';

    const time = new Date(action.timestamp || Date.now()).toLocaleTimeString('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });

    const msg = action.result?.message || action.result?.error || action.tool;
    li.innerHTML = `<span class="time">${time} • ${escapeHtml(action.tool)}</span>${escapeHtml(msg)}`;
    this.historyList.prepend(li);

    if (action.tool === 'create_document' || action.tool === 'append_to_document' || action.tool === 'create_folder') {
      const filesCard = this.filesList.closest('.panel-card');
      if (filesCard) {
        filesCard.classList.remove('pulse-feedback');
        void filesCard.offsetWidth;
        filesCard.classList.add('pulse-feedback');
      }
    }
  }
}
