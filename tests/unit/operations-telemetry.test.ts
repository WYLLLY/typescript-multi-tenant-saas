import { mkdtemp, readFile, stat, writeFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { InMemorySpanExporter } from '@opentelemetry/sdk-trace';
import { createOperations, type OperationFields } from '../../packages/runtime/src/operations';
import {
  workerHeartbeat,
  workerHealthy,
  clearHeartbeat,
} from '../../packages/runtime/src/worker-health';

afterEach(() => vi.unstubAllEnvs());
it('exports actual spans without private fields, arbitrary correlation, events or status descriptions', async () => {
  const logs: string[] = [],
    exporter = new InMemorySpanExporter();
  const operations = createOperations(
    'api',
    {
      write: (chunk: string) => {
        logs.push(chunk);
      },
    },
    exporter,
  );
  const privateValue = 'synthetic-private-canary';
  const finish = operations.begin('http.request', {
    method: 'GET',
    requestId: privateValue,
    url: privateValue,
    headers: privateValue,
  } as OperationFields);
  finish({ status: 503, outcome: 'failed', error: privateValue } as OperationFields);
  await operations.flush();
  const spans = exporter.getFinishedSpans();
  expect(spans).toHaveLength(1);
  expect(spans[0]!.name).toBe('http.request');
  expect(spans[0]!.status).toEqual({ code: 2 });
  expect(spans[0]!.events).toEqual([]);
  expect(spans[0]!.links).toEqual([]);
  expect(spans[0]!.attributes).toMatchObject({ method: 'GET', status: 503, outcome: 'failed' });
  expect(spans[0]!.attributes).not.toHaveProperty('requestId');
  expect(
    JSON.stringify({
      logs,
      spans: spans.map((s) => ({
        name: s.name,
        resource: s.resource.attributes,
        status: s.status,
        attributes: s.attributes,
        events: s.events,
        links: s.links,
      })),
    }),
  ).not.toContain(privateValue);
  await operations.close();
});
it.each([
  'OTEL_EXPORTER_OTLP_ENDPOINT',
  'OTEL_RESOURCE_ATTRIBUTES',
  'OTEL_SERVICE_NAME',
  'OTEL_TRACES_SAMPLER',
])('rejects ambient %s before starting telemetry', (key) => {
  vi.stubEnv(key, 'synthetic-private-canary');
  expect(() => createOperations('api')).toThrow('RUNTIME_CONFIG_INVALID');
});
it('keeps logging failure outside the business result', async () => {
  const operations = createOperations('worker', {
    write() {
      throw new Error('synthetic-private-canary');
    },
  });
  expect(() => operations.begin('worker.mail')({ outcome: 'claimed' })).not.toThrow();
  await operations.close();
});
it('requires a fresh heartbeat belonging to a live local worker', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'p9-heartbeat-')),
    file = join(directory, 'heartbeat.json');
  try {
    await workerHeartbeat(file, 1000000);
    expect(await workerHealthy(file, 1000001)).toBe(true);
    expect(await workerHealthy(file, 1120000)).toBe(false);
    expect((await stat(file)).mode & 0o777).toBe(0o600);
    expect(await workerHealthy(file, 994999)).toBe(false);
    await writeFile(file, JSON.stringify({ version: 1, pid: 2147483647, at: 1000000 }));
    expect(await workerHealthy(file, 1000001)).toBe(false);
    await writeFile(file, 'invalid');
    expect(await workerHealthy(file)).toBe(false);
    await workerHeartbeat(file, 1000000);
    await clearHeartbeat(file);
    await expect(readFile(file)).rejects.toThrow();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

it('refuses a heartbeat directory symlink without changing its target', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'p9-heartbeat-boundary-'));
  try {
    const target = join(directory, 'owned-target');
    await writeFile(target, 'preserved');
    await symlink(directory, join(directory, 'alias'));
    await expect(workerHeartbeat(join(directory, 'alias', 'heartbeat.json'))).rejects.toThrow(
      'WORKER_HEALTH_DIRECTORY_INVALID',
    );
    expect(await readFile(target, 'utf8')).toBe('preserved');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
