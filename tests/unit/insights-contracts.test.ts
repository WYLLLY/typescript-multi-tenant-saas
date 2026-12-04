import { readFileSync } from 'node:fs';
import type {
  OpenAPIObject,
  SchemaObject,
} from '@nestjs/swagger/dist/interfaces/open-api-spec.interface';
import { expect, it } from 'vitest';

const document = JSON.parse(readFileSync('docs/openapi-insights.json', 'utf8')) as OpenAPIObject;
const schema = (name: string) => document.components!.schemas![name] as SchemaObject;

it('publishes the same defined cookie security scheme as the generated BFF contract', () => {
  const schemes = Object.keys(document.components!.securitySchemes!);
  for (const path of Object.values(document.paths))
    for (const operation of [path.get]) {
      expect(operation).toBeDefined();
      for (const requirement of operation!.security ?? document.security ?? [])
        for (const name of Object.keys(requirement)) expect(schemes).toContain(name);
    }
});
it('publishes read-only, uncached insight endpoints and bounded integer audit pagination', () => {
  expect(Object.keys(document.paths)).toHaveLength(3);
  for (const [path, methods] of Object.entries(document.paths)) {
    expect(methods.post).toBeUndefined();
    const operation = methods.get!;
    const response = operation.responses['200']!;
    expect('$ref' in response ? undefined : response.headers?.['Cache-Control']).toBeDefined();
    for (const status of ['401', '403', '404', '422', '503']) {
      const problem = operation.responses[status]!;
      expect(
        '$ref' in problem ? undefined : problem.content?.['application/problem+json'],
      ).toBeDefined();
    }
    if (path.endsWith('/audit-events')) {
      const limit = operation.parameters!.find((p) => !('$ref' in p) && p.name === 'limit')!;
      expect('$ref' in limit ? undefined : limit.schema).toMatchObject({
        type: 'integer',
        minimum: 1,
        maximum: 100,
      });
    }
  }
});
it('exposes an explicit redacted audit projection and bounded nullable dashboard fields', () => {
  expect(Object.keys(schema('AuditEventResponse').properties!).sort()).toEqual(
    ['id', 'createdAt', 'actorType', 'actorId', 'action', 'resourceType', 'resourceId'].sort(),
  );
  expect(Object.keys(schema('InsightBillingResponse').properties!).sort()).toEqual(
    ['mode', 'plan', 'growthAllowed', 'reason', 'limits', 'graceEndsAt', 'staleAt'].sort(),
  );
  expect((schema('AuditPageResponse').properties!.nextCursor as SchemaObject).nullable).toBe(true);
  expect((schema('DashboardResponse').properties!.myTasks as SchemaObject).maxItems).toBe(5);
  expect((schema('MyTaskResponse').properties!.dueDate as SchemaObject).nullable).toBe(true);
});
