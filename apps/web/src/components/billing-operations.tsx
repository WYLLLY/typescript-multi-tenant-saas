'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ApiError, isCancelled } from '../client/api';
import type {
  BillingIntent,
  BillingOperation,
  BillingScenario,
  BillingState,
  SimulationQueued,
} from '../client/billing-types';
import { useApplication } from './application-provider';
import { FormMessage } from './auth-page';
import {
  LoadingResource,
  ResourceError,
  useIdempotentCreate,
  useScopeKey,
} from './organization-common';

const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const terminal = new Set(['COMPLETED', 'EXPIRED', 'FAILED']);
const operationLabels = { CHECKOUT: 'Checkout', PORTAL: 'Portal', SIMULATION: 'Simulation event' };
function initialOperation() {
  if (typeof window === 'undefined') return null;
  const value = new URLSearchParams(window.location.search).get('operation');
  return value && UUID.test(value) ? value : null;
}
export function billingFailure(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 403 && error.code.includes('REAUTH'))
      return 'Confirm your password in Account, then retry this simulated billing action.';
    if (error.status === 403)
      return 'Only the current organization owner can manage simulated billing.';
    if (error.status === 409)
      return 'A billing operation or subscription already reserves this organization. Refresh its state before trying again.';
    if (error.status === 404) return 'This billing operation is not available to your account.';
    if (error.status === 401) return 'Your session is no longer available. Sign in again.';
    if (error.status === 422)
      return 'The simulated billing request was not accepted. Refresh before trying again.';
  }
  return 'The local billing simulator is unavailable. Refresh or retry the same action; no payment was made.';
}
const scenarios: Record<BillingScenario, string> = {
  CHECKOUT_SUCCESS: 'Simulate successful checkout',
  PAYMENT_FAILED: 'Simulate payment failure',
  CANCEL_AT_PERIOD_END: 'Simulate cancellation at period end',
  CANCEL_NOW: 'Simulate cancellation now',
  REACTIVATE: 'Simulate reactivation',
  INVOICE_PAID: 'Simulate invoice paid',
};

export function BillingManagement({
  organizationId,
  billing,
  refresh,
}: {
  organizationId: string;
  billing: BillingState;
  refresh: () => Promise<unknown>;
}) {
  const { api } = useApplication();
  const create = useIdempotentCreate();
  const simulate = useIdempotentCreate();
  const [selected, setSelected] = useState<string | null>(initialOperation);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const [queuedAt, setQueuedAt] = useState<string | null | undefined>(undefined);
  const operationId = selected ?? billing.operationId ?? null;
  const operation = useQuery({
    queryKey: useScopeKey(organizationId, 'billing-operation', operationId ?? 'none'),
    queryFn: async ({ signal }) => {
      if (!operationId || !UUID.test(operationId))
        throw new ApiError(502, 'INVALID_BILLING_OPERATION');
      const current = await api.get<BillingOperation>(
        `/organizations/${organizationId}/billing/operations/${operationId}`,
        signal,
      );
      if (
        current.operationId !== operationId ||
        !['CHECKOUT', 'PORTAL', 'SIMULATION'].includes(current.kind) ||
        !['PENDING', 'PROCESSING', 'OPEN', 'UNKNOWN', 'COMPLETED', 'EXPIRED', 'FAILED'].includes(
          current.state,
        )
      )
        throw new ApiError(502, 'INVALID_BILLING_OPERATION');
      return current;
    },
    enabled: Boolean(operationId),
    refetchInterval: (query) =>
      query.state.status === 'error' || (query.state.data && terminal.has(query.state.data.state))
        ? false
        : query.state.data?.state === 'UNKNOWN'
          ? 5000
          : 1000,
  });
  const selectOperation = (id: string) => {
    if (!UUID.test(id)) throw new ApiError(502, 'INVALID_BILLING_OPERATION');
    setSelected(id);
    // A public operation ID is URL scoped, never an authorization token. Nest
    // rechecks owner/org access when a page resumes after reload or reauth.
    const url = new URL(window.location.href);
    url.searchParams.set('operation', id);
    window.history.replaceState(null, '', url.pathname + url.search);
  };
  const intent = async (kind: 'checkout-sessions' | 'portal-sessions') => {
    if (busy) return;
    setBusy(true);
    setFailure(null);
    setQueuedAt(undefined);
    try {
      const result = await create<BillingIntent>(
        `/organizations/${organizationId}/billing/${kind}`,
        {},
      );
      selectOperation(result.operationId);
      await refresh();
    } catch (error) {
      if (!isCancelled(error)) setFailure(error);
    } finally {
      setBusy(false);
    }
  };
  const action = async (scenario: BillingScenario) => {
    if (busy || !operationId) return;
    setBusy(true);
    setFailure(null);
    try {
      await simulate<SimulationQueued>(
        `/organizations/${organizationId}/billing/simulation-events`,
        { operationId, scenario },
      );
      setQueuedAt(billing.lastSyncedAt);
      await Promise.all([operation.refetch(), refresh()]);
    } catch (error) {
      if (!isCancelled(error)) setFailure(error);
    } finally {
      setBusy(false);
    }
  };
  const reserved = Boolean(
    billing.operationId ||
    (operationId &&
      (!operation.data ||
        (operation.data.kind === 'CHECKOUT' && !terminal.has(operation.data.state)))),
  );
  const portalPending = operation.data?.kind === 'PORTAL' && !terminal.has(operation.data.state);
  const awaiting = queuedAt !== undefined && billing.lastSyncedAt === queuedAt;
  return (
    <section
      className="settings-card billing-management"
      aria-labelledby="billing-management-title"
    >
      <h2 id="billing-management-title">Manage simulated billing</h2>
      <p className="field-help">
        Only the current owner can use these controls.{' '}
        <a href="/account" target="_blank" rel="noopener noreferrer">
          Confirm your password in Account
        </a>{' '}
        before continuing.
      </p>
      <div className="billing-actions">
        <button
          type="button"
          className="primary-button"
          disabled={busy || reserved || billing.plan === 'PRO'}
          onClick={() => void intent('checkout-sessions')}
        >
          Simulate Pro checkout
        </button>
        <button
          type="button"
          className="secondary-button"
          disabled={busy || billing.status === 'free' || portalPending}
          onClick={() => void intent('portal-sessions')}
        >
          Open simulated portal
        </button>
      </div>
      {failure ? <FormMessage error>{billingFailure(failure)}</FormMessage> : null}
      {awaiting ? (
        <FormMessage>
          Simulation event queued. Waiting for the plan update to be confirmed.
        </FormMessage>
      ) : null}
      {operationId ? (
        <div className="billing-operation" aria-labelledby="billing-operation-title">
          <h3 id="billing-operation-title">Current simulated operation</h3>
          {operation.isPending ? (
            <LoadingResource label="billing operation" />
          ) : operation.isError ? (
            <ResourceError error={operation.error} retry={operation.refetch} />
          ) : (
            <>
              <p className="billing-operation-state" role="status">
                {operationLabels[operation.data.kind]} · {operation.data.state.toLowerCase()}
              </p>
              {['PENDING', 'PROCESSING'].includes(operation.data.state) ? (
                <p>Your simulated operation is being prepared. Your plan has not changed.</p>
              ) : null}
              {operation.data.state === 'UNKNOWN' ? (
                <p className="readonly-notice">
                  {operation.data.kind === 'CHECKOUT'
                    ? 'The outcome is not yet known. This checkout remains reserved. Refresh its state; do not start another checkout.'
                    : 'The outcome is not yet known. Refresh this operation before retrying its action.'}
                </p>
              ) : null}
              {operation.data.state === 'COMPLETED' ? (
                <p>
                  The operation is complete. The plan above reflects the confirmed simulation state.
                </p>
              ) : null}
              {operation.data.state === 'EXPIRED' ? (
                <p>
                  This simulated operation has expired. Refresh billing before creating another one.
                </p>
              ) : null}
              {operation.data.state === 'FAILED' ? (
                <p role="alert">
                  The simulated operation failed. Existing work is preserved. Refresh billing before
                  trying again.
                </p>
              ) : null}
              {operation.data.state === 'OPEN' && operation.data.kind !== 'SIMULATION' ? (
                <section className="billing-simulator" aria-labelledby="billing-simulator-title">
                  <div className="section-heading">
                    <h3 id="billing-simulator-title">
                      Local {operation.data.kind === 'CHECKOUT' ? 'checkout' : 'portal'} simulator
                    </h3>
                    <span className="billing-simulation-badge">SIMULATION</span>
                  </div>
                  <p>
                    These controls change synthetic data only. No card, charge or external payment
                    service is involved.
                  </p>
                  <div className="billing-scenario-actions">
                    {(operation.data.kind === 'CHECKOUT'
                      ? (['CHECKOUT_SUCCESS'] as const)
                      : ([
                          'PAYMENT_FAILED',
                          'CANCEL_AT_PERIOD_END',
                          'CANCEL_NOW',
                          'REACTIVATE',
                          'INVOICE_PAID',
                        ] as const)
                    ).map((scenario) => (
                      <button
                        type="button"
                        key={scenario}
                        className="secondary-button"
                        disabled={busy || awaiting}
                        onClick={() => void action(scenario)}
                      >
                        {scenarios[scenario]}
                      </button>
                    ))}
                  </div>
                </section>
              ) : null}
            </>
          )}
          <button
            type="button"
            className="secondary-button"
            disabled={busy || operation.isFetching}
            onClick={() => void Promise.all([operation.refetch(), refresh()])}
          >
            Refresh operation
          </button>
        </div>
      ) : null}
    </section>
  );
}
