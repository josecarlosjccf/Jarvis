export class JarvisSocketClient {
  constructor(handlers) {
    this.handlers = handlers;
    this.ws = null;
  }

  isOpen() {
    return this.ws && this.ws.readyState === WebSocket.OPEN;
  }

  sendJson(payload) {
    if (this.isOpen()) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  close() {
    if (this.isOpen()) {
      this.ws.close();
    }
  }

  async connect() {
    if (this.isOpen()) return;

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${window.location.host}/ws/jarvis`;

    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(wsUrl);

      this.ws.onopen = () => {
        this.handlers.onOpen?.();
      };

      this.ws.onmessage = async (event) => {
        const text = event.data instanceof Blob ? await event.data.text() : event.data;
        let msg;
        try {
          msg = JSON.parse(text);
        } catch {
          return;
        }

        if (msg.setupComplete) {
          this.handlers.onSetupComplete?.();
          resolve();
          return;
        }

        if (msg.jarvisAction) {
          this.handlers.onAction?.(msg.jarvisAction);
          return;
        }

        if (msg.jarvisError) {
          this.handlers.onError?.(msg.jarvisError);
          return;
        }

        if (msg.jarvis_state) {
          this.handlers.onJarvisState?.(msg.jarvis_state);
          return;
        }

        if (msg.jarvisStatus === 'searching') {
          this.handlers.onSearching?.();
          return;
        }

        if (msg.jarvisTelemetry) {
          this.handlers.onTelemetry?.(msg.jarvisTelemetry);
          return;
        }

        if (msg.jarvisStatus === 'disconnected' && msg.reason) {
          this.handlers.onDisconnectedReason?.(msg.code, msg.reason);
          return;
        }

        if (msg.jarvisSpeakAudio?.data) {
          this.handlers.onSpeakAudio?.(msg.jarvisSpeakAudio.data);
          return;
        }

        if (msg.jarvisSpeak?.text) {
          this.handlers.onSpeak?.(msg.jarvisSpeak.text);
          return;
        }

        if (msg.jarvisWeather) {
          this.handlers.onWeather?.(msg.jarvisWeather);
          return;
        }

        if (msg.jarvisTimerAlert) {
          this.handlers.onTimerAlert?.(msg.jarvisTimerAlert);
          return;
        }

        if (msg.serverContent) {
          this.handlers.onServerContent?.(msg.serverContent);
        }
      };

      this.ws.onerror = () => {
        this.handlers.onSocketError?.();
        reject(new Error('Falha na conexão WebSocket.'));
      };

      this.ws.onclose = () => {
        this.handlers.onClose?.();
      };
    });
  }
}
