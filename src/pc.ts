// How busy the machine being watched is: its processor and memory.

import os from 'node:os';
import type { Amount, PcStats } from './types.ts';

export interface CpuTimes {
  idle: number;
  total: number;
}

export interface PcReadings {
  /** Counted since the machine started, over all cores together. */
  cpuTimes: () => CpuTimes;
  memory: () => Amount;
}

function cpuTimes(): CpuTimes {
  let idle = 0;
  let total = 0;
  for (const { times } of os.cpus()) {
    idle += times.idle;
    total += times.user + times.nice + times.sys + times.idle + times.irq;
  }
  return { idle, total };
}

function memory(): Amount {
  const total = os.totalmem();
  return { used: total - os.freemem(), total };
}

export class PcMeter {
  private readonly readings: PcReadings;
  private before: CpuTimes;

  constructor(readings: PcReadings = { cpuTimes, memory }) {
    this.readings = readings;
    this.before = readings.cpuTimes();
  }

  /** Forgets the past, so that the next figure does not average over a time when nobody was looking. */
  restart(): void {
    this.before = this.readings.cpuTimes();
  }

  /** The processor's figure is its average since the last `read` or `restart`. */
  read(): PcStats {
    const now = this.readings.cpuTimes();
    const elapsed = now.total - this.before.total;
    const idle = now.idle - this.before.idle;
    this.before = now;
    return {
      cpuPercent: elapsed > 0 ? Math.min(100, Math.max(0, Math.round((1 - idle / elapsed) * 100))) : null,
      memory: this.readings.memory(),
    };
  }
}
