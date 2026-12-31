import { readFileSync } from 'node:fs';
import { createServer as createHttpServer } from 'node:http';
import { createServer } from 'node:https';
import { isIP } from 'node:net';

// Express walks the forwarding chain from the socket towards the client.
// Accept only literal addresses and bounded networks, never a hop count.
export function configureTransport(app, settings) {
  if (settings.API_TRANSPORT !== 'proxy') return;
  const trusted = (settings.TRUSTED_PROXY_CIDRS ?? '').split(',').map((item) => item.trim());
  for (const entry of trusted) {
    const [address, prefix, ...extra] = entry.split('/');
    const family = isIP(address);
    const invalidPrefix =
      prefix !== undefined &&
      (!/^[1-9]\d*$/.test(prefix) || Number(prefix) > (family === 4 ? 32 : 128));
    if (!family || extra.length || invalidPrefix) {
      throw new Error('Proxy mode requires explicit IP addresses or CIDRs in TRUSTED_PROXY_CIDRS');
    }
  }
  app.set('trust proxy', trusted);
  app.use((req, res, next) => {
    // req.ips is empty for a direct peer outside the allowlist. Require the
    // edge to replace the protocol header and supply a real client IP.
    if (!req.ips.length || !isIP(req.ip) || req.get('x-forwarded-proto') !== 'https') {
      return res.status(403).json({ error: { code: 'HTTPS_REQUIRED', message: 'HTTPS required' } });
    }
    next();
  });
}

export function createApiServer(app, settings) {
  if (settings.API_TRANSPORT === 'proxy') {
    if (!app.get('trust proxy')) throw new Error('Trusted proxy configuration is required');
    return createHttpServer(app);
  }
  return createHttpsServer(app, settings);
}

// Health, login and protected routes share this single TLS listener.
export function createHttpsServer(app, { TLS_CERT_FILE, TLS_KEY_FILE }) {
  if (!TLS_CERT_FILE || !TLS_KEY_FILE) {
    throw new Error('TLS_CERT_FILE and TLS_KEY_FILE are required to start the HTTPS API');
  }
  return createServer(
    {
      minVersion: 'TLSv1.2',
      cert: readFileSync(TLS_CERT_FILE),
      key: readFileSync(TLS_KEY_FILE),
    },
    app,
  );
}
