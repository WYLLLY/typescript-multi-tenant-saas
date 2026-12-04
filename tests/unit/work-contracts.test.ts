import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const document = JSON.parse(readFileSync('docs/openapi-work.json', 'utf8')) as {
  paths: Record<
    string,
    Partial<
      Record<
        'get' | 'post' | 'patch' | 'delete',
        {
          parameters?: {
            name: string;
            in: string;
            required?: boolean;
            schema?: { type?: string };
          }[];
          responses: Record<
            string,
            { headers?: Record<string, unknown>; content?: Record<string, unknown> }
          >;
        }
      >
    >
  >;
  components: {
    schemas: Record<string, { additionalProperties?: boolean; minProperties?: number }>;
  };
};
it('publishes the strict request-body policy enforced by M4 DTO parsing', () => {
  for (const name of ['ProjectCreate', 'ProjectPatch', 'TaskCreate', 'TaskPatch', 'CommentInput'])
    expect(document.components.schemas[name]?.additionalProperties, name).toBe(false);
});
it('publishes the authenticated mutation protocol and recoverable error responses', () => {
  for (const [path, methods] of Object.entries(document.paths)) {
    for (const method of ['post', 'patch', 'delete'] as const) {
      const operation = methods[method];
      if (!operation) continue;
      const headers =
        operation.parameters
          ?.filter((p) => p.in === 'header' && p.required)
          .map((p) => p.name.toLowerCase()) ?? [];
      expect(headers, `${method} ${path}`).toEqual(
        expect.arrayContaining(['origin', 'x-csrf-token']),
      );
      for (const status of ['401', '403', '404', '409', '412', '422', '428', '500'])
        expect(
          operation.responses[status]?.content?.['application/problem+json'],
          `${method} ${path}: ${status}`,
        ).toBeDefined();
    }
  }
});
it('documents integer page sizes and versioned successful resource responses', () => {
  let integerLimits = 0,
    etags = 0;
  for (const methods of Object.values(document.paths)) {
    for (const operation of Object.values(methods)) {
      const limit = operation.parameters?.find((p) => p.in === 'query' && p.name === 'limit');
      if (limit) {
        expect(limit.schema?.type).toBe('integer');
        integerLimits++;
      }
      for (const status of ['200', '201']) if (operation.responses[status]?.headers?.ETag) etags++;
    }
  }
  expect(integerLimits).toBeGreaterThanOrEqual(4);
  expect(etags).toBeGreaterThanOrEqual(10);
});
it('publishes the nonempty patch policy so generated API consumers cannot infer empty patches are valid', () => {
  for (const name of ['ProjectPatch', 'TaskPatch'])
    expect(document.components.schemas[name]?.minProperties, name).toBe(1);
});
