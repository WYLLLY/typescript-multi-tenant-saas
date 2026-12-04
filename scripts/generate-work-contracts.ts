import 'reflect-metadata';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { DocumentBuilder, SwaggerModule, type OpenAPIObject } from '@nestjs/swagger';
import openapiTS, { astToString } from 'openapi-typescript';
import { format, resolveConfig } from 'prettier';
import { createApi } from '../apps/api/src/app';
import { WorkModule } from '../apps/api/src/work';

// Metadata generation must never discover credentials or contact a database.
// These values exist in this process only; no .env file is loaded or modified.
process.env.AUTH_DATABASE_URL = 'postgresql://127.0.0.1:1/contracts';
process.env.TENANT_DATABASE_URL = 'postgresql://127.0.0.1:1/contracts';
process.env.BFF_TOKEN = 'contract-generation-only-token-no-runtime-use';
process.env.CURSOR_SECRET = 'contract-generation-only-cursor-key-no-runtime-use';
process.env.PUBLIC_ORIGIN = 'https://contracts.example.test';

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
    const config = new DocumentBuilder()
      .setTitle('Workspace M4 work API')
      .setDescription('Browser-facing BFF contracts for projects, tasks and plain-text comments.')
      .setVersion('1')
      .addCookieAuth('__Host-session', { type: 'apiKey', in: 'cookie' }, 'session')
      .build();
    const document = SwaggerModule.createDocument(app, config, { include: [WorkModule] });
    document.security = [{ session: [] }];
    strictRequestBodies(document);
    if (!Object.keys(document.paths).length) throw new Error('No M4 routes discovered');
    const schema = JSON.stringify(document, null, 2);
    const ast = await openapiTS(Buffer.from(schema));
    const artifacts = [
      ['docs/openapi-work.json', schema],
      ['packages/contracts/src/work-api.d.ts', astToString(ast)],
    ] as const;
    for (const [file, contents] of artifacts) {
      const path = resolve(file);
      const formatted = await format(contents, { ...(await resolveConfig(path)), filepath: path });
      if (check) {
        const existing = await readFile(path, 'utf8').catch(() => '');
        if (existing !== formatted)
          throw new Error(`Stale M4 contract artifact: ${file}; run pnpm contracts:generate`);
      } else {
        await writeFile(path, formatted);
      }
    }
    console.log(
      check
        ? 'M4 contract artifacts match backend metadata.'
        : 'Generated M4 OpenAPI and TypeScript contracts.',
    );
  } finally {
    await app.close();
  }
}
main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'M4 contract generation failed');
  process.exitCode = 1;
});
