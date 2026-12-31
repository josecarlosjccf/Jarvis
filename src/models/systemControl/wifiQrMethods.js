/**
 * Credenciais Wi-Fi e geração de QR Code (wifi/arquivo/texto).
 * Extraído de systemControlModel.js.
 */
import fs from 'node:fs';
import path from 'node:path';
import QRCode from 'qrcode';
import { IS_WIN, IS_LINUX, run, runPs } from './execHelpers.js';
import PowerShortcutMethods from './powerShortcutMethods.js';

export default class WifiQrMethods extends PowerShortcutMethods {
  /* ------------------------- QR Code ------------------------- */

  /** Credenciais da rede Wi-Fi conectada (SSID + segurança + senha). */
  async getWifiCredentials() {
    if (IS_WIN) {
      // 1) Nome da rede conectada (Get-NetConnectionProfile não exige admin;
      //    netsh wlan show interfaces pode falhar sem serviço de localização).
      let connected = '';
      const ps = await runPs(
        "(Get-NetConnectionProfile | Where-Object {$_.IPv4Connectivity -eq 'Internet'} | Select-Object -First 1).Name",
        8000
      );
      if (ps.ok) connected = (ps.stdout || '').trim();

      // 2) Lista perfis salvos e escolhe o que corresponde à rede conectada.
      const profs = await run('netsh', ['wlan', 'show', 'profiles'], { timeout: 8000 });
      const names = [...profs.stdout.matchAll(/(?:Todos os Perfis de Usuários|All User Profile)\s*:\s*(.+)/gi)]
        .map((m) => m[1].trim()).filter(Boolean);
      if (names.length === 0) throw new Error('Nenhum perfil Wi-Fi encontrado.');

      const lc = connected.toLowerCase();
      const match = names.find((n) => n.toLowerCase() === lc)
        || names.find((n) => lc && (lc.startsWith(n.toLowerCase()) || n.toLowerCase().startsWith(lc)))
        || names[0];

      // 3) Detalhes do perfil: SSID real, autenticação e senha (key=clear).
      // execFile passa o arg inteiro — sem aspas literais (netsh rejeita name="...").
      const prof = await run('netsh', ['wlan', 'show', 'profile', `name=${match}`, 'key=clear'], { timeout: 8000 });
      const out = prof.stdout;
      const ssid = out.match(/Nome SSID\s*:\s*"([^"]+)"/i)?.[1]?.trim() || match;
      // netsh sai em OEM/CP850 — parse por linhas com trechos ASCII estáveis.
      const lines = out.split(/\r?\n/);
      const field = (re) => lines.find((l) => re.test(l))?.split(':').slice(1).join(':').trim() || '';
      const auth = field(/autentica/i) || field(/authentication/i);
      const password = field(/key content/i) || field(/conte.*have/i);

      let security = 'nopass';
      if (/wep/i.test(auth)) security = 'WEP';
      else if (/wpa|wpa2|wpa3|802\.1x/i.test(auth) || password) security = 'WPA';
      if (!password) security = 'nopass';
      return { ssid, security, password: security === 'nopass' ? '' : password };
    }

    if (IS_LINUX) {
      const dev = await run('nmcli', ['-t', '-f', 'ACTIVE,SSID', 'device', 'wifi'], { timeout: 8000 });
      const ssid = dev.stdout.split('\n')
        .map((l) => l.trim())
        .find((l) => l.startsWith('yes:'))?.split(':').slice(1).join(':').trim();
      if (!ssid) throw new Error('Nenhuma rede Wi-Fi conectada no momento.');

      const [pskR, kmR] = await Promise.all([
        run('nmcli', ['-s', '-g', '802-11-wireless-security.psk', 'connection', 'show', ssid], { timeout: 8000 }),
        run('nmcli', ['-s', '-g', '802-11-wireless-security.key-mgmt', 'connection', 'show', ssid], { timeout: 8000 })
      ]);
      const password = (pskR.stdout || '').trim();
      const km = (kmR.stdout || '').trim().toLowerCase();
      let security = 'nopass';
      if (/wep/.test(km)) security = 'WEP';
      else if (/psk|sae|802/.test(km) || password) security = 'WPA';
      if (!password) security = 'nopass';
      return { ssid, security, password: security === 'nopass' ? '' : password };
    }

    throw new Error('Detecção de Wi-Fi só é suportada em Windows e Linux.');
  }

  /**
   * Gera QR Code PNG em JARVIS_Workspace.
   * modo: 'wifi' | 'arquivo' (caminho .txt) | 'texto' (conteudo direto).
   */
  async generateQrCode({ modo, conteudo, caminho } = {}, { workspaceDir = '', serverDir = '' } = {}) {
    const m = String(modo || 'texto').toLowerCase().trim();
    let payload;
    let slug;

    if (m === 'wifi' || m === 'wi-fi' || m === 'rede') {
      const cred = await this.getWifiCredentials();
      const esc = (s) => String(s).replace(/([\\;,:"'])/g, '\\$1');
      payload = cred.security === 'nopass'
        ? `WIFI:T:nopass;S:${esc(cred.ssid)};;`
        : `WIFI:T:${cred.security};S:${esc(cred.ssid)};P:${esc(cred.password)};;`;
      slug = `wifi_${cred.ssid}`;
    } else if (m === 'arquivo' || m === 'arquivo_txt' || m === 'txt') {
      const filePath = String(caminho || conteudo || '').trim();
      if (!filePath) throw new Error('Informe o caminho do arquivo .txt.');
      const { real } = this.resolveGlobalPath(filePath, { serverDir });
      if (!/\.(txt|md|csv|json|log)$/i.test(real)) {
        throw new Error('O QR Code de arquivo aceita apenas .txt/.md/.csv/.json/.log.');
      }
      payload = (await fs.promises.readFile(real, 'utf8')).trim();
      if (!payload) throw new Error('O arquivo está vazio.');
      slug = `arquivo_${path.basename(real, path.extname(real))}`;
    } else {
      payload = String(conteudo || caminho || '').trim();
      if (!payload) throw new Error('Informe o texto ou link para o QR Code.');
      if (payload.length > 2000) throw new Error('Conteúdo longo demais para QR Code (máx. 2000 chars).');
      slug = 'texto';
    }

    const safeSlug = slug.normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'qr';
    const dir = workspaceDir || process.cwd();
    await fs.promises.mkdir(dir, { recursive: true });
    const fileName = `qrcode_${safeSlug}_${Date.now().toString(36)}.png`;
    const filePath = path.join(dir, fileName);
    await QRCode.toFile(filePath, payload, { width: 512, margin: 2, errorCorrectionLevel: 'M' });

    return { ok: true, file: fileName, path: filePath, modo: m };
  }

}
