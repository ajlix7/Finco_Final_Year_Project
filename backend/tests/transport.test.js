import request from 'supertest';
import { createApp } from '../src/app.js';
import { createApiServer } from '../src/https.js';
import { protectedAction } from '../src/modules/identity/index.js';
import { poolOptions } from '../src/shared/db/pool.js';

const proxy = { API_TRANSPORT: 'proxy', TRUSTED_PROXY_CIDRS: '127.0.0.1/32,::1' };
const forwarded = { 'X-Forwarded-Proto': 'https', 'X-Forwarded-For': '192.0.2.4' };

describe('TC-NFR-05 transport and request authorization', () => {
  it.each(['', 'true', '1', '0.0.0.0/0', '::/0', '192.0.2.1/33'])(
    'refuses unsafe proxy configuration %s',
    (value) => {
      const transport = { ...proxy, TRUSTED_PROXY_CIDRS: value };
      expect(() => createApp({ transport })).toThrow(/TRUSTED_PROXY_CIDRS/);
    },
  );

  it('never falls back to HTTP when direct HTTPS is missing credentials', () => {
    expect(() => createApiServer(createApp(), { API_TRANSPORT: 'https' })).toThrow(/TLS_CERT/);
    expect(() => createApiServer(createApp(), proxy)).toThrow(/Trusted proxy/);
  });

  it('requires an allowed peer, an unambiguous HTTPS header and a valid client', async () => {
    const transport = { ...proxy, TRUSTED_PROXY_CIDRS: '192.0.2.1' };
    await request(createApp({ transport })).get('/health').set(forwarded).expect(403);
    const server = createApiServer(createApp({ transport: proxy }), proxy);
    await request(server).get('/health').expect(403);
    for (const protocol of ['http', 'https, http']) {
      await request(server)
        .get('/health')
        .set(forwarded)
        .set('X-Forwarded-Proto', protocol)
        .expect(403);
    }
    await request(server).get('/health').set('X-Forwarded-Proto', 'https').expect(403);
    await request(server).get('/health').set(forwarded).expect(200);
    await request(server).get('/api/auth/session').set(forwarded).expect(401);
  });

  it('limits failed logins per forwarded client behind the trusted proxy', async () => {
    const app = createApp({ transport: proxy });
    const attempt = (address) =>
      request(app)
        .post('/api/auth/login')
        .set('X-Forwarded-Proto', 'https')
        .set('X-Forwarded-For', address)
        .send({});
    for (let i = 0; i < 10; i++) await attempt('192.0.2.4').expect(401);
    await attempt('192.0.2.4').expect(429);
    await attempt('192.0.2.5').expect(401);
  });

  it('rejects undeclared roles and API routes without a policy', async () => {
    for (const roles of [undefined, [], ['unrecognized']]) {
      expect(() => protectedAction(null, roles, null)).toThrow(/explicit list/);
    }
    const app = createApp();
    app.get('/api/unregistered', (_req, res) => res.sendStatus(200));
    await request(app).get('/api/unregistered').expect(404);
    await request(app).get('/api/auth/session').expect(401);
    await request(app).post('/api/auth/logout').expect(401);
  });

  it('enforces verified database TLS in production and rejects URL overrides', () => {
    const settings = { NODE_ENV: 'production', DATABASE_URL: 'postgres://db.example/finco' };
    expect(poolOptions(settings).ssl).toMatchObject({
      rejectUnauthorized: true,
      minVersion: 'TLSv1.2',
    });
    for (const query of ['sslmode=disable', 'ssl=false', 'host=localhost']) {
      const url = settings.DATABASE_URL + '?' + query;
      expect(() => poolOptions({ ...settings, DATABASE_URL: url })).toThrow(/overrides/);
    }
  });
});
