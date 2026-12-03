import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const app = resolve(root, 'apps/web');
const target = resolve(app, '.next/standalone/apps/web');
if (!existsSync(resolve(target, 'server.js')))
  throw new Error('Run the Next standalone build first');
mkdirSync(resolve(target, '.next'), { recursive: true });
cpSync(resolve(app, '.next/static'), resolve(target, '.next/static'), { recursive: true });
if (existsSync(resolve(app, 'public')))
  cpSync(resolve(app, 'public'), resolve(target, 'public'), { recursive: true });
console.log('Prepared local standalone web assets; no environment files copied.');
