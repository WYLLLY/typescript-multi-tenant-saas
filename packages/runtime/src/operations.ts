import pino, { type DestinationStream } from 'pino';
import { SpanStatusCode } from '@opentelemetry/api';
import {
  TracerProvider,
  SimpleSpanProcessor,
  AlwaysOnSampler,
  type SpanExporter,
} from '@opentelemetry/sdk-trace';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { assertLocalTelemetry } from './config';

export type Operation = 'http.request' | 'tenant.transaction' | 'worker.mail' | 'worker.billing';
export type Component = 'api' | 'database' | 'worker';
const names = new Set<Operation>([
  'http.request',
  'tenant.transaction',
  'worker.mail',
  'worker.billing',
]);
const methods = new Set(['GET', 'HEAD', 'POST', 'PATCH', 'DELETE', 'PUT', 'OPTIONS']);
export interface OperationFields {
  requestId?: string;
  method?: string;
  status?: number;
  outcome?: 'ok' | 'failed' | 'idle' | 'claimed';
}
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

/** Local manual OpenTelemetry spans and allowlisted Pino events; never auto-captures IO. */
export function createOperations(
  component: Component,
  sink?: DestinationStream,
  inspectionExporter?: SpanExporter,
) {
  assertLocalTelemetry();
  const logger = pino(
    {
      base: { component },
      level: 'info',
      redact: {
        paths: ['password', 'token', 'cookie', 'authorization', 'body', 'headers', 'url'],
        remove: true,
      },
    },
    sink,
  );
  const exporter: SpanExporter = {
    export(spans, callback) {
      try {
        for (const span of spans)
          logger.info({
            event: 'trace.finished',
            operation: names.has(span.name as Operation) ? span.name : 'unknown',
            traceId: span.spanContext().traceId,
            spanId: span.spanContext().spanId,
          });
        callback({ code: 0 });
      } catch {
        callback({ code: 1 });
      }
    },
    async shutdown() {},
  };
  const provider = new TracerProvider({
    resource: resourceFromAttributes({
      'service.name': `workspace-${component}`,
      'service.version': '0.1.0',
    }),
    sampler: new AlwaysOnSampler(),
    spanLimits: {
      attributeCountLimit: 8,
      attributeValueLengthLimit: 64,
      eventCountLimit: 0,
      linkCountLimit: 0,
    },
    spanProcessors: [
      new SimpleSpanProcessor({ exporter }),
      ...(inspectionExporter ? [new SimpleSpanProcessor({ exporter: inspectionExporter })] : []),
    ],
  });
  const tracer = provider.getTracer('workspace.local', '1');
  return {
    begin(operation: Operation, fields: OperationFields = {}) {
      if (!names.has(operation)) throw new Error('INVALID_OPERATION');
      const start = performance.now(),
        span = tracer.startSpan(operation);
      let ended = false;
      const safeFields: Record<string, string | number> = {};
      if (fields.requestId && uuid.test(fields.requestId)) safeFields.requestId = fields.requestId;
      if (fields.method && methods.has(fields.method)) safeFields.method = fields.method;
      return (result: OperationFields = {}) => {
        if (ended) return;
        ended = true;
        const status = result.status;
        if (status !== undefined && Number.isInteger(status) && status >= 100 && status <= 599)
          safeFields.status = status;
        if (result.outcome && ['ok', 'failed', 'idle', 'claimed'].includes(result.outcome))
          safeFields.outcome = result.outcome;
        const durationMs = Math.max(0, Math.round((performance.now() - start) * 1000) / 1000);
        for (const [key, value] of Object.entries(safeFields)) span.setAttribute(key, value);
        span.setAttribute('durationMs', durationMs);
        span.setStatus({
          code:
            result.outcome === 'failed' || (status !== undefined && status >= 500)
              ? SpanStatusCode.ERROR
              : SpanStatusCode.OK,
        });
        try {
          logger.info({ event: 'operation.finished', operation, ...safeFields, durationMs });
        } catch {
          /* Logging cannot alter a business result. */
        }
        span.end();
      };
    },
    async flush() {
      await provider.forceFlush().catch(() => undefined);
    },
    async close() {
      await provider.forceFlush().catch(() => undefined);
      await provider.shutdown().catch(() => undefined);
    },
  };
}
export type Operations = ReturnType<typeof createOperations>;
