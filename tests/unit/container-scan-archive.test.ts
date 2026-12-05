import { mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { withImageArchive } from '../../scripts/container-scan-archive.mjs';

it('reclaims each archive before saving the next and preserves unrelated files', async () => {
  const parent = await mkdtemp(join(tmpdir(), 'p9-image-archive-'));
  try {
    await writeFile(join(parent, 'existing.tar'), 'unrelated');
    const paths = [];
    for (const image of ['web', 'api']) {
      expect(await readdir(parent)).toEqual(['existing.tar']);
      await withImageArchive(parent, async (archive: string) => {
        paths.push(archive);
        await writeFile(archive, image);
        expect((await stat(join(archive, '..'))).mode & 0o777).toBe(0o700);
      });
    }
    expect(new Set(paths).size).toBe(2);
    expect(await readdir(parent)).toEqual(['existing.tar']);
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
});

it('removes partial Docker save files on failure without masking the scan error', async () => {
  const parent = await mkdtemp(join(tmpdir(), 'p9-image-archive-'));
  try {
    await expect(
      withImageArchive(parent, async (archive: string) => {
        await writeFile(join(archive, '..', '.docker_temp_fixture'), 'partial');
        throw new Error('ENOSPC_FIXTURE');
      }),
    ).rejects.toThrow('ENOSPC_FIXTURE');
    expect(await readdir(parent)).toEqual([]);
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
});
