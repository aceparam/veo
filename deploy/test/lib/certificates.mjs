// Certificates for the checks: an authority made for one run, and one
// certificate signed by it. Used wherever a check gives the API a database it
// can verify, as the server's managed database is, or a stand-in for the
// email service under that service's own name. It needs `openssl`.
//
// Nothing made here is worth anything: an authority's key is deleted as soon
// as its one certificate is signed, and only the run that made it is ever
// told to trust it.
import { execFileSync } from 'node:child_process';
import { chmodSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

function openssl(directory, ...args) {
  try {
    execFileSync('openssl', args, { cwd: directory, stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (error) {
    throw new Error(`"openssl ${args[0]}" failed.\n${error.stderr ?? error.message}`, {
      cause: error,
    });
  }
}

/**
 * Makes, in `directory`: `<authority>.crt`, an authority; and `<file>.crt`
 * with `<file>.key`, a certificate from it for the host name `name`.
 */
export function makeAuthorityAndCertificate(directory, { authority, file, name }) {
  const key = ['-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes'];
  openssl(
    directory,
    'req',
    '-x509',
    ...key,
    '-keyout',
    `${authority}.key`,
    '-out',
    `${authority}.crt`,
    '-days',
    '2',
    '-subj',
    `/CN=Authority of one test run for ${file}, not for production`,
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
    `${file}.key`,
    '-out',
    `${file}.csr`,
    '-subj',
    `/CN=${name}`,
  );
  writeFileSync(
    path.join(directory, `${file}.ext`),
    `subjectAltName=DNS:${name}\nextendedKeyUsage=serverAuth\nbasicConstraints=CA:FALSE\n`,
  );
  openssl(
    directory,
    'x509',
    '-req',
    '-in',
    `${file}.csr`,
    '-CA',
    `${authority}.crt`,
    '-CAkey',
    `${authority}.key`,
    '-CAcreateserial',
    '-out',
    `${file}.crt`,
    '-days',
    '2',
    '-extfile',
    `${file}.ext`,
  );
  // Read inside a container by a user that is not this one.
  chmodSync(path.join(directory, `${file}.key`), 0o644);
  chmodSync(path.join(directory, `${file}.crt`), 0o644);
  chmodSync(path.join(directory, `${authority}.crt`), 0o644);
  for (const leftover of [`${file}.csr`, `${file}.ext`, `${authority}.key`, `${authority}.srl`]) {
    rmSync(path.join(directory, leftover), { force: true });
  }
}
