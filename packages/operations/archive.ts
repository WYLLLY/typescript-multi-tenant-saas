import { createCipheriv, createDecipheriv, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  constants,
  closeSync,
  fstatSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readSync,
  writeFileSync,
} from 'node:fs';
import { resolve, join } from 'node:path';
export const MAX_BACKUP_BYTES = 64 * 1024 * 1024;
const MAGIC = Buffer.from('P9AEAD01'),
  MAX_HEADER = 1024;
export interface ArchiveMetadata {
  version: 1;
  format: 'pg-custom';
  pgMajor: 18;
  database: string;
  createdAt: string;
  bytes: number;
}
export function encryptArchive(plaintext: Buffer, key: Buffer, database: string) {
  if (
    key.length !== 32 ||
    !/^projet9_(local|m7_(upgrade|restore)_[a-f0-9]{24})$/.test(database) ||
    plaintext.length > MAX_BACKUP_BYTES ||
    plaintext.subarray(0, 5).toString() !== 'PGDMP'
  )
    throw new Error('BACKUP_INPUT_INVALID');
  const metadata: ArchiveMetadata = {
      version: 1,
      format: 'pg-custom',
      pgMajor: 18,
      database,
      createdAt: new Date().toISOString(),
      bytes: plaintext.length,
    },
    header = Buffer.from(JSON.stringify(metadata)),
    length = Buffer.alloc(4);
  length.writeUInt32BE(header.length);
  const aad = Buffer.concat([MAGIC, length, header]),
    nonce = randomBytes(12),
    cipher = createCipheriv('aes-256-gcm', key, nonce);
  cipher.setAAD(aad);
  return Buffer.concat([aad, nonce, cipher.update(plaintext), cipher.final(), cipher.getAuthTag()]);
}
export function decryptArchive(
  archive: Buffer,
  key: Buffer,
): { metadata: ArchiveMetadata; plaintext: Buffer } {
  try {
    if (
      key.length !== 32 ||
      archive.length < 44 ||
      archive.length > MAX_BACKUP_BYTES + MAX_HEADER + 40 ||
      !archive.subarray(0, 8).equals(MAGIC)
    )
      throw new Error();
    const size = archive.readUInt32BE(8),
      end = 12 + size;
    if (size > MAX_HEADER || size < 2 || end + 28 > archive.length) throw new Error();
    const metadata = JSON.parse(archive.subarray(12, end).toString()) as ArchiveMetadata;
    if (
      Object.keys(metadata).sort().join(',') !==
        'bytes,createdAt,database,format,pgMajor,version' ||
      metadata.version !== 1 ||
      metadata.format !== 'pg-custom' ||
      metadata.pgMajor !== 18 ||
      typeof metadata.database !== 'string' ||
      !/^projet9_(local|m7_(upgrade|restore)_[a-f0-9]{24})$/.test(metadata.database) ||
      typeof metadata.createdAt !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(metadata.createdAt) ||
      !Number.isFinite(Date.parse(metadata.createdAt)) ||
      !Number.isSafeInteger(metadata.bytes) ||
      metadata.bytes < 5 ||
      metadata.bytes > MAX_BACKUP_BYTES ||
      archive.length - end - 28 !== metadata.bytes
    )
      throw new Error();
    const decipher = createDecipheriv('aes-256-gcm', key, archive.subarray(end, end + 12));
    decipher.setAAD(archive.subarray(0, end));
    decipher.setAuthTag(archive.subarray(-16));
    // Nothing may consume update() output until final() authenticates the complete archive.
    const pending = decipher.update(archive.subarray(end + 12, -16));
    let plaintext: Buffer;
    try {
      plaintext = Buffer.concat([pending, decipher.final()]);
      pending.fill(0);
    } catch {
      pending.fill(0);
      throw new Error();
    }
    if (plaintext.length !== metadata.bytes || plaintext.subarray(0, 5).toString() !== 'PGDMP') {
      plaintext.fill(0);
      throw new Error();
    }
    return { metadata, plaintext };
  } catch {
    throw new Error('BACKUP_AUTHENTICATION_FAILED');
  }
}
export function operationsDirectory(root = process.cwd()) {
  const base = resolve(root, '.local');
  try {
    mkdirSync(base, { mode: 0o700 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST')
      throw new Error('ARTIFACT_PATH_REFUSED');
  }
  for (const directory of [base, join(base, 'operations')]) {
    if (directory !== base)
      try {
        mkdirSync(directory, { mode: 0o700 });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST')
          throw new Error('ARTIFACT_PATH_REFUSED');
      }
    const stat = lstatSync(directory);
    if (
      !stat.isDirectory() ||
      stat.isSymbolicLink() ||
      (stat.mode & 0o077) !== 0 ||
      stat.uid !== process.getuid?.()
    )
      throw new Error('ARTIFACT_PATH_REFUSED');
  }
  return join(base, 'operations');
}
export function artifactPath(name: string, root = process.cwd()) {
  if (!/^(backup_[a-f0-9]{24}\.p9backup|backup-key\.bin)$/.test(name))
    throw new Error('ARTIFACT_PATH_REFUSED');
  return join(operationsDirectory(root), name);
}
export function writeExclusive(path: string, value: Buffer) {
  const fd = openSync(
    path,
    constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
    0o600,
  );
  try {
    writeFileSync(fd, value);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}
export function readPrivate(path: string, maximum: number) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const stat = fstatSync(fd);
    if (
      !stat.isFile() ||
      (stat.mode & 0o777) !== 0o600 ||
      stat.uid !== process.getuid?.() ||
      stat.size > maximum
    )
      throw new Error('ARTIFACT_PATH_REFUSED');
    const value = Buffer.alloc(stat.size);
    let offset = 0;
    while (offset < value.length) {
      const count = readSync(fd, value, offset, value.length - offset, offset);
      if (count === 0) throw new Error('ARTIFACT_CHANGED');
      offset += count;
    }
    if (fstatSync(fd).size !== stat.size) {
      value.fill(0);
      throw new Error('ARTIFACT_CHANGED');
    }
    return value;
  } finally {
    closeSync(fd);
  }
}
export function createBackupKey(root = process.cwd()) {
  const path = artifactPath('backup-key.bin', root),
    key = randomBytes(32);
  try {
    writeExclusive(path, key);
  } finally {
    key.fill(0);
  }
  return path;
}
export function backupKey(root = process.cwd()) {
  const key = readPrivate(artifactPath('backup-key.bin', root), 32);
  if (key.length !== 32) throw new Error('BACKUP_KEY_INVALID');
  const session = process.env.TOKEN_ENCRYPTION_KEY;
  if (
    session &&
    /^[a-f0-9]{64}$/i.test(session) &&
    timingSafeEqual(key, Buffer.from(session, 'hex'))
  ) {
    key.fill(0);
    throw new Error('BACKUP_KEY_MUST_BE_DISTINCT');
  }
  return key;
}
