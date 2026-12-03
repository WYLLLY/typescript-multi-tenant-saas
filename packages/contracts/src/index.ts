export interface ProblemDetails {
  type: string;
  title: string;
  status: number;
  code: string;
  requestId: string;
  errors?: Record<string, string[]>;
}

export interface HealthStatus {
  status: 'ok' | 'ready';
}
