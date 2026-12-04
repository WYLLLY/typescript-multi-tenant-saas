import type { components } from '../../../../packages/contracts/src/billing-api';

// Billing DTOs come exclusively from the generated Nest simulation contract.
export type BillingLimits = components['schemas']['BillingLimitsResponse'];
export type BillingState = components['schemas']['BillingStateResponse'];
export type BillingIntent = components['schemas']['BillingIntentResponse'];
export type BillingOperation = components['schemas']['BillingOperationResponse'];
export type BillingOperationState = BillingOperation['state'];
export type BillingScenario = components['schemas']['SimulationInput']['scenario'];
export type SimulationQueued = components['schemas']['SimulationQueuedResponse'];
