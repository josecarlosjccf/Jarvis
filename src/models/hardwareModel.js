import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const WIN_GPU_PS_CMD =
  "(Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine -ErrorAction SilentlyContinue | Where-Object { $_.Name -like '*engtype_3D*' } | Measure-Object -Property UtilizationPercentage -Sum).Sum";

function sampleCpuTimes() {
  const cpus = os.cpus();
  let idle = 0;
  let total = 0;
  for (const cpu of cpus) {
    idle += cpu.times.idle;
    total +=
      cpu.times.user +
      cpu.times.nice +
      cpu.times.sys +
      cpu.times.idle +
      cpu.times.irq;
  }
  return { idle, total };
}

/**
 * Model providing real-time CPU, RAM, and GPU telemetry from the host OS.
 */
export class HardwareModel {
  constructor() {
    this.prevCpu = sampleCpuTimes();
    this.cpuPercent = 0;
    this.ramPercent = 0;
    this.gpuPercent = 0;
    this.gpuAvailable = false;
    this.useWindowsCim = false;
    this.isProbingGpu = false;
    this.lastGpuProbeTs = 0;
  }

  readCpuAndRam() {
    const cur = sampleCpuTimes();
    const idleDelta = cur.idle - this.prevCpu.idle;
    const totalDelta = cur.total - this.prevCpu.total;
    this.prevCpu = cur;

    if (totalDelta > 0) {
      const usage = 100 - (idleDelta / totalDelta) * 100;
      this.cpuPercent = Math.max(0, Math.min(100, Math.round(usage)));
    }

    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    if (totalMem > 0) {
      this.ramPercent = Math.max(0, Math.min(100, Math.round(((totalMem - freeMem) / totalMem) * 100)));
    }
  }

  async probeGpu() {
    const now = Date.now();
    if (this.isProbingGpu || now - this.lastGpuProbeTs < 6000) return;
    this.isProbingGpu = true;
    this.lastGpuProbeTs = now;

    try {
      if (!this.useWindowsCim) {
        try {
          const { stdout } = await execFileAsync(
            'nvidia-smi',
            ['--query-gpu=utilization.gpu', '--format=csv,noheader,nounits'],
            { timeout: 1200, windowsHide: true }
          );
          const val = parseInt(String(stdout).trim().split(/\r?\n/)[0], 10);
          if (Number.isFinite(val)) {
            this.gpuAvailable = true;
            this.gpuPercent = Math.max(0, Math.min(100, val));
            return;
          }
        } catch {
          this.useWindowsCim = true;
        }
      }

      if (process.platform === 'win32') {
        const { stdout } = await execFileAsync(
          'powershell',
          ['-NoProfile', '-Command', WIN_GPU_PS_CMD],
          { timeout: 5000, windowsHide: true }
        );
        const raw = String(stdout).trim().replace(',', '.');
        const val = parseFloat(raw);
        if (Number.isFinite(val)) {
          this.gpuAvailable = true;
          this.gpuPercent = Math.max(0, Math.min(100, Math.round(val)));
        }
      }
    } catch {
      // keep last real measured GPU value
    } finally {
      this.isProbingGpu = false;
    }
  }

  async getSnapshot() {
    this.readCpuAndRam();
    await this.probeGpu();
    return {
      cpu: this.cpuPercent,
      ram: this.ramPercent,
      gpu: this.gpuPercent,
      gpuAvailable: this.gpuAvailable
    };
  }

  /** Resumo de hardware em uma frase curta para respostas por voz (cache 5s). */
  async getStatusSummary() {
    const now = Date.now();
    if (this._statusCache && now - this._statusCache.ts < 5000) {
      return this._statusCache.data;
    }
    const snap = await this.getSnapshot();
    const totalGB = os.totalmem() / (1024 ** 3);
    const freeGB = os.freemem() / (1024 ** 3);
    const usedGB = Math.max(0, totalGB - freeGB);

    let gpuTemp = null;
    if (this.gpuAvailable) {
      try {
        const { stdout } = await execFileAsync(
          'nvidia-smi',
          ['--query-gpu=temperature.gpu', '--format=csv,noheader,nounits'],
          { timeout: 1200, windowsHide: true }
        );
        const t = parseInt(String(stdout).trim().split(/\r?\n/)[0], 10);
        if (Number.isFinite(t)) gpuTemp = t;
      } catch { /* GPU sem sensor de temperatura acessível */ }
    }

    const upSec = Math.floor(os.uptime());
    const upH = Math.floor(upSec / 3600);
    const upM = Math.floor((upSec % 3600) / 60);
    const uptime = upH > 0 ? `${upH}h${String(upM).padStart(2, '0')}` : `${upM}min`;

    const result = {
      cpu: snap.cpu,
      ramPercent: snap.ram,
      ramUsedGB: Math.round(usedGB * 10) / 10,
      ramTotalGB: Math.round(totalGB * 10) / 10,
      gpu: snap.gpu,
      gpuTemp,
      gpuAvailable: snap.gpuAvailable,
      uptime,
      cores: os.cpus().length
    };
    this._statusCache = { ts: now, data: result };
    return result;
  }
}
