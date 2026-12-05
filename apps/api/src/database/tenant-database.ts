import { Prisma, PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { HttpException } from '@nestjs/common';
import type { AuthenticatedPrincipal } from '../identity/types';
import { createOperations } from '../../../../packages/runtime/src/operations';

export type TenantTransaction = Prisma.TransactionClient;

export class TenantDatabase {
  private readonly client: PrismaClient;
  private readonly operations = createOperations('database');
  constructor(url: string, poolSize = 8) {
    this.client = new PrismaClient({
      adapter: new PrismaPg({ connectionString: url, max: poolSize }),
    });
  }
  authenticated<T>(
    principal: AuthenticatedPrincipal,
    organizationId: string | null,
    exclusive: boolean,
    work: (tx: TenantTransaction) => Promise<T>,
  ): Promise<T> {
    return this.transaction(principal.userId, organizationId, exclusive, work, principal);
  }
  /** SQL-fixture/bootstrap context helper. HTTP domain services use authenticated(). */
  run<T>(
    userId: string,
    organizationId: string | null,
    exclusive: boolean,
    work: (tx: TenantTransaction) => Promise<T>,
  ): Promise<T> {
    return this.transaction(userId, organizationId, exclusive, work);
  }
  private transaction<T>(
    userId: string,
    organizationId: string | null,
    exclusive: boolean,
    work: (tx: TenantTransaction) => Promise<T>,
    principal?: AuthenticatedPrincipal,
  ): Promise<T> {
    const finish = this.operations.begin('tenant.transaction');
    return this.client
      .$transaction(
        async (tx) => {
          await tx.$executeRaw`SET LOCAL lock_timeout='2s'`;
          if (principal) {
            const [current] = await tx.$queryRaw<
              { user_id: string; session_id: string; credential_version: number }[]
            >`SELECT * FROM public.lock_session(${principal.tokenHash})`;
            if (
              !current ||
              current.user_id !== principal.userId ||
              current.session_id !== principal.sessionId ||
              current.credential_version !== principal.credentialVersion
            ) {
              throw new HttpException({ code: 'SESSION_INVALID', title: 'Session expired' }, 401);
            }
          }
          await tx.$queryRaw`SELECT set_config('app.user_id',${userId},true), set_config('app.organization_id',${organizationId ?? ''},true)`;
          if (organizationId) {
            const locked = exclusive
              ? await tx.$queryRaw<
                  { id: string }[]
                >`SELECT id FROM organizations WHERE id=${organizationId}::uuid FOR UPDATE`
              : await tx.$queryRaw<
                  { id: string }[]
                >`SELECT id FROM organizations WHERE id=${organizationId}::uuid FOR SHARE`;
            // READ COMMITTED: this is a NEW statement/snapshot after any lock wait.
            const member = await tx.$queryRaw<
              { role: string }[]
            >`SELECT role FROM memberships WHERE organization_id=${organizationId}::uuid AND user_id=${userId}::uuid`;
            if (!locked.length || !member.length)
              throw Object.assign(new Error('Resource not found'), {
                status: 404,
                code: 'NOT_FOUND',
              });
          }
          return work(tx);
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
          maxWait: 5000,
          timeout: 10000,
        },
      )
      .then(
        (value) => {
          finish({ outcome: 'ok' });
          return value;
        },
        (error) => {
          finish({ outcome: 'failed' });
          throw error;
        },
      );
  }
  async readiness(): Promise<boolean> {
    const [row] = await this.client.$queryRaw<{ ok: boolean }[]>`
      SELECT NOT r.rolsuper AND NOT r.rolbypassrls
       AND (SELECT count(*)=12 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
         WHERE n.nspname='public' AND c.relname IN ('organizations','memberships','teams','team_members','invitations','projects','tasks','comments','audit_events','billing_accounts','billing_operations','idempotency_records')
         AND c.relrowsecurity AND c.relforcerowsecurity AND pg_get_userbyid(c.relowner)<>current_user)
       AND NOT EXISTS (
         SELECT 1 FROM (VALUES
          ('organizations','SELECT,UPDATE'),('memberships','SELECT,INSERT,UPDATE,DELETE'),
          ('teams','SELECT,INSERT,UPDATE,DELETE'),('team_members','SELECT,INSERT,UPDATE,DELETE'),
          ('invitations','SELECT,INSERT,UPDATE,DELETE'),('projects','SELECT,INSERT,UPDATE,DELETE'),
          ('tasks','SELECT,INSERT,UPDATE,DELETE'),('comments','SELECT,INSERT,UPDATE,DELETE'),
          ('idempotency_records','SELECT,INSERT,UPDATE,DELETE'),('audit_events','SELECT,INSERT'),
          ('billing_accounts','SELECT'),('billing_operations','SELECT,INSERT')
         ) AS required(tab,privileges)
         CROSS JOIN LATERAL unnest(string_to_array(required.privileges,',')) AS p(privilege)
         WHERE NOT has_table_privilege(current_user,format('public.%I',required.tab),p.privilege)
       )
       AND NOT has_table_privilege(current_user,'public.audit_events','DELETE')
       AND (SELECT count(*)=12 FROM pg_policies WHERE schemaname='public' AND policyname='tenant'
         AND tablename IN ('organizations','memberships','teams','team_members','invitations','projects','tasks','comments','audit_events','billing_accounts','billing_operations','idempotency_records')
         AND roles @> ARRAY['p9_tenant']::name[] AND qual IS NOT NULL AND with_check IS NOT NULL)
       AND to_regprocedure('public.is_member(uuid)') IS NOT NULL
       AND to_regprocedure('public.create_organization(text,text)') IS NOT NULL AS ok
      FROM pg_roles r WHERE r.rolname=current_user`;
    if (row?.ok !== true) return false;
    const [helpers] = await this.client.$queryRaw<{ ok: boolean }[]>`
      SELECT bool_and(COALESCE(p.prosecdef AND owner.rolname=required.owner
        AND NOT owner.rolcanlogin AND NOT owner.rolsuper AND owner.rolbypassrls
        AND has_function_privilege(current_user,p.oid,'EXECUTE')
        AND NOT EXISTS(SELECT 1 FROM aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a
          WHERE a.grantee=0 AND a.privilege_type='EXECUTE'),false)) AS ok
      FROM (VALUES ('public.is_member(uuid)','p9_policy'),('public.my_organizations()','p9_policy'),
        ('public.resolve_invitation(text)','p9_policy'),('public.create_organization(text,text)','p9_bootstrap'),
        ('public.lock_session(text)','p9_policy'),('public.organization_directory(uuid)','p9_policy'),
        ('public.create_organization_once(text,text,text,text)','p9_bootstrap'),
        ('public.accept_invitation(text)','p9_bootstrap')) required(signature,owner)
      LEFT JOIN pg_proc p ON p.oid=to_regprocedure(required.signature)
      LEFT JOIN pg_roles owner ON owner.oid=p.proowner`;
    if (helpers?.ok !== true) return false;
    const [grants] = await this.client.$queryRaw<{ ok: boolean }[]>`
      SELECT NOT EXISTS(
        SELECT 1 FROM (VALUES
          ('p9_policy','memberships','SELECT'),('p9_policy','organizations','SELECT'),
          ('p9_policy','invitations','SELECT'),('p9_policy','sessions','SELECT'),('p9_bootstrap','organizations','INSERT'),
          ('p9_bootstrap','memberships','INSERT'),('p9_bootstrap','billing_accounts','INSERT'),
          ('p9_bootstrap','audit_events','INSERT'),('p9_bootstrap','organizations','SELECT'),
          ('p9_bootstrap','organizations','UPDATE'),('p9_bootstrap','memberships','SELECT'),
          ('p9_bootstrap','invitations','SELECT'),('p9_bootstrap','invitations','UPDATE'),
          ('p9_bootstrap','organization_creation_keys','SELECT'),('p9_bootstrap','organization_creation_keys','INSERT'),
          ('p9_bootstrap','organization_creation_keys','UPDATE')) required(role,tab,privilege)
        WHERE NOT has_table_privilege(required.role,format('public.%I',required.tab),required.privilege)
      ) AND has_column_privilege('p9_policy','users','id','SELECT')
        AND has_column_privilege('p9_policy','users','email','SELECT')
        AND has_column_privilege('p9_policy','users','verified_at','SELECT')
        AND has_column_privilege('p9_policy','users','display_name','SELECT')
        AND has_column_privilege('p9_policy','users','credential_version','SELECT')
        AND has_column_privilege('p9_policy','users','credential_version','UPDATE')
        AND has_column_privilege('p9_policy','sessions','last_seen_at','UPDATE')
        AND has_column_privilege('p9_bootstrap','users','id','SELECT')
        AND has_column_privilege('p9_bootstrap','users','verified_at','SELECT')
        AND has_column_privilege('p9_bootstrap','users','email','SELECT')
        AND has_function_privilege('p9_policy','public.context_user()','EXECUTE')
        AND has_function_privilege('p9_bootstrap','public.context_user()','EXECUTE')
        AND has_function_privilege(current_user,'public.context_user()','EXECUTE')
        AND has_function_privilege(current_user,'public.context_org()','EXECUTE')
        AND has_schema_privilege(current_user,'public','USAGE')
        AND has_schema_privilege('p9_policy','public','USAGE')
        AND has_schema_privilege('p9_bootstrap','public','USAGE') AS ok`;
    if (grants?.ok !== true) return false;
    const [billing] = await this.client.$queryRaw<{ ok: boolean }[]>`
      SELECT
       (SELECT count(*)=4 FROM pg_roles WHERE rolname IN ('p9_billing','p9_queue','p9_webhook','p9_simulator') AND NOT rolsuper AND NOT rolbypassrls)
       AND (SELECT count(*)=6 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
         WHERE n.nspname='public' AND c.relname IN ('billing_sim_customers','billing_sim_sessions','billing_sim_subscriptions','billing_sim_requests','outbox_jobs','webhook_inbox')
         AND c.relrowsecurity AND c.relforcerowsecurity AND pg_get_userbyid(c.relowner) NOT IN ('p9_billing','p9_queue','p9_webhook','p9_simulator'))
       AND NOT EXISTS(SELECT 1 FROM (VALUES
         ('outbox_jobs','queue_control','p9_queue'),('outbox_jobs','identity_email','p9_auth'),('outbox_jobs','tenant_job','p9_tenant'),('outbox_jobs','billing_jobs','p9_billing'),
         ('webhook_inbox','inbox_queue','p9_queue'),('webhook_inbox','webhook_ingress','p9_webhook'),('webhook_inbox','billing_inbox','p9_billing'),
         ('organizations','billing_organization','p9_billing'),
         ('billing_sim_customers','simulator','p9_simulator'),('billing_sim_sessions','simulator','p9_simulator'),('billing_sim_subscriptions','simulator','p9_simulator'),('billing_sim_requests','simulator','p9_simulator')
       ) required(tab,policy,role) WHERE NOT EXISTS(SELECT 1 FROM pg_policies p WHERE p.schemaname='public' AND p.tablename=required.tab AND p.policyname=required.policy AND p.roles @> ARRAY[required.role]::name[] AND p.with_check IS NOT NULL))
       AND NOT EXISTS(SELECT 1 FROM (VALUES
         ('p9_simulator','billing_sim_customers','SELECT,INSERT,UPDATE'),('p9_simulator','billing_sim_sessions','SELECT,INSERT,UPDATE'),
         ('p9_simulator','billing_sim_subscriptions','SELECT,INSERT,UPDATE'),('p9_simulator','billing_sim_requests','SELECT,INSERT,UPDATE'),
         ('p9_webhook','webhook_inbox','INSERT'),('p9_billing','outbox_jobs','SELECT,INSERT,UPDATE'),('p9_billing','webhook_inbox','SELECT,UPDATE')
       ) required(role,tab,privileges) CROSS JOIN LATERAL unnest(string_to_array(required.privileges,',')) p(privilege)
         WHERE NOT has_table_privilege(required.role,format('public.%I',required.tab),p.privilege))
       AND NOT EXISTS(SELECT 1 FROM (VALUES ('p9_billing'),('p9_webhook'),('p9_simulator')) roles(role)
         CROSS JOIN (VALUES ('users'),('sessions'),('projects'),('tasks'),('comments')) tabs(tab)
         WHERE has_table_privilege(roles.role,format('public.%I',tabs.tab),'SELECT,INSERT,UPDATE,DELETE'))
       AND NOT has_column_privilege('p9_tenant','billing_accounts','plan','UPDATE')
       AND NOT has_column_privilege('p9_tenant','billing_accounts','status','UPDATE')
       AND has_column_privilege('p9_tenant','billing_accounts','checkout_operation_id','UPDATE')
       AND has_column_privilege('p9_billing','organizations','id','SELECT')
       AND has_column_privilege('p9_billing','organizations','id','UPDATE')
       AND has_column_privilege('p9_policy','billing_accounts','organization_id','SELECT')
       AND has_column_privilege('p9_policy','billing_accounts','customer_id','SELECT')
       AND EXISTS(SELECT 1 FROM pg_proc p JOIN pg_roles r ON r.oid=p.proowner
         WHERE p.oid=to_regprocedure('public.billing_customer_org(text)') AND p.prosecdef
         AND r.rolname='p9_policy' AND NOT r.rolcanlogin AND NOT r.rolsuper AND r.rolbypassrls
         AND p.proconfig @> ARRAY['search_path=pg_catalog']::text[]
         AND has_function_privilege('p9_queue',p.oid,'EXECUTE')
         AND NOT EXISTS(SELECT 1 FROM aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE'))
       AND has_schema_privilege('p9_webhook','public','USAGE') AND has_schema_privilege('p9_simulator','public','USAGE') AS ok`;
    return billing?.ok === true;
  }
  async close() {
    await this.client.$disconnect();
    await this.operations.close();
  }
  async onModuleDestroy() {
    await this.close();
  }
}
