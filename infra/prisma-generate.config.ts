import { defineConfig } from 'prisma/config';

// Client generation is offline from PostgreSQL and has no datasource credentials.
export default defineConfig({ schema: '../prisma/schema.prisma' });
