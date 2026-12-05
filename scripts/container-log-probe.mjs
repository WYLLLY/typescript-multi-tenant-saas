import { randomUUID } from 'node:crypto';
import { get } from 'node:https';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { docker, local, root } from './container-common.mjs';
import { createLogProbeFixtures } from './container-log-fixtures.mjs';

await mkdir(local, { recursive: true, mode: 0o700 });
const config = await readFile(join(root, 'infra/Caddyfile.production'), 'utf8');
const fixtures = await createLogProbeFixtures(config, local);
const network = `projet9-m7-log-network-${randomUUID()}`;
let networkCreated = false;
async function probe(path, expectLeak) {
  const marker = `synthetic-privacy-${randomUUID()}`;
  const name = `projet9-m7-log-probe-${randomUUID()}`;
  let created = false;
  try {
    let adapted;
    try {
      adapted = JSON.parse(
        docker(
          [
            'run',
            '--rm',
            '--network',
            'none',
            '--user',
            '1000:1000',
            '--read-only',
            '--cap-drop',
            'ALL',
            '--security-opt',
            'no-new-privileges',
            '--mount',
            `type=bind,src=${path},dst=/etc/caddy/Caddyfile,readonly`,
            'projet9-m7-caddy:local',
            'caddy',
            'adapt',
            '--config',
            '/etc/caddy/Caddyfile',
            '--adapter',
            'caddyfile',
          ],
          { capture: true },
        ),
      );
    } catch {
      throw new Error(
        expectLeak ? 'EDGE_LOG_BASELINE_ADAPT_FAILED' : 'EDGE_LOG_FIXED_ADAPT_FAILED',
      );
    }
    if (!expectLeak && adapted.logging?.logs?.default?.writer?.output !== 'discard')
      throw new Error('EDGE_PRIVATE_LOG_POLICY_MISSING');
    docker(
      [
        'create',
        '--name',
        name,
        '--label',
        'projet9.milestone=m7-log-probe',
        '--network',
        network,
        '--add-host',
        'web:127.0.0.1',
        '--add-host',
        'api:127.0.0.1',
        '--user',
        '1000:1000',
        '--read-only',
        '--cap-drop',
        'ALL',
        '--security-opt',
        'no-new-privileges',
        '--tmpfs',
        '/data:rw,noexec,nosuid,size=16m,uid=1000,gid=1000',
        '--tmpfs',
        '/config:rw,noexec,nosuid,size=16m,uid=1000,gid=1000',
        '--tmpfs',
        '/tmp:rw,noexec,nosuid,size=16m,uid=1000,gid=1000',
        '--publish',
        '127.0.0.1:3447:3447',
        '--mount',
        `type=bind,src=${path},dst=/etc/caddy/Caddyfile,readonly`,
        'projet9-m7-caddy:local',
      ],
      { capture: true },
    );
    created = true;
    docker(['start', name], { capture: true });
    const request = () =>
      new Promise((resolve) => {
        const req = get(
          `https://127.0.0.1:3447/${marker}?canary=${marker}`,
          {
            rejectUnauthorized: false,
            servername: 'localhost',
            headers: {
              Host: 'localhost:3447',
              Cookie: `synthetic_canary=${marker}`,
              Authorization: `Synthetic ${marker}`,
            },
          },
          (response) => {
            response.resume();
            resolve(response.statusCode);
          },
        );
        req.on('error', () => resolve(0));
        req.setTimeout(1500, () => req.destroy());
      });
    let status = 0;
    for (let attempt = 0; attempt < 30 && status !== 502; attempt++) {
      status = await request();
      if (status !== 502) await new Promise((resolve) => setTimeout(resolve, 200));
    }
    if (status !== 502) throw new Error('EDGE_PRIVACY_PROBE_REQUIRES_UNAVAILABLE_UPSTREAM');
    const logs = docker(['logs', name], { capture: true, captureStderr: true });
    const leaked = logs.includes(marker);
    if (expectLeak && !leaked) throw new Error('EDGE_LOG_NEGATIVE_CONTROL_NOT_OBSERVED');
    if (
      !expectLeak &&
      (leaked ||
        logs.includes('synthetic_canary') ||
        logs.includes('Authorization') ||
        logs.includes('Cookie'))
    )
      throw new Error('EDGE_PRIVATE_DATA_LOGGED');
    return { status, canaryLogged: leaked };
  } finally {
    if (created) docker(['rm', '-f', name], { capture: true });
  }
}
try {
  docker(['network', 'create', '--label', 'projet9.milestone=m7-log-probe', network], {
    capture: true,
  });
  networkCreated = true;
  const negativeControl = await probe(fixtures.baselinePath, true);
  const fixed = await probe(fixtures.fixedPath, false);
  await writeFile(
    join(local, 'edge-log-privacy.json'),
    JSON.stringify(
      {
        state: 'PASS',
        negativeControl,
        fixed,
        streams: 'stdout+stderr',
        policy:
          'Default edge logs discarded; application allowlisted logs and health remain separate',
        checkedAt: new Date().toISOString(),
      },
      null,
      2,
    ) + '\n',
    { mode: 0o600 },
  );
  console.log(
    'Edge privacy: actual baseline leak observed; fixed 502 canary absent from both stdout and stderr.',
  );
} finally {
  try {
    if (networkCreated) docker(['network', 'rm', network], { capture: true });
  } finally {
    await fixtures.cleanup();
  }
}
