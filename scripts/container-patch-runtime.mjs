import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';

if (process.platform !== 'linux') throw new Error('RUNTIME_PATCH_REQUIRES_LINUX_BUILD');
const architecture = { arm64: 'arm64', x64: 'amd64' }[process.arch];
const policy = JSON.parse(
  await readFile(new URL('../infra/image-policy.json', import.meta.url), 'utf8'),
);
const expected = policy.openssl.sha256[architecture];
if (!expected) throw new Error('RUNTIME_PATCH_ARCHITECTURE_UNSUPPORTED');
const url = `https://security.debian.org/debian-security/pool/updates/main/o/openssl/libssl3t64_${policy.openssl.version}_${architecture}.deb`;
const response = await fetch(url, { redirect: 'error' });
if (!response.ok) throw new Error('RUNTIME_SECURITY_PACKAGE_UNAVAILABLE');
const bytes = Buffer.from(await response.arrayBuffer());
if (createHash('sha256').update(bytes).digest('hex') !== expected)
  throw new Error('RUNTIME_SECURITY_PACKAGE_CHECKSUM_MISMATCH');
await writeFile('/tmp/libssl.deb', bytes);
execFileSync('dpkg-deb', ['-x', '/tmp/libssl.deb', '/patched']);
execFileSync('dpkg-deb', ['-e', '/tmp/libssl.deb', '/tmp/libssl-control']);
const control = await readFile('/tmp/libssl-control/control', 'utf8');
if (
  !control.includes(`Version: ${policy.openssl.version}\n`) ||
  !control.includes('Package: libssl3t64\n')
)
  throw new Error('RUNTIME_SECURITY_PACKAGE_METADATA_MISMATCH');
await mkdir('/patched/var/lib/dpkg/status.d', { recursive: true });
await writeFile(
  '/patched/var/lib/dpkg/status.d/libssl3t64',
  control.trim() + '\nStatus: install ok installed\n',
);
await copyFile('/tmp/libssl-control/md5sums', '/patched/var/lib/dpkg/status.d/libssl3t64.md5sums');
console.log(
  'Verified and staged the exact vendor OpenSSL security package, including package inventory.',
);
