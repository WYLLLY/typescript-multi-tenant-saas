import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { stat } from 'node:fs/promises';

if (process.platform !== 'linux')
  throw new Error('PRISMA_CONTAINER_ENGINE_ACQUISITION_REQUIRES_LINUX');
const rootRequire = createRequire(import.meta.url);
const prismaRequire = createRequire(rootRequire.resolve('prisma/package.json'));
const engineMain = prismaRequire.resolve('@prisma/engines');
const engineRoot = dirname(dirname(engineMain));
const engineRequire = createRequire(engineMain);
const { download, BinaryType } = engineRequire('@prisma/fetch-engine');
const { enginesVersion } = engineRequire('@prisma/engines-version');
const targets = ['linux-arm64-openssl-3.0.x', 'debian-openssl-3.0.x'];
await download({
  binaries: { [BinaryType.SchemaEngineBinary]: engineRoot },
  version: enginesVersion,
  binaryTargets: targets,
  failSilent: false,
  showProgress: true,
});
for (const target of targets)
  if (!(await stat(join(engineRoot, `schema-engine-${target}`))).size)
    throw new Error('PRISMA_CONTAINER_ENGINE_MISSING');
console.log(
  'Verified acquisition of Prisma OpenSSL3 CLI engines for Linux ARM64 and AMD64; no database contacted.',
);
