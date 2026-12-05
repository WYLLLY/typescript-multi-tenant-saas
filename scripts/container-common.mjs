import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
export const root = resolve(import.meta.dirname, '..');
export const local = resolve(root, '.local/m7');
export const targets = ['web', 'api', 'worker', 'migrate'];
export const imagePolicy = JSON.parse(
  readFileSync(new URL('../infra/image-policy.json', import.meta.url), 'utf8'),
);
export const scanner = imagePolicy.scanner;
export function selectDockerEnvironment(input) {
  const ci =
    input.CI === 'true' && input.APP_MODE === 'ci' && input.OPERATIONS_DOCKER_CONTEXT === 'default';
  const context = input.DOCKER_CONTEXT ?? (ci ? 'default' : 'colima-apiqa');
  if (input.DOCKER_HOST || !['colima-apiqa', ...(ci ? ['default'] : [])].includes(context))
    throw new Error('LOCAL_CONTAINER_CONTEXT_REFUSED');
  const clean = Object.fromEntries(
    Object.entries(input).filter(([key]) => !key.startsWith('DOCKER_')),
  );
  return { ...clean, DOCKER_CONTEXT: context };
}
export function assertLocalDockerEndpoint(context, endpoint, userHome = homedir()) {
  const expected =
    context === 'colima-apiqa'
      ? `unix://${resolve(userHome, '.colima/apiqa/docker.sock')}`
      : context === 'default'
        ? 'unix:///var/run/docker.sock'
        : null;
  if (!expected || endpoint.trim() !== expected)
    throw new Error('LOCAL_CONTAINER_ENDPOINT_REFUSED');
}
export const dockerEnv = selectDockerEnvironment(process.env);
export function docker(args, { capture = false, captureStderr = false, ...options } = {}) {
  const context = dockerEnv.DOCKER_CONTEXT;
  const metadata = spawnSync(
    'docker',
    ['context', 'inspect', context, '--format', '{{.Endpoints.docker.Host}}'],
    { cwd: root, env: dockerEnv, encoding: 'utf8' },
  );
  if (metadata.error || metadata.status !== 0)
    throw new Error('LOCAL_CONTAINER_CONTEXT_UNAVAILABLE');
  assertLocalDockerEndpoint(context, metadata.stdout);
  const result = spawnSync('docker', ['--context', context, ...args], {
    cwd: root,
    env: dockerEnv,
    encoding: 'utf8',
    stdio: capture ? 'pipe' : 'inherit',
    maxBuffer: 8 * 1024 * 1024,
    ...options,
  });
  if (result.error || result.status !== 0) throw new Error('LOCAL_CONTAINER_COMMAND_FAILED');
  return (result.stdout ?? '') + (captureStderr ? (result.stderr ?? '') : '');
}
export function compose(args, options) {
  return docker(
    [
      'compose',
      '--project-name',
      'projet9-m7',
      '--env-file',
      '.local/m7/compose.env',
      '-f',
      'compose.production.yaml',
      ...args,
    ],
    options,
  );
}
