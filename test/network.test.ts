import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isOwnHost, lanAddresses } from '../src/network.ts';

const v4 = (address: string, internal = false) => ({ address, family: 'IPv4' as const, internal, netmask: '255.255.255.0', mac: '00:00:00:00:00:00', cidr: `${address}/24` });
const v6 = (address: string) => ({ address, family: 'IPv6' as const, internal: false, netmask: 'ffff::', mac: '00:00:00:00:00:00', cidr: `${address}/64`, scopeid: 0 });

test('lan addresses: only those another device can reach', () => {
  const found = lanAddresses({
    'vEthernet (WSL (Hyper-V firewall))': [v4('172.28.16.1')],
    Ethernet: [v6('fe80::1'), v4('192.168.1.12')],
    'Wi-Fi': [v4('169.254.3.4')],
    'Loopback Pseudo-Interface 1': [v4('127.0.0.1', true)],
  });
  assert.deepEqual(found, ['192.168.1.12']);
});

test('host check: this machine by any of its names, and nothing else', () => {
  const own = (host: string | undefined, local = '192.168.1.12') => isOwnHost(host, local, 4680, 'DESKTOP-ABC');
  for (const host of ['127.0.0.1:4680', 'localhost:4680', '[::1]:4680', '192.168.1.12:4680', 'desktop-abc:4680', 'desktop-abc.local:4680']) assert.equal(own(host), true, host);
  for (const host of [undefined, '', 'evil.example:4680', '192.168.1.12', '192.168.1.12:80', '192.168.1.99:4680', '192.168.1.12.evil.example:4680']) assert.equal(own(host), false, String(host));
});
