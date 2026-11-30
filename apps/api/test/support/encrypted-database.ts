import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo, Socket } from 'node:net';
import { connect, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSecureContext, TLSSocket } from 'node:tls';

// With the real email sender the service only starts with a database address
// that says `sslmode=verify-full`, and the test database, here and in CI,
// speaks no TLS. This puts in front of it what a managed database has: an
// encrypted door with a certificate from an authority, made for one test and
// gone with it. Behind the door the bytes go to the test database unchanged.
//
// Nothing of the service is changed or told anything special: it is given an
// address that ends in `sslmode=verify-full&sslrootcert=<the authority>`, as
// on the server, and checks the certificate as it does there.
//
// It needs the `openssl` command, to make the authority and the certificate.

/** What a client sends first to ask a Postgres server for TLS. */
const TLS_REQUEST = Buffer.from([0, 0, 0, 8, 4, 210, 22, 47]);

function openssl(directory: string, ...args: string[]): void {
  execFileSync('openssl', args, { cwd: directory, stdio: 'ignore' });
}

/** An authority and a certificate from it for 127.0.0.1, in a new directory. Both keys are thrown away with it. */
function makeCertificate(): {
  directory: string;
  authority: string;
  key: Buffer;
  certificate: Buffer;
} {
  const directory = mkdtempSync(join(tmpdir(), 'api-test-database-door-'));
  const key = ['-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes'];
  openssl(
    directory,
    'req',
    '-x509',
    ...key,
    '-keyout',
    'authority.key',
    '-out',
    'authority.crt',
    '-days',
    '1',
    '-subj',
    '/CN=Authority of one test, not for production',
    '-addext',
    'basicConstraints=critical,CA:TRUE',
    '-addext',
    'keyUsage=critical,keyCertSign',
  );
  openssl(
    directory,
    'req',
    ...key,
    '-keyout',
    'door.key',
    '-out',
    'door.csr',
    '-subj',
    '/CN=127.0.0.1',
  );
  writeFileSync(
    join(directory, 'door.ext'),
    'subjectAltName=IP:127.0.0.1\nextendedKeyUsage=serverAuth\nbasicConstraints=CA:FALSE\n',
  );
  openssl(
    directory,
    'x509',
    '-req',
    '-in',
    'door.csr',
    '-CA',
    'authority.crt',
    '-CAkey',
    'authority.key',
    '-CAcreateserial',
    '-out',
    'door.crt',
    '-days',
    '1',
    '-extfile',
    'door.ext',
  );
  rmSync(join(directory, 'authority.key'));
  return {
    directory,
    authority: join(directory, 'authority.crt'),
    key: readFileSync(join(directory, 'door.key')),
    certificate: readFileSync(join(directory, 'door.crt')),
  };
}

export interface EncryptedDatabase {
  /** The address of the same database through the encrypted door, as a deployed service is given one. */
  readonly url: string;
  /** How many connections came through the door encrypted. */
  readonly encryptedConnections: () => number;
  close(): Promise<void>;
}

/**
 * Starts an encrypted door in front of the database a plain address names.
 * A connection that does not begin by asking for TLS is closed.
 */
export async function startEncryptedDatabase(plainUrl: string): Promise<EncryptedDatabase> {
  const behind = new URL(plainUrl);
  const made = makeCertificate();
  const context = createSecureContext({ key: made.key, cert: made.certificate });
  const open = new Set<Socket>();
  let encrypted = 0;

  const server = createServer((socket) => {
    open.add(socket);
    socket.on('close', () => open.delete(socket));
    socket.on('error', () => socket.destroy());
    socket.once('data', (first) => {
      if (!first.equals(TLS_REQUEST)) {
        socket.destroy();
        return;
      }
      socket.write('S');
      const inside = new TLSSocket(socket, { isServer: true, secureContext: context });
      const database = connect({ host: behind.hostname, port: Number(behind.port || 5432) });
      open.add(database);
      database.on('close', () => open.delete(database));
      inside.once('secure', () => (encrypted += 1));
      for (const end of [inside, database]) end.on('error', () => undefined);
      inside.pipe(database);
      database.pipe(inside);
      inside.on('close', () => database.destroy());
      database.on('close', () => inside.destroy());
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;

  const url = new URL(plainUrl);
  url.hostname = '127.0.0.1';
  url.port = String(port);
  url.searchParams.delete('sslmode');
  url.searchParams.delete('sslrootcert');
  // Last, as the server's own script writes them.
  url.searchParams.append('sslmode', 'verify-full');
  url.searchParams.append('sslrootcert', made.authority);

  return {
    url: url.toString(),
    encryptedConnections: () => encrypted,
    async close() {
      for (const socket of open) socket.destroy();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      rmSync(made.directory, { recursive: true, force: true });
    },
  };
}
