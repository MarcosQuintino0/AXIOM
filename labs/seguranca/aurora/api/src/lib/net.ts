import dns from 'node:dns/promises';
import net from 'node:net';
import { config } from '../config.js';

const blocked = new net.BlockList();
for (const [addr, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4],
] as const) blocked.addSubnet(addr, prefix, 'ipv4');
for (const [addr, prefix] of [['::', 128], ['::1', 128], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]] as const) {
  blocked.addSubnet(addr, prefix, 'ipv6');
}

export function isPrivateAddress(address: string): boolean {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  const candidate = mapped?.[1] ?? address;
  const family = net.isIPv6(candidate) ? 'ipv6' : 'ipv4';
  return blocked.check(candidate, family);
}

export async function assertPublicEndpoint(raw: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('URL inválida');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('Use uma URL http ou https');
  if (url.username || url.password) throw new Error('A URL não pode conter credenciais');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (config.webhookAllowedHosts.includes(host.toLowerCase())) return url;
  const addresses = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true });
  if (addresses.length === 0) throw new Error('Host não resolvido');
  for (const { address } of addresses) {
    if (isPrivateAddress(address)) throw new Error('Endereço de destino não permitido');
  }
  return url;
}
