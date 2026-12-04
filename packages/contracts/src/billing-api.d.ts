export interface paths {
  '/api/v1/organizations/{org}/billing': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations['getBillingState'];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/organizations/{org}/billing/checkout-sessions': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations['createSimulatedCheckout'];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/organizations/{org}/billing/portal-sessions': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations['createSimulatedPortal'];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/organizations/{org}/billing/operations/{id}': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations['getBillingOperation'];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/organizations/{org}/billing/simulation-events': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations['simulateBillingEvent'];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/webhooks/stripe': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /** @description Offline SDK verification of synthetic signed raw bytes. No external Stripe service. */
    post: operations['receiveSyntheticStripeWebhook'];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
}
export type webhooks = Record<string, never>;
export interface components {
  schemas: {
    ProblemDetailsResponse: {
      /** @example about:blank */
      type: string;
      status: number;
      /** @description Stable machine-readable error code; no SQL or private payload. */
      code: string;
      title: string;
      /** Format: uuid */
      requestId: string;
    };
    BillingLimitsResponse: {
      members: number;
      teams: number;
      projects: number;
    };
    BillingStateResponse: {
      /** @enum {string} */
      mode: 'SIMULATION';
      /** @enum {string} */
      plan: 'FREE' | 'PRO';
      status: string;
      growthAllowed: boolean;
      /** @enum {string|null} */
      reason: 'BILLING_STALE' | null;
      limits: components['schemas']['BillingLimitsResponse'];
      /** Format: date-time */
      graceEndsAt: string | null;
      /** Format: date-time */
      staleAt: string | null;
      /** Format: date-time */
      lastSyncedAt: string | null;
      cancelAtPeriodEnd: boolean;
      /** Format: date-time */
      periodEnd: string | null;
      canManage: boolean;
      /** @description Only organization owner/admin receives usage totals. */
      usage?: components['schemas']['BillingLimitsResponse'];
      /**
       * Format: uuid
       * @description Durable checkout reservation; owner only.
       */
      operationId?: string | null;
    };
    BillingIntentResponse: {
      /** Format: uuid */
      operationId: string;
      /** @enum {string} */
      state: 'PENDING' | 'PROCESSING' | 'OPEN' | 'UNKNOWN' | 'COMPLETED' | 'EXPIRED' | 'FAILED';
    };
    BillingOperationResponse: {
      /** Format: uuid */
      operationId: string;
      /** @enum {string} */
      state: 'PENDING' | 'PROCESSING' | 'OPEN' | 'UNKNOWN' | 'COMPLETED' | 'EXPIRED' | 'FAILED';
      /** @enum {string} */
      kind: 'CHECKOUT' | 'PORTAL' | 'SIMULATION';
      /**
       * Format: uri
       * @description Fixed same-origin local simulation target only.
       */
      url?: string;
      /** Format: date-time */
      expiresAt: string | null;
    };
    SimulationInput: {
      /** Format: uuid */
      operationId: string;
      /** @enum {string} */
      scenario:
        | 'CHECKOUT_SUCCESS'
        | 'PAYMENT_FAILED'
        | 'CANCEL_AT_PERIOD_END'
        | 'CANCEL_NOW'
        | 'REACTIVATE'
        | 'INVOICE_PAID';
    };
    SimulationQueuedResponse: {
      eventId: string;
      /** @enum {string} */
      state: 'QUEUED';
    };
    WebhookAcknowledgement: {
      /** @enum {boolean} */
      received: true;
    };
  };
  responses: never;
  parameters: never;
  requestBodies: never;
  headers: never;
  pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
  getBillingState: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        org: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['BillingStateResponse'];
        };
      };
      /** @description Problem Details; authorization, validation, reservation or dependency failure. */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Problem Details; authorization, validation, reservation or dependency failure. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Problem Details; authorization, validation, reservation or dependency failure. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Problem Details; authorization, validation, reservation or dependency failure. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Problem Details; authorization, validation, reservation or dependency failure. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Problem Details; authorization, validation, reservation or dependency failure. */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Problem Details; authorization, validation, reservation or dependency failure. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Problem Details; authorization, validation, reservation or dependency failure. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
    };
  };
  createSimulatedCheckout: {
    parameters: {
      query?: never;
      header: {
        Origin: string;
        'X-CSRF-Token': string;
        'Idempotency-Key': string;
      };
      path: {
        org: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        'application/json': Record<string, never>;
      };
    };
    responses: {
      202: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['BillingIntentResponse'];
        };
      };
      /** @description Problem Details; authorization, validation, reservation or dependency failure. */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Problem Details; authorization, validation, reservation or dependency failure. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Problem Details; authorization, validation, reservation or dependency failure. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Problem Details; authorization, validation, reservation or dependency failure. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Problem Details; authorization, validation, reservation or dependency failure. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Problem Details; authorization, validation, reservation or dependency failure. */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Problem Details; authorization, validation, reservation or dependency failure. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Problem Details; authorization, validation, reservation or dependency failure. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
    };
  };
  createSimulatedPortal: {
    parameters: {
      query?: never;
      header: {
        Origin: string;
        'X-CSRF-Token': string;
        'Idempotency-Key': string;
      };
      path: {
        org: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        'application/json': Record<string, never>;
      };
    };
    responses: {
      202: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['BillingIntentResponse'];
        };
      };
      /** @description Problem Details; authorization, validation, reservation or dependency failure. */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Problem Details; authorization, validation, reservation or dependency failure. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Problem Details; authorization, validation, reservation or dependency failure. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Problem Details; authorization, validation, reservation or dependency failure. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Problem Details; authorization, validation, reservation or dependency failure. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Problem Details; authorization, validation, reservation or dependency failure. */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Problem Details; authorization, validation, reservation or dependency failure. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Problem Details; authorization, validation, reservation or dependency failure. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
    };
  };
  getBillingOperation: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
        org: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['BillingOperationResponse'];
        };
      };
      /** @description Problem Details; authorization, validation, reservation or dependency failure. */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Problem Details; authorization, validation, reservation or dependency failure. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Problem Details; authorization, validation, reservation or dependency failure. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Problem Details; authorization, validation, reservation or dependency failure. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Problem Details; authorization, validation, reservation or dependency failure. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Problem Details; authorization, validation, reservation or dependency failure. */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Problem Details; authorization, validation, reservation or dependency failure. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Problem Details; authorization, validation, reservation or dependency failure. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
    };
  };
  simulateBillingEvent: {
    parameters: {
      query?: never;
      header: {
        Origin: string;
        'X-CSRF-Token': string;
        'Idempotency-Key': string;
      };
      path: {
        org: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        'application/json': components['schemas']['SimulationInput'];
      };
    };
    responses: {
      202: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['SimulationQueuedResponse'];
        };
      };
      /** @description Problem Details; authorization, validation, reservation or dependency failure. */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Problem Details; authorization, validation, reservation or dependency failure. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Problem Details; authorization, validation, reservation or dependency failure. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Problem Details; authorization, validation, reservation or dependency failure. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Problem Details; authorization, validation, reservation or dependency failure. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Problem Details; authorization, validation, reservation or dependency failure. */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Problem Details; authorization, validation, reservation or dependency failure. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Problem Details; authorization, validation, reservation or dependency failure. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
    };
  };
  receiveSyntheticStripeWebhook: {
    parameters: {
      query?: never;
      header: {
        'Stripe-Signature': string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        'application/json': Record<string, never>;
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['WebhookAcknowledgement'];
        };
      };
      /** @description Problem Details; authorization, validation, reservation or dependency failure. */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Problem Details; authorization, validation, reservation or dependency failure. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Problem Details; authorization, validation, reservation or dependency failure. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Problem Details; authorization, validation, reservation or dependency failure. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Problem Details; authorization, validation, reservation or dependency failure. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Problem Details; authorization, validation, reservation or dependency failure. */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Problem Details; authorization, validation, reservation or dependency failure. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Problem Details; authorization, validation, reservation or dependency failure. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
    };
  };
}
