import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createConnection } from 'node:net';
import { connect } from 'node:tls';
import { createApp } from '../src/app.js';
import { createHttpsServer } from '../src/https.js';

it('refuses to start without both TLS files', () => {
  expect(() => createHttpsServer(createApp(), {})).toThrow(/TLS_CERT_FILE/);
});

// Use only a local test certificate for localhost. Never load deployment keys in CI.
const { TEST_TLS_CERT_FILE, TEST_TLS_KEY_FILE } = process.env;
if (!TEST_TLS_CERT_FILE || !TEST_TLS_KEY_FILE) {
  console.warn('TLS handshake tests skipped. Supply a localhost test certificate and key.');
}
const handshake = TEST_TLS_CERT_FILE && TEST_TLS_KEY_FILE ? it : it.skip;

// A localhost ClientHello captured from LibreSSL s_client -tls1_1 -cipher AES128-SHA.
// Only the first message is needed. CI clients may refuse to offer TLS 1.1 at all.
const tls11Hello = Buffer.from(
  '1603010047010000430302' +
    '8bc6fae62cf087f19337c82a1038ccc22ff2c8c38ac343b4e3695ca18f24837e' +
    '000004002f00ff010000160000000e000c0000096c6f63616c686f737400230000',
  'hex',
);

async function probeTls11(port) {
  const socket = createConnection({ host: '127.0.0.1', port });
  socket.setTimeout(3000, () => socket.destroy(new Error('Timed out waiting for TLS alert')));
  try {
    socket.write(tls11Hello);
    let reply = Buffer.alloc(0);
    for await (const chunk of socket) {
      reply = Buffer.concat([reply, chunk]);
      if (reply.length >= 7) break;
    }
    // Alert record, two-byte payload, fatal (2), protocol_version (70).
    expect(reply[0]).toBe(21);
    expect([...reply.subarray(3, 7)]).toEqual([0, 2, 2, 70]);
  } finally {
    socket.destroy();
  }
}

handshake('TC-NFR-05 accepts TLS 1.2 and refuses TLS 1.1 on the API listener', async () => {
  const server = createHttpsServer(createApp(), {
    TLS_CERT_FILE: TEST_TLS_CERT_FILE,
    TLS_KEY_FILE: TEST_TLS_KEY_FILE,
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  async function negotiateTls12() {
    const client = connect({
      host: '127.0.0.1',
      servername: 'localhost',
      port: server.address().port,
      ca: readFileSync(TEST_TLS_CERT_FILE),
      allowPartialTrustChain: true,
      minVersion: 'TLSv1.2',
      maxVersion: 'TLSv1.2',
    });
    try {
      await once(client, 'secureConnect');
      return client.getProtocol();
    } finally {
      client.destroy();
    }
  }

  try {
    await expect(negotiateTls12()).resolves.toBe('TLSv1.2');

    // A local client failure must never count as a server rejection.
    let serverError;
    server.once('tlsClientError', (error) => {
      serverError = error.code;
    });
    await probeTls11(server.address().port);
    expect(serverError).toBe('ERR_SSL_UNSUPPORTED_PROTOCOL');
  } finally {
    server.close();
    await once(server, 'close');
  }
});
