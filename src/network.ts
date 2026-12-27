// Which addresses the dashboard answers on, and which Host headers it accepts.

import os from 'node:os';

// Adapters that exist only inside this machine: another device cannot reach an address on them.
const VIRTUAL_ADAPTER = /vEthernet|WSL|Hyper-V|VirtualBox|VMware|docker|Loopback/i;

type Interfaces = ReturnType<typeof os.networkInterfaces>;

/** This machine's IPv4 addresses on real networks. Read on every call: a router may hand out a new one. */
export function lanAddresses(interfaces: Interfaces = os.networkInterfaces()): string[] {
  const found: string[] = [];
  for (const [name, addresses] of Object.entries(interfaces)) {
    if (VIRTUAL_ADAPTER.test(name)) continue;
    for (const a of addresses ?? []) {
      // 169.254.x.x is what an adapter gives itself when it is not connected to a network.
      if (a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')) found.push(a.address);
    }
  }
  return found;
}

/**
 * True when the Host header names this machine: loopback, the computer name, or the very address
 * the connection came in on. Anything else is a foreign domain pointed at this machine (DNS
 * rebinding), which would let a web page read the dashboard.
 */
export function isOwnHost(host: string | undefined, localAddress: string | undefined, port: number, computerName: string = os.hostname()): boolean {
  if (!host) return false;
  const name = computerName.toLowerCase();
  const names = ['127.0.0.1', 'localhost', '[::1]', name, `${name}.local`];
  if (localAddress) names.push(localAddress);
  return names.some(n => host.toLowerCase() === `${n}:${port}`);
}

/** True for a connection made on this machine itself to 127.0.0.1 or localhost. */
export function isLoopback(remoteAddress: string | undefined): boolean {
  const address = (remoteAddress ?? '').replace(/^::ffff:/i, '');
  return address === '::1' || address.startsWith('127.');
}
