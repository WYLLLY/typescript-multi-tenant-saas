export interface paths {
  '/api/v1/organizations/{org}/dashboard': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /** Current visible active work and confirmed billing policy; no query parameters. */
    get: operations['InsightsController_dashboard'];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/organizations/{org}/admin-dashboard': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /** Organization aggregates for current OWNER or ADMIN only; no query parameters. */
    get: operations['InsightsController_admin'];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/organizations/{org}/audit-events': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /** Redacted admin audit, stable microsecond keyset, session/filter-bound signed cursor and 500000-byte response maximum. */
    get: operations['InsightsController_audit'];
    put?: never;
    post?: never;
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
    DashboardTotalsResponse: {
      projects: number;
      tasks: number;
      overdueTasks: number;
      assignedToMe: number;
    };
    TaskStatusesResponse: {
      TODO: number;
      IN_PROGRESS: number;
      DONE: number;
    };
    MyTaskResponse: {
      /** Format: uuid */
      id: string;
      /** Format: uuid */
      projectId: string;
      title: string;
      /** @enum {string} */
      status: 'TODO' | 'IN_PROGRESS' | 'DONE';
      /** @enum {string} */
      priority: 'LOW' | 'MEDIUM' | 'HIGH';
      /** Format: date */
      dueDate: string | null;
    };
    BillingLimitsResponse: {
      members: number;
      teams: number;
      projects: number;
    };
    InsightBillingResponse: {
      /** @enum {string} */
      mode: 'SIMULATION';
      /** @enum {string} */
      plan: 'FREE' | 'PRO';
      growthAllowed: boolean;
      /** @enum {string|null} */
      reason: 'BILLING_STALE' | null;
      limits: components['schemas']['BillingLimitsResponse'];
      /** Format: date-time */
      graceEndsAt: string | null;
      /** Format: date-time */
      staleAt: string | null;
    };
    DashboardResponse: {
      /** Format: date-time */
      asOf: string;
      /** @enum {string} */
      scope: 'VISIBLE_WORK';
      totals: components['schemas']['DashboardTotalsResponse'];
      taskStatuses: components['schemas']['TaskStatusesResponse'];
      myTasks: components['schemas']['MyTaskResponse'][];
      billing: components['schemas']['InsightBillingResponse'];
    };
    AdminTotalsResponse: {
      members: number;
      pendingInvitations: number;
      activeTeams: number;
      activeProjects: number;
      activeTasks: number;
      overdueTasks: number;
    };
    AdminDashboardResponse: {
      /** Format: date-time */
      asOf: string;
      /** @enum {string} */
      scope: 'ORGANIZATION';
      totals: components['schemas']['AdminTotalsResponse'];
      taskStatuses: components['schemas']['TaskStatusesResponse'];
      billing: components['schemas']['InsightBillingResponse'];
    };
    AuditEventResponse: {
      /** Format: uuid */
      id: string;
      /**
       * Format: date-time
       * @description UTC timestamp with PostgreSQL microsecond precision.
       */
      createdAt: string;
      /** @enum {string} */
      actorType: 'USER' | 'SYSTEM';
      /** Format: uuid */
      actorId: string | null;
      action: string;
      resourceType: string;
      /** Format: uuid */
      resourceId: string | null;
    };
    AuditPageResponse: {
      items: components['schemas']['AuditEventResponse'][];
      nextCursor: string | null;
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
  InsightsController_dashboard: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        org: unknown;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          'Cache-Control'?: 'private, no-store';
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['DashboardResponse'];
        };
      };
      /** @description Bounded Problem Details; no private data or database errors. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Bounded Problem Details; no private data or database errors. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Bounded Problem Details; no private data or database errors. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Bounded Problem Details; no private data or database errors. */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Bounded Problem Details; no private data or database errors. */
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
  InsightsController_admin: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        org: unknown;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          'Cache-Control'?: 'private, no-store';
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['AdminDashboardResponse'];
        };
      };
      /** @description Bounded Problem Details; no private data or database errors. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Bounded Problem Details; no private data or database errors. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Bounded Problem Details; no private data or database errors. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Bounded Problem Details; no private data or database errors. */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Bounded Problem Details; no private data or database errors. */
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
  InsightsController_audit: {
    parameters: {
      query?: {
        toDate?: string;
        fromDate?: string;
        actorType?: 'USER' | 'SYSTEM';
        resourceType?: string;
        action?: string;
        cursor?: string;
        limit?: number;
      };
      header?: never;
      path: {
        org: unknown;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          'Cache-Control'?: 'private, no-store';
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['AuditPageResponse'];
        };
      };
      /** @description Bounded Problem Details; no private data or database errors. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Bounded Problem Details; no private data or database errors. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Bounded Problem Details; no private data or database errors. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Bounded Problem Details; no private data or database errors. */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Bounded Problem Details; no private data or database errors. */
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
