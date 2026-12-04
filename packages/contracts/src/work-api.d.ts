export interface paths {
  '/api/v1/organizations/{org}/projects': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations['listProjects'];
    put?: never;
    post: operations['createProject'];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/organizations/{org}/projects/{project}': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations['getProject'];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch: operations['updateProject'];
    trace?: never;
  };
  '/api/v1/organizations/{org}/projects/{project}/archive': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations['archiveProject'];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/organizations/{org}/projects/{project}/restore': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations['restoreProject'];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/organizations/{org}/projects/{project}/assignees': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations['listAssignees'];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/organizations/{org}/projects/{project}/tasks': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations['listProjectTasks'];
    put?: never;
    post: operations['createTask'];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/organizations/{org}/tasks': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations['listTasks'];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/organizations/{org}/tasks/{task}': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations['getTask'];
    put?: never;
    post?: never;
    delete: operations['deleteTask'];
    options?: never;
    head?: never;
    patch: operations['updateTask'];
    trace?: never;
  };
  '/api/v1/organizations/{org}/tasks/{task}/comments': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations['listComments'];
    put?: never;
    post: operations['createComment'];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/organizations/{org}/comments/{comment}': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post?: never;
    delete: operations['deleteComment'];
    options?: never;
    head?: never;
    patch: operations['updateComment'];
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
    ProjectResponse: {
      /** Format: uuid */
      id: string;
      /** Format: uuid */
      organizationId: string;
      /** Format: uuid */
      teamId: string;
      title: string;
      description: string;
      /** Format: date-time */
      archivedAt: string | null;
      version: number;
      /** Format: date-time */
      createdAt: string;
      /** Format: date-time */
      updatedAt: string;
    };
    ProjectPageResponse: {
      items: components['schemas']['ProjectResponse'][];
      nextCursor: string | null;
    };
    ProjectCreate: {
      /** Format: uuid */
      teamId: string;
      title: string;
      /** @default  */
      description: string;
    };
    ProjectPatch: {
      title?: string;
      description?: string;
    };
    AssigneeResponse: {
      /** Format: uuid */
      userId: string;
      displayName: string;
    };
    AssigneePageResponse: {
      items: components['schemas']['AssigneeResponse'][];
    };
    TaskResponse: {
      /** Format: uuid */
      id: string;
      /** Format: uuid */
      organizationId: string;
      /** Format: uuid */
      teamId: string;
      /** Format: uuid */
      projectId: string;
      number: number;
      title: string;
      description: string;
      /** @enum {string} */
      status: 'TODO' | 'IN_PROGRESS' | 'DONE';
      /** @enum {string} */
      priority: 'LOW' | 'MEDIUM' | 'HIGH';
      /** Format: date */
      dueDate: string | null;
      /** Format: uuid */
      assigneeUserId: string | null;
      /** Format: uuid */
      createdByUserId: string;
      version: number;
      /** Format: date-time */
      createdAt: string;
      /** Format: date-time */
      updatedAt: string;
    };
    TaskPageResponse: {
      items: components['schemas']['TaskResponse'][];
      nextCursor: string | null;
    };
    TaskCreate: {
      title: string;
      /** @default  */
      description: string;
      /**
       * @default TODO
       * @enum {string}
       */
      status: 'TODO' | 'IN_PROGRESS' | 'DONE';
      /**
       * @default MEDIUM
       * @enum {string}
       */
      priority: 'LOW' | 'MEDIUM' | 'HIGH';
      /** Format: date */
      dueDate?: string | null;
      /** Format: uuid */
      assigneeUserId?: string | null;
    };
    TaskPatch: {
      title?: string;
      description?: string;
      /** @enum {string} */
      status?: 'TODO' | 'IN_PROGRESS' | 'DONE';
      /** @enum {string} */
      priority?: 'LOW' | 'MEDIUM' | 'HIGH';
      /** Format: date */
      dueDate?: string | null;
      /** Format: uuid */
      assigneeUserId?: string | null;
    };
    TaskDeletionResponse: {
      /** Format: uuid */
      id: string;
      /** @enum {boolean} */
      deleted: true;
      version: number;
    };
    CommentResponse: {
      /** Format: uuid */
      id: string;
      /** Format: uuid */
      taskId: string;
      /** Format: uuid */
      authorUserId: string;
      authorName: string;
      body: string | null;
      /** Format: date-time */
      deletedAt: string | null;
      /** Format: date-time */
      editedAt: string | null;
      version: number;
      /** Format: date-time */
      createdAt: string;
      /** Format: date-time */
      updatedAt: string;
    };
    CommentPageResponse: {
      items: components['schemas']['CommentResponse'][];
      nextCursor: string | null;
    };
    CommentInput: {
      body: string;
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
  listProjects: {
    parameters: {
      query?: {
        limit?: number;
        cursor?: string;
        q?: string;
        teamId?: string;
        archived?: 'active' | 'archived' | 'all';
      };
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
          'application/json': components['schemas']['ProjectPageResponse'];
        };
      };
      /** @description SESSION_INVALID: absent, expired or revoked current session. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description FORBIDDEN, CSRF_INVALID or ORIGIN_INVALID: authenticated action rejected. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description NOT_FOUND or ASSIGNEE_NOT_FOUND: unknown, deleted or out-of-scope resource. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description PROJECT_QUOTA, PROJECT_ARCHIVED, TEAM_ARCHIVED, IDEMPOTENCY_MISMATCH or CONCURRENT_CHANGE. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description VERSION_STALE: stale or malformed resource version. */
      412: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description INPUT_INVALID, QUERY_INVALID, CURSOR_INVALID or IDEMPOTENCY_KEY_INVALID. */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description IF_MATCH_REQUIRED: missing resource version. */
      428: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description INTERNAL_ERROR: atomic write rolled back; details redacted. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Dependency unavailable; no successful mutation implied. */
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
  createProject: {
    parameters: {
      query?: never;
      header: {
        'X-CSRF-Token': string;
        /** @description Exact configured public application origin. */
        Origin: string;
        'Idempotency-Key': string;
      };
      path: {
        org: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        'application/json': components['schemas']['ProjectCreate'];
      };
    };
    responses: {
      201: {
        headers: {
          /** @description Current optimistic resource version. */
          ETag?: string;
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['ProjectResponse'];
        };
      };
      /** @description SESSION_INVALID: absent, expired or revoked current session. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description FORBIDDEN, CSRF_INVALID or ORIGIN_INVALID: authenticated action rejected. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description NOT_FOUND or ASSIGNEE_NOT_FOUND: unknown, deleted or out-of-scope resource. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description PROJECT_QUOTA, PROJECT_ARCHIVED, TEAM_ARCHIVED, IDEMPOTENCY_MISMATCH or CONCURRENT_CHANGE. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description VERSION_STALE: stale or malformed resource version. */
      412: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description INPUT_INVALID, QUERY_INVALID, CURSOR_INVALID or IDEMPOTENCY_KEY_INVALID. */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description IF_MATCH_REQUIRED: missing resource version. */
      428: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description INTERNAL_ERROR: atomic write rolled back; details redacted. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Dependency unavailable; no successful mutation implied. */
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
  getProject: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        project: string;
        org: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          /** @description Current optimistic resource version. */
          ETag?: string;
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['ProjectResponse'];
        };
      };
      /** @description SESSION_INVALID: absent, expired or revoked current session. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description FORBIDDEN, CSRF_INVALID or ORIGIN_INVALID: authenticated action rejected. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description NOT_FOUND or ASSIGNEE_NOT_FOUND: unknown, deleted or out-of-scope resource. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description PROJECT_QUOTA, PROJECT_ARCHIVED, TEAM_ARCHIVED, IDEMPOTENCY_MISMATCH or CONCURRENT_CHANGE. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description VERSION_STALE: stale or malformed resource version. */
      412: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description INPUT_INVALID, QUERY_INVALID, CURSOR_INVALID or IDEMPOTENCY_KEY_INVALID. */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description IF_MATCH_REQUIRED: missing resource version. */
      428: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description INTERNAL_ERROR: atomic write rolled back; details redacted. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Dependency unavailable; no successful mutation implied. */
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
  updateProject: {
    parameters: {
      query?: never;
      header: {
        'X-CSRF-Token': string;
        /** @description Exact configured public application origin. */
        Origin: string;
        'If-Match': string;
      };
      path: {
        project: string;
        org: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        'application/json': components['schemas']['ProjectPatch'];
      };
    };
    responses: {
      200: {
        headers: {
          /** @description Current optimistic resource version. */
          ETag?: string;
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['ProjectResponse'];
        };
      };
      /** @description SESSION_INVALID: absent, expired or revoked current session. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description FORBIDDEN, CSRF_INVALID or ORIGIN_INVALID: authenticated action rejected. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description NOT_FOUND or ASSIGNEE_NOT_FOUND: unknown, deleted or out-of-scope resource. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description PROJECT_QUOTA, PROJECT_ARCHIVED, TEAM_ARCHIVED, IDEMPOTENCY_MISMATCH or CONCURRENT_CHANGE. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description VERSION_STALE: stale or malformed resource version. */
      412: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description INPUT_INVALID, QUERY_INVALID, CURSOR_INVALID or IDEMPOTENCY_KEY_INVALID. */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description IF_MATCH_REQUIRED: missing resource version. */
      428: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description INTERNAL_ERROR: atomic write rolled back; details redacted. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Dependency unavailable; no successful mutation implied. */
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
  archiveProject: {
    parameters: {
      query?: never;
      header: {
        'X-CSRF-Token': string;
        /** @description Exact configured public application origin. */
        Origin: string;
        'If-Match': string;
      };
      path: {
        project: string;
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
      200: {
        headers: {
          /** @description Current optimistic resource version. */
          ETag?: string;
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['ProjectResponse'];
        };
      };
      /** @description SESSION_INVALID: absent, expired or revoked current session. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description FORBIDDEN, CSRF_INVALID or ORIGIN_INVALID: authenticated action rejected. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description NOT_FOUND or ASSIGNEE_NOT_FOUND: unknown, deleted or out-of-scope resource. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description PROJECT_QUOTA, PROJECT_ARCHIVED, TEAM_ARCHIVED, IDEMPOTENCY_MISMATCH or CONCURRENT_CHANGE. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description VERSION_STALE: stale or malformed resource version. */
      412: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description INPUT_INVALID, QUERY_INVALID, CURSOR_INVALID or IDEMPOTENCY_KEY_INVALID. */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description IF_MATCH_REQUIRED: missing resource version. */
      428: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description INTERNAL_ERROR: atomic write rolled back; details redacted. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Dependency unavailable; no successful mutation implied. */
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
  restoreProject: {
    parameters: {
      query?: never;
      header: {
        'X-CSRF-Token': string;
        /** @description Exact configured public application origin. */
        Origin: string;
        'If-Match': string;
      };
      path: {
        project: string;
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
      200: {
        headers: {
          /** @description Current optimistic resource version. */
          ETag?: string;
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['ProjectResponse'];
        };
      };
      /** @description SESSION_INVALID: absent, expired or revoked current session. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description FORBIDDEN, CSRF_INVALID or ORIGIN_INVALID: authenticated action rejected. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description NOT_FOUND or ASSIGNEE_NOT_FOUND: unknown, deleted or out-of-scope resource. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description PROJECT_QUOTA, PROJECT_ARCHIVED, TEAM_ARCHIVED, IDEMPOTENCY_MISMATCH or CONCURRENT_CHANGE. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description VERSION_STALE: stale or malformed resource version. */
      412: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description INPUT_INVALID, QUERY_INVALID, CURSOR_INVALID or IDEMPOTENCY_KEY_INVALID. */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description IF_MATCH_REQUIRED: missing resource version. */
      428: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description INTERNAL_ERROR: atomic write rolled back; details redacted. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Dependency unavailable; no successful mutation implied. */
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
  listAssignees: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        project: string;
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
          'application/json': components['schemas']['AssigneePageResponse'];
        };
      };
      /** @description SESSION_INVALID: absent, expired or revoked current session. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description FORBIDDEN, CSRF_INVALID or ORIGIN_INVALID: authenticated action rejected. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description NOT_FOUND or ASSIGNEE_NOT_FOUND: unknown, deleted or out-of-scope resource. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description PROJECT_QUOTA, PROJECT_ARCHIVED, TEAM_ARCHIVED, IDEMPOTENCY_MISMATCH or CONCURRENT_CHANGE. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description VERSION_STALE: stale or malformed resource version. */
      412: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description INPUT_INVALID, QUERY_INVALID, CURSOR_INVALID or IDEMPOTENCY_KEY_INVALID. */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description IF_MATCH_REQUIRED: missing resource version. */
      428: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description INTERNAL_ERROR: atomic write rolled back; details redacted. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Dependency unavailable; no successful mutation implied. */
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
  listProjectTasks: {
    parameters: {
      query?: {
        limit?: number;
        cursor?: string;
        q?: string;
        status?: 'TODO' | 'IN_PROGRESS' | 'DONE';
        priority?: 'LOW' | 'MEDIUM' | 'HIGH';
        assigneeUserId?: string;
        dueFrom?: string;
        dueTo?: string;
      };
      header?: never;
      path: {
        project: string;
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
          'application/json': components['schemas']['TaskPageResponse'];
        };
      };
      /** @description SESSION_INVALID: absent, expired or revoked current session. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description FORBIDDEN, CSRF_INVALID or ORIGIN_INVALID: authenticated action rejected. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description NOT_FOUND or ASSIGNEE_NOT_FOUND: unknown, deleted or out-of-scope resource. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description PROJECT_QUOTA, PROJECT_ARCHIVED, TEAM_ARCHIVED, IDEMPOTENCY_MISMATCH or CONCURRENT_CHANGE. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description VERSION_STALE: stale or malformed resource version. */
      412: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description INPUT_INVALID, QUERY_INVALID, CURSOR_INVALID or IDEMPOTENCY_KEY_INVALID. */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description IF_MATCH_REQUIRED: missing resource version. */
      428: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description INTERNAL_ERROR: atomic write rolled back; details redacted. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Dependency unavailable; no successful mutation implied. */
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
  createTask: {
    parameters: {
      query?: never;
      header: {
        'X-CSRF-Token': string;
        /** @description Exact configured public application origin. */
        Origin: string;
        'Idempotency-Key': string;
      };
      path: {
        project: string;
        org: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        'application/json': components['schemas']['TaskCreate'];
      };
    };
    responses: {
      201: {
        headers: {
          /** @description Current optimistic resource version. */
          ETag?: string;
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['TaskResponse'];
        };
      };
      /** @description SESSION_INVALID: absent, expired or revoked current session. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description FORBIDDEN, CSRF_INVALID or ORIGIN_INVALID: authenticated action rejected. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description NOT_FOUND or ASSIGNEE_NOT_FOUND: unknown, deleted or out-of-scope resource. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description PROJECT_QUOTA, PROJECT_ARCHIVED, TEAM_ARCHIVED, IDEMPOTENCY_MISMATCH or CONCURRENT_CHANGE. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description VERSION_STALE: stale or malformed resource version. */
      412: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description INPUT_INVALID, QUERY_INVALID, CURSOR_INVALID or IDEMPOTENCY_KEY_INVALID. */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description IF_MATCH_REQUIRED: missing resource version. */
      428: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description INTERNAL_ERROR: atomic write rolled back; details redacted. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Dependency unavailable; no successful mutation implied. */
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
  listTasks: {
    parameters: {
      query?: {
        limit?: number;
        cursor?: string;
        q?: string;
        teamId?: string;
        projectId?: string;
        status?: 'TODO' | 'IN_PROGRESS' | 'DONE';
        priority?: 'LOW' | 'MEDIUM' | 'HIGH';
        assigneeUserId?: string;
        dueFrom?: string;
        dueTo?: string;
      };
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
          'application/json': components['schemas']['TaskPageResponse'];
        };
      };
      /** @description SESSION_INVALID: absent, expired or revoked current session. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description FORBIDDEN, CSRF_INVALID or ORIGIN_INVALID: authenticated action rejected. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description NOT_FOUND or ASSIGNEE_NOT_FOUND: unknown, deleted or out-of-scope resource. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description PROJECT_QUOTA, PROJECT_ARCHIVED, TEAM_ARCHIVED, IDEMPOTENCY_MISMATCH or CONCURRENT_CHANGE. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description VERSION_STALE: stale or malformed resource version. */
      412: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description INPUT_INVALID, QUERY_INVALID, CURSOR_INVALID or IDEMPOTENCY_KEY_INVALID. */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description IF_MATCH_REQUIRED: missing resource version. */
      428: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description INTERNAL_ERROR: atomic write rolled back; details redacted. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Dependency unavailable; no successful mutation implied. */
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
  getTask: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        task: string;
        org: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          /** @description Current optimistic resource version. */
          ETag?: string;
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['TaskResponse'];
        };
      };
      /** @description SESSION_INVALID: absent, expired or revoked current session. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description FORBIDDEN, CSRF_INVALID or ORIGIN_INVALID: authenticated action rejected. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description NOT_FOUND or ASSIGNEE_NOT_FOUND: unknown, deleted or out-of-scope resource. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description PROJECT_QUOTA, PROJECT_ARCHIVED, TEAM_ARCHIVED, IDEMPOTENCY_MISMATCH or CONCURRENT_CHANGE. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description VERSION_STALE: stale or malformed resource version. */
      412: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description INPUT_INVALID, QUERY_INVALID, CURSOR_INVALID or IDEMPOTENCY_KEY_INVALID. */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description IF_MATCH_REQUIRED: missing resource version. */
      428: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description INTERNAL_ERROR: atomic write rolled back; details redacted. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Dependency unavailable; no successful mutation implied. */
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
  deleteTask: {
    parameters: {
      query?: never;
      header: {
        'X-CSRF-Token': string;
        /** @description Exact configured public application origin. */
        Origin: string;
        'If-Match': string;
      };
      path: {
        task: string;
        org: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          /** @description Current optimistic resource version. */
          ETag?: string;
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['TaskDeletionResponse'];
        };
      };
      /** @description SESSION_INVALID: absent, expired or revoked current session. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description FORBIDDEN, CSRF_INVALID or ORIGIN_INVALID: authenticated action rejected. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description NOT_FOUND or ASSIGNEE_NOT_FOUND: unknown, deleted or out-of-scope resource. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description PROJECT_QUOTA, PROJECT_ARCHIVED, TEAM_ARCHIVED, IDEMPOTENCY_MISMATCH or CONCURRENT_CHANGE. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description VERSION_STALE: stale or malformed resource version. */
      412: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description INPUT_INVALID, QUERY_INVALID, CURSOR_INVALID or IDEMPOTENCY_KEY_INVALID. */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description IF_MATCH_REQUIRED: missing resource version. */
      428: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description INTERNAL_ERROR: atomic write rolled back; details redacted. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Dependency unavailable; no successful mutation implied. */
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
  updateTask: {
    parameters: {
      query?: never;
      header: {
        'X-CSRF-Token': string;
        /** @description Exact configured public application origin. */
        Origin: string;
        'If-Match': string;
      };
      path: {
        task: string;
        org: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        'application/json': components['schemas']['TaskPatch'];
      };
    };
    responses: {
      200: {
        headers: {
          /** @description Current optimistic resource version. */
          ETag?: string;
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['TaskResponse'];
        };
      };
      /** @description SESSION_INVALID: absent, expired or revoked current session. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description FORBIDDEN, CSRF_INVALID or ORIGIN_INVALID: authenticated action rejected. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description NOT_FOUND or ASSIGNEE_NOT_FOUND: unknown, deleted or out-of-scope resource. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description PROJECT_QUOTA, PROJECT_ARCHIVED, TEAM_ARCHIVED, IDEMPOTENCY_MISMATCH or CONCURRENT_CHANGE. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description VERSION_STALE: stale or malformed resource version. */
      412: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description INPUT_INVALID, QUERY_INVALID, CURSOR_INVALID or IDEMPOTENCY_KEY_INVALID. */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description IF_MATCH_REQUIRED: missing resource version. */
      428: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description INTERNAL_ERROR: atomic write rolled back; details redacted. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Dependency unavailable; no successful mutation implied. */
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
  listComments: {
    parameters: {
      query?: {
        limit?: number;
        cursor?: string;
      };
      header?: never;
      path: {
        task: string;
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
          'application/json': components['schemas']['CommentPageResponse'];
        };
      };
      /** @description SESSION_INVALID: absent, expired or revoked current session. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description FORBIDDEN, CSRF_INVALID or ORIGIN_INVALID: authenticated action rejected. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description NOT_FOUND or ASSIGNEE_NOT_FOUND: unknown, deleted or out-of-scope resource. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description PROJECT_QUOTA, PROJECT_ARCHIVED, TEAM_ARCHIVED, IDEMPOTENCY_MISMATCH or CONCURRENT_CHANGE. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description VERSION_STALE: stale or malformed resource version. */
      412: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description INPUT_INVALID, QUERY_INVALID, CURSOR_INVALID or IDEMPOTENCY_KEY_INVALID. */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description IF_MATCH_REQUIRED: missing resource version. */
      428: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description INTERNAL_ERROR: atomic write rolled back; details redacted. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Dependency unavailable; no successful mutation implied. */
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
  createComment: {
    parameters: {
      query?: never;
      header: {
        'X-CSRF-Token': string;
        /** @description Exact configured public application origin. */
        Origin: string;
        'Idempotency-Key': string;
      };
      path: {
        task: string;
        org: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        'application/json': components['schemas']['CommentInput'];
      };
    };
    responses: {
      201: {
        headers: {
          /** @description Current optimistic resource version. */
          ETag?: string;
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['CommentResponse'];
        };
      };
      /** @description SESSION_INVALID: absent, expired or revoked current session. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description FORBIDDEN, CSRF_INVALID or ORIGIN_INVALID: authenticated action rejected. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description NOT_FOUND or ASSIGNEE_NOT_FOUND: unknown, deleted or out-of-scope resource. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description PROJECT_QUOTA, PROJECT_ARCHIVED, TEAM_ARCHIVED, IDEMPOTENCY_MISMATCH or CONCURRENT_CHANGE. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description VERSION_STALE: stale or malformed resource version. */
      412: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description INPUT_INVALID, QUERY_INVALID, CURSOR_INVALID or IDEMPOTENCY_KEY_INVALID. */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description IF_MATCH_REQUIRED: missing resource version. */
      428: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description INTERNAL_ERROR: atomic write rolled back; details redacted. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Dependency unavailable; no successful mutation implied. */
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
  deleteComment: {
    parameters: {
      query?: never;
      header: {
        'X-CSRF-Token': string;
        /** @description Exact configured public application origin. */
        Origin: string;
        'If-Match': string;
      };
      path: {
        comment: string;
        org: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          /** @description Current optimistic resource version. */
          ETag?: string;
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['CommentResponse'];
        };
      };
      /** @description SESSION_INVALID: absent, expired or revoked current session. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description FORBIDDEN, CSRF_INVALID or ORIGIN_INVALID: authenticated action rejected. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description NOT_FOUND or ASSIGNEE_NOT_FOUND: unknown, deleted or out-of-scope resource. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description PROJECT_QUOTA, PROJECT_ARCHIVED, TEAM_ARCHIVED, IDEMPOTENCY_MISMATCH or CONCURRENT_CHANGE. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description VERSION_STALE: stale or malformed resource version. */
      412: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description INPUT_INVALID, QUERY_INVALID, CURSOR_INVALID or IDEMPOTENCY_KEY_INVALID. */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description IF_MATCH_REQUIRED: missing resource version. */
      428: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description INTERNAL_ERROR: atomic write rolled back; details redacted. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Dependency unavailable; no successful mutation implied. */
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
  updateComment: {
    parameters: {
      query?: never;
      header: {
        'X-CSRF-Token': string;
        /** @description Exact configured public application origin. */
        Origin: string;
        'If-Match': string;
      };
      path: {
        comment: string;
        org: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        'application/json': components['schemas']['CommentInput'];
      };
    };
    responses: {
      200: {
        headers: {
          /** @description Current optimistic resource version. */
          ETag?: string;
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['CommentResponse'];
        };
      };
      /** @description SESSION_INVALID: absent, expired or revoked current session. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description FORBIDDEN, CSRF_INVALID or ORIGIN_INVALID: authenticated action rejected. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description NOT_FOUND or ASSIGNEE_NOT_FOUND: unknown, deleted or out-of-scope resource. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description PROJECT_QUOTA, PROJECT_ARCHIVED, TEAM_ARCHIVED, IDEMPOTENCY_MISMATCH or CONCURRENT_CHANGE. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description VERSION_STALE: stale or malformed resource version. */
      412: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description INPUT_INVALID, QUERY_INVALID, CURSOR_INVALID or IDEMPOTENCY_KEY_INVALID. */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description IF_MATCH_REQUIRED: missing resource version. */
      428: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description INTERNAL_ERROR: atomic write rolled back; details redacted. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/problem+json': components['schemas']['ProblemDetailsResponse'];
        };
      };
      /** @description Dependency unavailable; no successful mutation implied. */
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
