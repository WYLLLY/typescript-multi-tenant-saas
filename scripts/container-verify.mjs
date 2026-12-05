import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { get } from 'node:https';
import { compose, docker, local, targets } from './container-common.mjs';
import { withImageArchive } from './container-scan-archive.mjs';

await mkdir(local, { recursive: true, mode: 0o700 });
const receipt = JSON.parse(await readFile(join(local, 'image-build-receipt.json'), 'utf8'));
const checks = [];
function assert(condition, code) {
  if (!condition) throw new Error(code);
  checks.push(code);
}
for (const target of targets) {
  const tag = `projet9-m7-${target}:local`;
  const [image] = JSON.parse(docker(['image', 'inspect', tag], { capture: true }));
  assert(image.Config.User === '1000:1000', `${target}_NONROOT`);
  assert(
    !(image.Config.Env ?? []).some((value) =>
      /^(?:\w*DATABASE_URL|\w*PASSWORD|BFF_TOKEN|TOKEN_ENCRYPTION_KEY|CURSOR_SECRET|SIMULATION_WEBHOOK_SECRET)=/.test(
        value,
      ),
    ),
    `${target}_NO_BUILD_CREDENTIALS`,
  );
  const code = `const fs=require('node:fs'); if(process.getuid()!==1000) process.exit(1); for(const p of ['/app/.env','/app/.git','/app/.local']) if(fs.existsSync(p)) process.exit(2); let denied=false; try{fs.writeFileSync('/app/write-probe','synthetic')}catch(e){denied=e.code==='EROFS'} if(!denied) process.exit(3); fs.writeFileSync('/tmp/write-probe','synthetic');`;
  docker(
    [
      'run',
      '--rm',
      '--network',
      'none',
      '--read-only',
      '--cap-drop',
      'ALL',
      '--security-opt',
      'no-new-privileges',
      '--tmpfs',
      '/tmp:rw,noexec,nosuid,size=16m,mode=1777',
      '--entrypoint',
      'node',
      tag,
      '-e',
      code,
    ],
    { capture: true },
  );
  checks.push(`${target}_READONLY_RUNTIME`);
}
const ids = compose(['ps', '-q'], { capture: true }).trim().split(/\s+/).filter(Boolean);
const containers = JSON.parse(docker(['inspect', ...ids], { capture: true }));
for (const [service, target] of Object.entries({
  web: 'web',
  api: 'api',
  worker: 'worker',
  db: 'postgres',
  mail: 'mailpit',
  edge: 'caddy',
})) {
  const running = containers.find(
    (item) => item.Config.Labels['com.docker.compose.service'] === service,
  );
  const built = receipt.images.find((item) => item.target === target);
  assert(
    running?.State.Running && built && running.Image === built.id,
    `${service}_RUNNING_IMAGE_MATCHES_BUILD`,
  );
}
for (const service of ['web', 'api', 'worker', 'edge', 'mail']) {
  const container = containers.find(
    (item) => item.Config.Labels['com.docker.compose.service'] === service,
  );
  assert(container && container.State.Running, `${service}_RUNNING`);
  if (['web', 'api', 'worker'].includes(service))
    assert(container.State.Health?.Status === 'healthy', `${service}_HEALTHY`);
  assert(
    container.HostConfig.ReadonlyRootfs &&
      container.Config.User === '1000:1000' &&
      container.HostConfig.CapDrop.includes('ALL') &&
      container.HostConfig.SecurityOpt.includes('no-new-privileges:true'),
    `${service}_RUNTIME_RESTRICTIONS`,
  );
  const keys = container.Config.Env.map((value) => value.split('=')[0]);
  const forbidden =
    service === 'web'
      ? /DATABASE_URL|PASSWORD|ENCRYPTION|CURSOR|WEBHOOK_SECRET/
      : service === 'api'
        ? /^(MIGRATOR|QUEUE|BILLING)_DATABASE_URL$/
        : service === 'worker'
          ? /^(MIGRATOR|AUTH|TENANT|WEBHOOK)_DATABASE_URL$/
          : /DATABASE_URL/;
  assert(!keys.some((key) => forbidden.test(key)), `${service}_ENVIRONMENT_BOUNDARY`);
}
for (const container of containers)
  for (const bindings of Object.values(container.HostConfig.PortBindings ?? {}))
    for (const binding of bindings ?? [])
      assert(binding.HostIp === '127.0.0.1', 'LOOPBACK_ONLY_PORT');
for (const [service, internal, external] of [
  ['db', '5432/tcp', '55449'],
  ['mail', '8025/tcp', '18027'],
  ['api', '4100/tcp', '4100'],
  ['edge', '3447/tcp', '3447'],
]) {
  const container = containers.find(
    (item) => item.Config.Labels['com.docker.compose.service'] === service,
  );
  assert(
    container?.NetworkSettings.Ports?.[internal]?.some(
      (binding) => binding.HostIp === '127.0.0.1' && binding.HostPort === external,
    ),
    `${service}_LIVE_LOOPBACK_PORT`,
  );
}
const status = await new Promise((resolve, reject) =>
  get('https://localhost:3447/login', { rejectUnauthorized: false }, (response) => {
    response.resume();
    resolve(response.statusCode);
  }).on('error', reject),
);
assert(status === 200, 'HTTPS_EDGE_LOGIN');
const direct = await fetch('http://127.0.0.1:4100/api/v1/me');
assert(direct.status === 401, 'DIRECT_API_REQUIRES_BFF');

assert(receipt.state === 'PASS', 'COMPLETE_IMAGE_BUILD_RECEIPT');
// List every regular file in every layer; do not extract arbitrary archive paths.
for (const image of receipt.images) {
  const [current] = JSON.parse(docker(['image', 'inspect', image.tag], { capture: true }));
  assert(current.Id === image.id, `${image.target}_MATCHES_BUILD_RECEIPT`);
  const code = `import tarfile,json,sys,re\nwith tarfile.open(sys.argv[1]) as outer:\n manifests=json.load(outer.extractfile('manifest.json'))\n for manifest in manifests:\n  for layer in manifest['Layers']:\n   with tarfile.open(fileobj=outer.extractfile(layer),mode='r|*') as inner:\n    for item in inner:\n     if not item.isfile(): continue\n     path=item.name\n     if re.search(r'(^|/)(\\.env(\\.[^/]*)?|\\.git|\\.local)(/|$)',path): raise SystemExit('IMAGE_LAYER_PRIVATE_INPUT')\n     if sys.argv[2]=='context-audit' and re.search(r'(^|/)(node_modules|dist|\\.next)(/|$)',path): raise SystemExit('IMAGE_CONTEXT_HOST_OUTPUT')\n`;
  await withImageArchive(local, async (archive) => {
    docker(['image', 'save', '--output', archive, current.Id]);
    execFileSync('python3', ['-c', code, archive, image.target], { stdio: 'pipe' });
  });
  checks.push(`${image.target}_ALL_LAYERS_CONTEXT_CLEAN`);
}
await writeFile(
  join(local, 'container-verification.json'),
  JSON.stringify({ createdAt: new Date().toISOString(), checks, state: 'PASS' }, null, 2) + '\n',
  { mode: 0o600 },
);
console.log(
  `Local image/runtime verification passed (${checks.length} checks); no environment values printed.`,
);
