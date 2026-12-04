export const SIMULATION_ACCOUNT = 'acct_sim_workspace';
export const SCENARIOS = [
  'CHECKOUT_SUCCESS',
  'PAYMENT_FAILED',
  'CANCEL_AT_PERIOD_END',
  'CANCEL_NOW',
  'REACTIVATE',
  'INVOICE_PAID',
] as const;
export type Scenario = (typeof SCENARIOS)[number];
export type OperationKind = 'CHECKOUT' | 'PORTAL' | 'SIMULATION';
export type OperationState =
  'PENDING' | 'PROCESSING' | 'OPEN' | 'UNKNOWN' | 'COMPLETED' | 'EXPIRED' | 'FAILED';
export interface ProviderSubscription {
  id: string;
  customerId: string;
  priceId: string;
  status: 'active' | 'past_due' | 'canceled';
  cancelAtPeriodEnd: boolean;
  periodEnd: Date;
  delinquencySince: Date | null;
}
export interface ProviderSession {
  id: string;
  customerId: string;
  operationId: string;
  kind: 'CHECKOUT' | 'PORTAL';
  state: 'OPEN' | 'COMPLETE' | 'EXPIRED';
  subscriptionId: string | null;
  expiresAt: Date;
}
export interface ProviderSnapshot {
  customerId: string;
  sessions: ProviderSession[];
  subscriptions: ProviderSubscription[];
}
export interface SyntheticEvent {
  id: string;
  object: 'event';
  account: typeof SIMULATION_ACCOUNT;
  livemode: false;
  created: number;
  type: string;
  data: { object: { customer: string; id: string; object: 'subscription' } };
}
export interface BillingProvider {
  customer(key: string): Promise<string>;
  session(
    customerId: string,
    operationId: string,
    kind: 'CHECKOUT' | 'PORTAL',
  ): Promise<ProviderSession>;
  findSession(operationId: string): Promise<ProviderSession | null>;
  snapshot(customerId: string): Promise<ProviderSnapshot>;
  action(operationId: string, scenario: Scenario, key: string): Promise<SyntheticEvent>;
}
export function simulationMode() {
  if (
    process.env.BILLING_MODE !== 'simulation' ||
    !['local', 'ci', 'test'].includes(process.env.APP_MODE ?? '') ||
    process.env.STRIPE_SECRET_KEY ||
    process.env.STRIPE_WEBHOOK_SECRET
  )
    throw new Error('Only local synthetic billing simulation is configured');
}
