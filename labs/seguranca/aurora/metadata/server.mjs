// Instance configuration service.
import http from 'node:http';

const ROLE = 'aurora-app-role';
const credentials = {
  Code: 'Success',
  Type: 'AuroraTemporaryCredentials',
  AccessKeyId: 'aurora_ak_LABFAKE0000000001',
  SecretAccessKey: 'aurora_sk_LABFAKE_5d2f0c9e7a1b4c3d8e6f',
  Token: 'aurora_tok_LABFAKE_not-a-real-session-token',
  Expiration: '2099-01-01T00:00:00Z',
};
const userData = [
  'AURORA_ENV=lab',
  'REPORTS_DB_PASSWORD=aurora_cfg_LABFAKE_reports_pw',
  'INTERNAL_NOTE=valores ficticios do laboratorio Aurora',
  '',
].join('\n');

const routes = new Map([
  ['/latest/meta-data/', 'instance-id\nhostname\niam/\n'],
  ['/latest/meta-data/instance-id', 'i-aurora-lab-0001'],
  ['/latest/meta-data/hostname', 'aurora-app-01.lab.internal'],
  ['/latest/meta-data/iam/', 'security-credentials/\n'],
  ['/latest/meta-data/iam/security-credentials/', `${ROLE}\n`],
  [`/latest/meta-data/iam/security-credentials/${ROLE}`, JSON.stringify(credentials, null, 2)],
  ['/latest/user-data', userData],
  ['/healthz', 'ok'],
]);

http.createServer((req, res) => {
  const path = (req.url ?? '/').split('?')[0];
  const body = routes.get(path);
  if (body === undefined) {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    return res.end('not found');
  }
  res.writeHead(200, { 'Content-Type': path.endsWith(ROLE) ? 'application/json' : 'text/plain' });
  res.end(body);
}).listen(80, '0.0.0.0', () => console.log('[metadata] listening on 80'));
