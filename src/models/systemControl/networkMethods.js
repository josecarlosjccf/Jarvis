/**
 * Teste de ping e status de rede.
 * Extraído de systemControlModel.js.
 */
import { IS_WIN, IS_LINUX, run, runPs, findLinuxCmd } from './execHelpers.js';
import WindowClockMethods from './windowClockMethods.js';

export default class NetworkMethods extends WindowClockMethods {
  /* ------------------------------ Ping ----------------------------- */

  /**
   * Testa conectividade com um host (padrão 1.1.1.1).
   * Aceita apenas hostname/IPv4 seguros (sem espaços nem metacaracteres).
   */
  async pingTest(target = '1.1.1.1') {
    const host = String(target || '1.1.1.1').trim();
    if (!/^[a-zA-Z0-9]([a-zA-Z0-9.-]{0,252})$/.test(host) || host.includes('..')) {
      throw new Error('Destino de ping inválido.');
    }
    const args = IS_WIN ? ['-n', '4', '-w', '2000', host] : ['-c', '4', '-W', '2', host];
    const r = await run('ping', args, { timeout: 15000 });
    // Saída do ping vem em OEM/CP850 no Windows — normaliza espaços e acentos.
    const flat = r.stdout.replace(/\s+/g, ' ');

    // "Mínimo = Xms, Máximo = Yms, Média = Zms" — o ÚLTIMO "= Nms" é a média.
    const msAll = [...flat.matchAll(/=\s*(\d+)\s*ms/gi)].map((m) => parseInt(m[1], 10));
    const avgMs = msAll.length ? msAll[msAll.length - 1] : null;

    // pt-BR: "Perdidos = 0 (0% de perda)" | en: "Lost = 0 (0% loss)"
    const lossM = flat.match(/\((\d+)%[^)]*(?:perda|loss)/i);
    const recvM = flat.match(/(?:Recebidos|Received)\s*=\s*(\d+)/i);
    const replies = (flat.match(/TTL=/gi) || []).length;
    const received = recvM ? parseInt(recvM[1], 10) : replies;
    const online = received > 0 || /tempo[=<]/i.test(flat) || /time[=<]/i.test(flat);

    return {
      target: host,
      online,
      replies: received,
      avgMs,
      lossPercent: lossM ? parseInt(lossM[1], 10) : (online ? 0 : 100)
    };
  }

  /* ------------------------- Rede / Internet ------------------------ */

  async pingOnce(host = '1.1.1.1') {
    const args = IS_WIN ? ['-n', '1', '-w', '2000', host] : ['-c', '1', '-W', '2', host];
    const r = await run('ping', args, { timeout: 6000 });
    return /ttl=/i.test(r.stdout) || /tempo=/i.test(r.stdout) || /time=/i.test(r.stdout);
  }

  async getNetworkStatus() {
    const online = await this.pingOnce('1.1.1.1');
    let medium = 'desconhecido';
    let ssid = null;
    let ip = null;

    if (IS_WIN) {
      const wlan = await run('netsh', ['wlan', 'show', 'interfaces'], { timeout: 6000 });
      if (wlan.ok) {
        const ssidM = wlan.stdout.match(/^\s*SSID\s*:\s*(.+)$/m);
        if (ssidM && ssidM[1].trim()) {
          ssid = ssidM[1].trim();
          medium = 'wifi';
        }
      }
      if (medium === 'desconhecido' || (medium === 'wifi' && !ssid)) {
        // netsh wlan exige admin; Get-NetConnectionProfile devolve o nome do
        // perfil (geralmente o SSID) sem elevação.
        const prof = await runPs(
          "Get-NetConnectionProfile -ErrorAction SilentlyContinue | Select-Object -First 1 | ForEach-Object { \"$($_.InterfaceAlias)|$($_.Name)\" }",
          7000
        );
        const parts = (prof.stdout.trim().split(/\r?\n/).pop() || '').split('|');
        const alias = (parts[0] || '').trim();
        const profileName = (parts[1] || '').trim();
        if (medium === 'desconhecido' && alias) {
          medium = /wi-?fi|wlan|wireless/i.test(alias) ? 'wifi' : 'cabo';
        }
        if (medium === 'wifi' && !ssid && profileName) ssid = profileName;
      }
      const ipRes = await runPs(
        "(Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue | Where-Object { $_.IPAddress -match '^\\d+\\.\\d+\\.\\d+\\.\\d+$' -and $_.IPAddress -notlike '169.254.*' } | Select-Object -First 1).IPAddress",
        7000
      );
      const ipVal = (ipRes.stdout.trim().split(/\r?\n/).pop() || '').trim();
      ip = /^\d+\.\d+\.\d+\.\d+$/.test(ipVal) ? ipVal : null;
    } else if (IS_LINUX) {
      const nm = await findLinuxCmd(['nmcli']);
      if (nm) {
        const devs = await run(nm, ['-t', '-f', 'DEVICE,TYPE,STATE', 'device'], { timeout: 5000 });
        const wifiUp = devs.stdout.split(/\r?\n/).some((l) => /wifi|wireless/i.test(l) && /connected/i.test(l));
        const ethUp = devs.stdout.split(/\r?\n/).some((l) => /ethernet|wired/i.test(l) && /connected/i.test(l));
        if (wifiUp) {
          medium = 'wifi';
          const s = await run(nm, ['-t', '-f', 'active,ssid', 'dev', 'wifi'], { timeout: 5000 });
          const line = s.stdout.split(/\r?\n/).map((x) => x.trim()).find((x) => x.startsWith('yes'));
          if (line) {
            const cols = line.split(':');
            ssid = cols.slice(1).join(':').replace(/\\:/g, ':').trim() || null;
          }
        } else if (ethUp) {
          medium = 'cabo';
        }
      }
      if (medium === 'desconhecido') {
        const rt = await run('ip', ['route'], { timeout: 4000 });
        if (/default/.test(rt.stdout)) medium = 'cabo';
      }
      const ipRes = await run('ip', ['-4', '-o', 'addr', 'show', 'scope', 'global'], { timeout: 4000 });
      const ipM = ipRes.stdout.match(/inet\s+(\d+\.\d+\.\d+\.\d+)/);
      ip = ipM ? ipM[1] : null;
    }

    return { online, medium, ssid, ip };
  }

}
