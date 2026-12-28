import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type CpuTimes, PcMeter } from '../src/pc.ts';

function meterOver(times: CpuTimes[]) {
  return new PcMeter({ cpuTimes: () => times.shift()!, memory: () => ({ used: 3, total: 4 }) });
}

test('the processor figure covers only the time since the last reading', () => {
  const meter = meterOver([
    { idle: 1000, total: 10_000 },
    { idle: 1750, total: 11_000 },
    { idle: 1750, total: 12_000 },
  ]);
  assert.equal(meter.read().cpuPercent, 25);
  assert.equal(meter.read().cpuPercent, 100);
});

test('a restart drops the time when nobody was looking', () => {
  const meter = meterOver([
    { idle: 0, total: 0 },
    { idle: 0, total: 50_000 },
    { idle: 900, total: 51_000 },
  ]);
  meter.restart();
  assert.equal(meter.read().cpuPercent, 10);
});

test('no time has passed: the figure is unknown, not zero', () => {
  const meter = meterOver([{ idle: 5, total: 10 }, { idle: 5, total: 10 }]);
  assert.equal(meter.read().cpuPercent, null);
});

test('the real machine gives figures that make sense', async () => {
  const meter = new PcMeter();
  await new Promise(resolve => setTimeout(resolve, 300));
  const { cpuPercent, memory } = meter.read();
  assert.ok(cpuPercent !== null && cpuPercent >= 0 && cpuPercent <= 100);
  assert.ok(memory.used > 0 && memory.used < memory.total);
});
