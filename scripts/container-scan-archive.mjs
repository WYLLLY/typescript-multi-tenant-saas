import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';

export async function withImageArchive(parent, scan) {
  const directory = await mkdtemp(join(parent, 'scan-'));
  try {
    return await scan(join(directory, 'image.tar'));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
