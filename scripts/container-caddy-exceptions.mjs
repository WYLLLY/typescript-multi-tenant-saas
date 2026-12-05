import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { compose, docker, root } from './container-common.mjs';
import { assertCaddyExceptionBinding } from './container-policy.mjs';

export async function caddyExceptions(image, buildImageId) {
  const policy = JSON.parse(
    await readFile(join(root, 'infra/caddy-local-exceptions.json'), 'utf8'),
  );
  const digest = async (path) =>
    createHash('sha256')
      .update(await readFile(join(root, path)))
      .digest('hex');
  const adaptedText = docker(
    [
      'run',
      '--rm',
      '--network',
      'none',
      '--mount',
      `type=bind,src=${join(root, 'infra/Caddyfile.production')},dst=/etc/caddy/Caddyfile,readonly`,
      image.Id,
      'caddy',
      'adapt',
      '--config',
      '/etc/caddy/Caddyfile',
      '--adapter',
      'caddyfile',
    ],
    { capture: true },
  );
  const adapted = JSON.parse(adaptedText);
  let closedHandlers =
    adapted.admin?.disabled === true &&
    adapted.logging?.logs?.default?.writer?.output === 'discard';
  const visit = (value) => {
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    if (!value || typeof value !== 'object') return;
    if (value.handler && !['headers', 'subroute', 'reverse_proxy'].includes(value.handler))
      closedHandlers = false;
    if (
      value.handler === 'reverse_proxy' &&
      (!value.upstreams?.length ||
        value.upstreams.some((upstream) => !['api:4100', 'web:3100'].includes(upstream.dial)))
    )
      closedHandlers = false;
    Object.values(value).forEach(visit);
  };
  visit(adapted);
  const tls = adapted.apps?.tls?.automation?.policies;
  if (
    !tls?.length ||
    tls.some(
      (item) =>
        !item.issuers?.length || item.issuers.some((issuer) => issuer.module !== 'internal'),
    )
  )
    closedHandlers = false;
  const topology = JSON.parse(compose(['config', '--format', 'json'], { capture: true }));
  const services = Object.values(topology.services);
  const localTopology =
    topology.name === 'projet9-m7' &&
    topology.networks?.back?.internal === true &&
    topology.networks?.data?.internal === true &&
    services.every((service) =>
      (service.ports ?? []).every((port) => port.host_ip === '127.0.0.1'),
    ) &&
    ['local', 'ci'].includes(topology.services.api?.environment?.APP_MODE) &&
    topology.services.api?.environment?.BILLING_MODE === 'simulation' &&
    topology.services.api?.environment?.PUBLIC_ORIGIN === 'https://localhost:3447';
  const binarySha256 = docker(
    ['run', '--rm', '--network', 'none', '--entrypoint', 'sha256sum', image.Id, '/usr/bin/caddy'],
    { capture: true },
  ).split(/\s/)[0];
  const version = docker(['run', '--rm', '--network', 'none', image.Id, 'caddy', 'version'], {
    capture: true,
  })
    .trim()
    .split(' ')[0];
  const binding = {
    imageId: image.Id,
    buildImageId,
    architecture: image.Architecture,
    binarySha256,
    version,
    configSha256: await digest('infra/Caddyfile.production'),
    composeSha256: await digest('compose.production.yaml'),
    recipeSha256: await digest('Dockerfile.dependencies'),
    adaptedSha256: createHash('sha256').update(adaptedText).digest('hex'),
    localTopology,
    closedHandlers,
    expiresAt: policy.expiresAt,
  };
  return {
    allowedFindings: assertCaddyExceptionBinding(policy, binding),
    binding,
    basis: policy.basis,
  };
}
