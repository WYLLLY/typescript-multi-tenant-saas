import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { lstat, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { docker, dockerEnv, local, root, targets } from './container-common.mjs';

await mkdir(local, { recursive: true, mode: 0o700 });
const files = execFileSync(
  'git',
  ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
  { cwd: root },
)
  .toString()
  .split('\0')
  .filter(Boolean);
const inputs = [];
for (const path of [...new Set(files)].sort()) {
  if (!(await lstat(join(root, path))).isFile())
    throw new Error('IMAGE_BUILD_REQUIRES_REGULAR_INPUTS');
  inputs.push({
    path,
    sha256: createHash('sha256')
      .update(await readFile(join(root, path)))
      .digest('hex'),
  });
}
await writeFile(
  join(local, 'image-build-receipt.json'),
  JSON.stringify({ state: 'RUNNING', createdAt: new Date().toISOString() }) + '\n',
  { mode: 0o600 },
);
const images = [];
for (const target of ['postgres', 'mailpit', 'caddy', ...targets, 'context-audit']) {
  const tag = `projet9-m7-${target}:local`;
  const file = ['postgres', 'mailpit', 'caddy'].includes(target)
    ? 'Dockerfile.dependencies'
    : 'Dockerfile';
  docker(['build', '--file', file, '--target', target, '--tag', tag, '.'], {
    env: { ...dockerEnv, DOCKER_BUILDKIT: '0' },
  });
  const [image] = JSON.parse(docker(['image', 'inspect', tag], { capture: true }));
  images.push({ target, tag, id: image.Id, architecture: image.Architecture, os: image.Os });
}
let stable = true;
const finalFiles = execFileSync(
  'git',
  ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
  { cwd: root },
)
  .toString()
  .split('\0')
  .filter(Boolean);
if (
  JSON.stringify([...new Set(finalFiles)].sort()) !==
  JSON.stringify(inputs.map((input) => input.path))
)
  stable = false;
for (const input of inputs)
  if (
    createHash('sha256')
      .update(await readFile(join(root, input.path)))
      .digest('hex') !== input.sha256
  )
    stable = false;
await writeFile(
  join(local, 'image-build-receipt.json'),
  JSON.stringify(
    {
      createdAt: new Date().toISOString(),
      state: stable ? 'PASS' : 'INPUTS_CHANGED',
      baseCommit: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root }).toString().trim(),
      dependencyMode: 'fresh Linux frozen pnpm install, compiled, production-pruned',
      inputs,
      images,
    },
    null,
    2,
  ) + '\n',
  { mode: 0o600 },
);
if (!stable) throw new Error('IMAGE_BUILD_INPUTS_CHANGED_DURING_BUILD');
console.log(
  'Built local production targets and context audit image. Receipt records image IDs and source hashes; no secrets.',
);
