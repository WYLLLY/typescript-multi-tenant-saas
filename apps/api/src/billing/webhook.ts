import Stripe from 'stripe';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { z } from 'zod';
import { SIMULATION_ACCOUNT, type SyntheticEvent } from './types';
const types = [
  'checkout.session.completed',
  'customer.subscription.created',
  'customer.subscription.updated',
  'customer.subscription.deleted',
  'invoice.paid',
  'invoice.payment_failed',
] as const;
const eventSchema = z.object({
  id: z.string().regex(/^evt_[A-Za-z0-9_]{1,120}$/),
  object: z.literal('event'),
  account: z.literal(SIMULATION_ACCOUNT),
  livemode: z.literal(false),
  created: z.number().int().nonnegative(),
  type: z.enum(types),
  data: z.object({
    object: z.object({
      customer: z.string().regex(/^cus_[A-Za-z0-9_]{1,120}$/),
      id: z.string().regex(/^[A-Za-z0-9_]{1,140}$/),
      object: z.string().max(40),
    }),
  }),
});
export function verifySyntheticWebhook(raw: Buffer, signature: string, secret: string) {
  try {
    const fields = signature.split(',').filter((field) => field.split('=')[0]?.trim() === 't');
    const timestamp = fields.length === 1 ? fields[0]!.match(/^t=(\d+)$/)?.[1] : undefined;
    if (
      !secret ||
      raw.length > 65536 ||
      !timestamp ||
      !Number.isSafeInteger(Number(timestamp)) ||
      Math.abs(Date.now() / 1000 - Number(timestamp)) > 300
    )
      throw new Error();
    const event = Stripe.webhooks.constructEvent(raw, signature, secret, 300);
    return eventSchema.parse(event);
  } catch {
    throw new WebhookInputError();
  }
}
export class WebhookInputError extends Error {
  constructor() {
    super('WEBHOOK_INVALID');
  }
}
export function signSyntheticEvent(event: SyntheticEvent, secret: string) {
  const raw = Buffer.from(JSON.stringify(event));
  return {
    raw,
    signature: Stripe.webhooks.generateTestHeaderString({ payload: raw.toString(), secret }),
  };
}
export class WebhookRepository {
  private readonly db: PrismaClient;
  constructor(url: string) {
    this.db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url, max: 4 }) });
  }
  async ingest(raw: Buffer, signature: string, secret: string) {
    const event = verifySyntheticWebhook(raw, signature, secret);
    await this.db
      .$executeRaw`INSERT INTO webhook_inbox(account,live_mode,event_id,event_type,customer_id,payload) VALUES(${event.account},false,${event.id},${event.type},${event.data.object.customer},${JSON.stringify({ subscriptionId: event.data.object.id })}::jsonb) ON CONFLICT DO NOTHING`;
  }
  async close() {
    await this.db.$disconnect();
  }
}
