import 'reflect-metadata';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { DocumentBuilder, SwaggerModule, type OpenAPIObject } from '@nestjs/swagger';
import openapiTS, { astToString } from 'openapi-typescript';
import { format, resolveConfig } from 'prettier';
import { createApi } from '../apps/api/src/app';
import { WorkModule } from '../apps/api/src/work';
import { BillingModule } from '../apps/api/src/billing';
import { InsightsModule } from '../apps/api/src/insights';

// Metadata generation must never discover credentials or contact a database.
// These values exist in this process only; no .env file is loaded or modified.
process.env.AUTH_DATABASE_URL = 'postgresql://p9_auth:synthetic@127.0.0.1:55439/projet9_local';
process.env.TENANT_DATABASE_URL = 'postgresql://p9_tenant:synthetic@127.0.0.1:55439/projet9_local';
process.env.BFF_TOKEN = 'contract-generation-only-token-no-runtime-use';
process.env.CURSOR_SECRET = 'contract-generation-only-cursor-key-no-runtime-use';
process.env.PUBLIC_ORIGIN = 'https://localhost:3443';
process.env.TOKEN_ENCRYPTION_KEY = '0123456789abcdef'.repeat(4);
process.env.APP_MODE = 'ci';
process.env.BILLING_MODE = 'simulation';
process.env.WEBHOOK_DATABASE_URL =
  'postgresql://p9_webhook:synthetic@127.0.0.1:55439/projet9_local';
process.env.SIMULATOR_DATABASE_URL =
  'postgresql://p9_simulator:synthetic@127.0.0.1:55439/projet9_local';
process.env.SIMULATION_WEBHOOK_SECRET = 'contract-generation-only-webhook-secret-no-runtime-use';

/** Match the shared runtime parser without duplicating any DTO field schema. */
function strictRequestBodies(document: OpenAPIObject) {
  for (const path of Object.values(document.paths)) {
    for (const method of ['post', 'patch', 'delete'] as const) {
      const body = path[method]?.requestBody;
      if (!body || '$ref' in body) continue;
      const schema = body.content['application/json']?.schema;
      if (!schema || !('$ref' in schema)) continue;
      const name = schema.$ref.split('/').at(-1)!;
      const input = document.components?.schemas?.[name];
      if (!input || '$ref' in input || input.type !== 'object') continue;
      input.additionalProperties = false;
      if (method === 'patch') input.minProperties = 1;
    }
  }
}

async function main() {
  const check = process.argv.includes('--check');
  const app = await createApi();
  try {
    for (const target of [
      { name: 'work', title: 'Workspace M4 work API', module: WorkModule },
      { name: 'billing', title: 'Workspace SIMULATION billing API', module: BillingModule },
      { name: 'insights', title: 'Workspace dashboard and audit API', module: InsightsModule },
    ]) {
      const config = new DocumentBuilder()
        .setTitle(target.title)
        .setDescription(
          target.name === 'insights'
            ? 'Authorized organization/team dashboards and redacted administrator audit reads.'
            : target.name === 'billing'
              ? 'Local/CI synthetic billing only; authenticated BFF routes and signed raw webhook ingress. No external Stripe service.'
              : 'Browser-facing BFF contracts for projects, tasks and plain-text comments.',
        )
        .setVersion('1')
        .addCookieAuth('__Host-session', { type: 'apiKey', in: 'cookie' }, 'session')
        .build();
      const document = SwaggerModule.createDocument(app, config, { include: [target.module] });
      document.security = [{ session: [] }];
      // The sole public ingress authenticates signed raw bytes, never cookies.
      const webhook = document.paths['/webhooks/stripe']?.post;
      if (webhook) webhook.security = [];
      strictRequestBodies(document);
      if (!Object.keys(document.paths).length)
        throw new Error(`No ${target.name} routes discovered`);
      const schema = JSON.stringify(document, null, 2);
      const ast = await openapiTS(Buffer.from(schema));
      const artifacts = [
        [`docs/openapi-${target.name}.json`, schema],
        [`packages/contracts/src/${target.name}-api.d.ts`, astToString(ast)],
      ] as const;
      for (const [file, contents] of artifacts) {
        const path = resolve(file);
        const formatted = await format(contents, {
          ...(await resolveConfig(path)),
          filepath: path,
        });
        if (check) {
          const existing = await readFile(path, 'utf8').catch(() => '');
          if (existing !== formatted)
            throw new Error(`Stale contract artifact: ${file}; run pnpm contracts:generate`);
        } else {
          await writeFile(path, formatted);
        }
      }
      console.log(
        check
          ? `${target.name} contract artifacts match backend metadata.`
          : `Generated ${target.name} OpenAPI and TypeScript contracts.`,
      );
    }
  } finally {
    await app.close();
  }
}
main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Contract generation failed');
  process.exitCode = 1;
});
