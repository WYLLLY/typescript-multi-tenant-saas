import { readFileSync } from 'node:fs';
import type {
  OpenAPIObject,
  SchemaObject,
} from '@nestjs/swagger/dist/interfaces/open-api-spec.interface';
import { expect, it } from 'vitest';

const document = JSON.parse(readFileSync('docs/openapi-billing.json', 'utf8')) as OpenAPIObject;
const schema = (name: string) => document.components!.schemas![name] as SchemaObject;

it('publishes the billing mutation protocol and strict simulated request bodies', () => {
  for (const [path, methods] of Object.entries(document.paths)) {
    if (!path.includes('/organizations/')) continue;
    const operation = methods.post;
    if (!operation) continue;
    const headers = operation.parameters?.flatMap((p) =>
      '$ref' in p || p.in !== 'header' || !p.required ? [] : [p.name.toLowerCase()],
    );
    expect(headers).toEqual(expect.arrayContaining(['origin', 'x-csrf-token', 'idempotency-key']));
    expect(operation.responses['202']).toBeDefined();
    for (const status of ['401', '403', '404', '409', '422', '503']) {
      const response = operation.responses[status]!;
      expect(
        '$ref' in response ? undefined : response.content?.['application/problem+json'],
      ).toBeDefined();
    }
    const body = operation.requestBody!;
    expect('$ref' in body).toBe(false);
    if ('$ref' in body) continue;
    const input = body.content['application/json']!.schema!;
    expect(
      '$ref' in input
        ? schema(input.$ref.split('/').at(-1)!).additionalProperties
        : input.additionalProperties,
    ).toBe(false);
  }
  expect((schema('SimulationInput').properties!.scenario as SchemaObject).enum).toContain(
    'CANCEL_AT_PERIOD_END',
  );
});

it('models nullable operation expiry and principal-dependent state fields accurately', () => {
  expect((schema('BillingOperationResponse').properties!.expiresAt as SchemaObject).nullable).toBe(
    true,
  );
  const state = schema('BillingStateResponse');
  expect((state.properties!.mode as SchemaObject).enum).toEqual(['SIMULATION']);
  expect((state.properties!.periodEnd as SchemaObject).nullable).toBe(true);
  expect(state.required).toContain('cancelAtPeriodEnd');
  expect(state.required).not.toContain('usage');
  expect(state.required).not.toContain('operationId');
});

it('documents signed raw webhook authentication separately from the BFF cookie protocol', () => {
  const webhook = document.paths['/webhooks/stripe']!.post!;
  expect(webhook.security).toEqual([]);
  expect(webhook.parameters).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ name: 'Stripe-Signature', in: 'header', required: true }),
    ]),
  );
  expect(webhook.responses['200']).toBeDefined();
  expect(document.security).toEqual([{ session: [] }]);
});
