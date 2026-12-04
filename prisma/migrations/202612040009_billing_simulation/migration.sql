GRANT USAGE ON SCHEMA public TO p9_webhook,p9_simulator;
ALTER TABLE billing_accounts ADD COLUMN price_id text;
ALTER TABLE billing_accounts ADD COLUMN cancel_at_period_end boolean NOT NULL DEFAULT false;
ALTER TABLE billing_operations ADD CONSTRAINT billing_operations_org_id UNIQUE(organization_id,id);
ALTER TABLE billing_accounts ADD CONSTRAINT billing_reservation_same_org
 FOREIGN KEY(organization_id,checkout_operation_id) REFERENCES billing_operations(organization_id,id)
 DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE billing_operations ADD CONSTRAINT billing_operation_kind CHECK(kind IN ('CHECKOUT','PORTAL','SIMULATION'));
ALTER TABLE billing_operations ADD CONSTRAINT billing_operation_state CHECK(state IN ('PENDING','PROCESSING','OPEN','UNKNOWN','COMPLETED','EXPIRED','FAILED'));
GRANT UPDATE(checkout_operation_id) ON billing_accounts TO p9_tenant;
GRANT UPDATE(state,updated_at) ON billing_operations TO p9_tenant;
GRANT SELECT(id),UPDATE(id) ON organizations TO p9_billing;
CREATE POLICY billing_organization ON organizations TO p9_billing
 USING(id=public.context_org()) WITH CHECK(id=public.context_org());

CREATE TABLE billing_sim_customers(
 id text PRIMARY KEY,request_key text UNIQUE NOT NULL,created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE billing_sim_sessions(
 id text PRIMARY KEY,customer_id text NOT NULL REFERENCES billing_sim_customers(id),
 operation_id uuid NOT NULL UNIQUE,kind text NOT NULL CHECK(kind IN ('CHECKOUT','PORTAL')),
 state text NOT NULL CHECK(state IN ('OPEN','COMPLETE','EXPIRED')),subscription_id text,
 expires_at timestamptz NOT NULL,created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE billing_sim_subscriptions(
 id text PRIMARY KEY,customer_id text NOT NULL REFERENCES billing_sim_customers(id),
 price_id text NOT NULL,status text NOT NULL CHECK(status IN ('active','past_due','canceled')),
 cancel_at_period_end boolean NOT NULL DEFAULT false,period_end timestamptz NOT NULL,
 delinquency_since timestamptz,updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE billing_sim_requests(
 key text PRIMARY KEY,request_hash text NOT NULL,result jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
DO $$ DECLARE tab text; BEGIN
 FOREACH tab IN ARRAY ARRAY['billing_sim_customers','billing_sim_sessions','billing_sim_subscriptions','billing_sim_requests'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',tab);
  EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY',tab);
  EXECUTE format('GRANT SELECT,INSERT,UPDATE ON public.%I TO p9_simulator',tab);
  EXECUTE format('CREATE POLICY simulator ON public.%I TO p9_simulator USING(true) WITH CHECK(true)',tab);
 END LOOP;
END $$;

ALTER TABLE outbox_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE outbox_jobs FORCE ROW LEVEL SECURITY;
CREATE POLICY queue_control ON outbox_jobs TO p9_queue USING(true) WITH CHECK(true);
CREATE POLICY identity_email ON outbox_jobs FOR INSERT TO p9_auth
 WITH CHECK(kind='EMAIL' AND queue_name='mail' AND organization_id IS NULL);
CREATE POLICY tenant_job ON outbox_jobs FOR INSERT TO p9_tenant
 WITH CHECK(organization_id=public.context_org() AND public.is_member(organization_id)
 AND ((kind='EMAIL' AND queue_name='mail') OR (kind='BILLING_OPERATION' AND queue_name='billing')));
GRANT SELECT,INSERT,UPDATE ON outbox_jobs TO p9_billing;
CREATE POLICY billing_jobs ON outbox_jobs TO p9_billing
 USING(queue_name='billing' AND organization_id=public.context_org())
 WITH CHECK(queue_name='billing' AND organization_id=public.context_org());

ALTER TABLE webhook_inbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE webhook_inbox FORCE ROW LEVEL SECURITY;
CREATE POLICY inbox_queue ON webhook_inbox TO p9_queue USING(true) WITH CHECK(true);
GRANT INSERT ON webhook_inbox TO p9_webhook;
CREATE POLICY webhook_ingress ON webhook_inbox FOR INSERT TO p9_webhook
 WITH CHECK(account='acct_sim_workspace' AND live_mode=false AND organization_id IS NULL AND state='PENDING');
GRANT SELECT,UPDATE ON webhook_inbox TO p9_billing;
CREATE POLICY billing_inbox ON webhook_inbox TO p9_billing
 USING(organization_id=public.context_org() AND live_mode=false)
 WITH CHECK(organization_id=public.context_org() AND live_mode=false);
GRANT SELECT(organization_id,customer_id) ON billing_accounts TO p9_policy;
CREATE FUNCTION public.billing_customer_org(customer text) RETURNS uuid
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT a.organization_id FROM public.billing_accounts a WHERE a.customer_id=customer
$$;
ALTER FUNCTION public.billing_customer_org(text) OWNER TO p9_policy;
REVOKE ALL ON FUNCTION public.billing_customer_org(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.billing_customer_org(text) TO p9_queue;
CREATE INDEX billing_jobs_ready ON outbox_jobs(queue_name,state,available_at,id);
CREATE INDEX billing_inbox_ready ON webhook_inbox(state,available_at,id);
