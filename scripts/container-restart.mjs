import { compose, docker, local } from './container-common.mjs';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
const ids = () => compose(['ps', '-q'], { capture: true }).trim().split(/\s+/).filter(Boolean);
const before = JSON.parse(docker(['inspect', ...ids()], { capture: true }))
  .map((c) => ({ service: c.Config.Labels['com.docker.compose.service'], image: c.Image }))
  .sort((a, b) => a.service.localeCompare(b.service));
if (before.length !== 6) throw new Error('RESTART_PROFILE_INCOMPLETE');
compose(['stop', 'edge', 'web', 'api', 'worker']);
compose(['restart', 'db', 'mail']);
compose(['up', '-d', '--wait', 'db', 'mail']);
compose(['up', '-d', '--wait', '--wait-timeout', '120', 'api', 'web', 'worker', 'edge']);
const after = JSON.parse(docker(['inspect', ...ids()], { capture: true }))
  .map((c) => ({ service: c.Config.Labels['com.docker.compose.service'], image: c.Image }))
  .sort((a, b) => a.service.localeCompare(b.service));
if (JSON.stringify(before) !== JSON.stringify(after)) throw new Error('RESTART_IMAGES_CHANGED');
writeFileSync(
  join(local, 'restart-images.json'),
  JSON.stringify({ createdAt: new Date().toISOString(), state: 'PASS', images: after }) + '\n',
  { mode: 0o600 },
);
