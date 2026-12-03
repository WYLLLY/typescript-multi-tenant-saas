CREATE EXTENSION IF NOT EXISTS pg_trgm;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO p9_auth,p9_tenant,p9_billing,p9_queue,p9_policy,p9_bootstrap;

CREATE TABLE users (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text UNIQUE NOT NULL,
 display_name text NOT NULL CHECK(length(display_name) BETWEEN 1 AND 100),
 password_hash text NOT NULL, verified_at timestamptz, credential_version integer NOT NULL DEFAULT 1,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE sessions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), token_hash text UNIQUE NOT NULL,
 user_id uuid NOT NULL REFERENCES users(id), credential_version integer NOT NULL,
 csrf_token text NOT NULL, reauthenticated_at timestamptz,
 idle_expires_at timestamptz NOT NULL, absolute_expires_at timestamptz NOT NULL,
 last_seen_at timestamptz NOT NULL DEFAULT now(), revoked_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_user_idx ON sessions(user_id);
CREATE TABLE one_time_tokens (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users(id),
 purpose text NOT NULL CHECK(purpose IN ('VERIFY_EMAIL','RESET_PASSWORD')),
 token_hash text UNIQUE NOT NULL, expires_at timestamptz NOT NULL, used_at timestamptz,
 credential_version integer NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE presessions(token_hash text PRIMARY KEY,csrf_token text NOT NULL,expires_at timestamptz NOT NULL);
CREATE TABLE rate_limits(bucket text PRIMARY KEY,attempts integer NOT NULL,reset_at timestamptz NOT NULL);
CREATE TABLE security_events(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),action text NOT NULL,user_id uuid,request_id uuid,created_at timestamptz NOT NULL DEFAULT now());

CREATE TABLE organizations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),name text NOT NULL CHECK(length(name) BETWEEN 1 AND 100),
 slug text UNIQUE NOT NULL,owner_user_id uuid NOT NULL REFERENCES users(id),version integer NOT NULL DEFAULT 1,
 next_task_number integer NOT NULL DEFAULT 1,created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE memberships (
 organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES users(id),role text NOT NULL CHECK(role IN ('ADMIN','MEMBER','VIEWER')),
 created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(organization_id,user_id)
);
ALTER TABLE organizations ADD CONSTRAINT organization_owner_membership
 FOREIGN KEY(id,owner_user_id) REFERENCES memberships(organization_id,user_id)
 DEFERRABLE INITIALLY DEFERRED;
CREATE TABLE teams (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),organization_id uuid NOT NULL REFERENCES organizations(id),
 name text NOT NULL CHECK(length(name) BETWEEN 1 AND 160),archived_at timestamptz,
 version integer NOT NULL DEFAULT 1,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(organization_id,id)
);
CREATE TABLE team_members (
 organization_id uuid NOT NULL,team_id uuid NOT NULL,user_id uuid NOT NULL,
 PRIMARY KEY(organization_id,team_id,user_id),
 FOREIGN KEY(organization_id,team_id) REFERENCES teams(organization_id,id),
 FOREIGN KEY(organization_id,user_id) REFERENCES memberships(organization_id,user_id)
);
CREATE TABLE invitations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),organization_id uuid NOT NULL REFERENCES organizations(id),
 email text NOT NULL,role text NOT NULL CHECK(role IN ('ADMIN','MEMBER','VIEWER')),
 token_hash text UNIQUE NOT NULL,status text NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','ACCEPTED','REVOKED','EXPIRED')),
 expires_at timestamptz NOT NULL,inviter_id uuid NOT NULL REFERENCES users(id),created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX invitation_pending_email ON invitations(organization_id,email) WHERE status='PENDING';
CREATE TABLE projects (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),organization_id uuid NOT NULL REFERENCES organizations(id),team_id uuid NOT NULL,
 title text NOT NULL CHECK(length(title) BETWEEN 1 AND 160),description text NOT NULL DEFAULT '' CHECK(length(description)<=10000),
 archived_at timestamptz,version integer NOT NULL DEFAULT 1,
 created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(organization_id,id),UNIQUE(organization_id,team_id,id),
 FOREIGN KEY(organization_id,team_id) REFERENCES teams(organization_id,id)
);
CREATE TABLE tasks (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),organization_id uuid NOT NULL,team_id uuid NOT NULL,project_id uuid NOT NULL,
 number integer NOT NULL,title text NOT NULL CHECK(length(title) BETWEEN 1 AND 160),description text NOT NULL DEFAULT '' CHECK(length(description)<=10000),
 status text NOT NULL DEFAULT 'TODO' CHECK(status IN ('TODO','IN_PROGRESS','DONE')),
 priority text NOT NULL DEFAULT 'MEDIUM' CHECK(priority IN ('LOW','MEDIUM','HIGH')),due_date date,
 assignee_user_id uuid,created_by_user_id uuid NOT NULL REFERENCES users(id),deleted_at timestamptz,
 version integer NOT NULL DEFAULT 1,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(organization_id,id),UNIQUE(organization_id,number),
 FOREIGN KEY(organization_id,team_id,project_id) REFERENCES projects(organization_id,team_id,id),
 FOREIGN KEY(organization_id,team_id,assignee_user_id) REFERENCES team_members(organization_id,team_id,user_id) ON DELETE RESTRICT
);
CREATE TABLE comments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),organization_id uuid NOT NULL,task_id uuid NOT NULL,
 author_user_id uuid NOT NULL REFERENCES users(id),author_name text NOT NULL,
 body text NOT NULL CHECK(length(body)<=10000),deleted_at timestamptz,edited_at timestamptz,
 version integer NOT NULL DEFAULT 1,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(organization_id,task_id) REFERENCES tasks(organization_id,id)
);
CREATE TABLE audit_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),organization_id uuid NOT NULL REFERENCES organizations(id),
 actor_type text NOT NULL CHECK(actor_type IN ('USER','SYSTEM')),actor_id uuid,
 action text NOT NULL,resource_type text NOT NULL,resource_id uuid,summary jsonb NOT NULL DEFAULT '{}',
 request_id uuid,created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE billing_accounts (
 organization_id uuid PRIMARY KEY REFERENCES organizations(id),customer_id text UNIQUE,subscription_id text UNIQUE,
 plan text NOT NULL DEFAULT 'FREE',status text NOT NULL DEFAULT 'free',period_end timestamptz,
 delinquency_since timestamptz,last_synced_at timestamptz,sync_generation integer NOT NULL DEFAULT 0,
 lease_fence integer NOT NULL DEFAULT 0,lease_until timestamptz,checkout_operation_id uuid
);
CREATE TABLE billing_operations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),organization_id uuid NOT NULL REFERENCES organizations(id),
 actor_id uuid NOT NULL REFERENCES users(id),kind text NOT NULL,state text NOT NULL,
 idempotency_key text UNIQUE NOT NULL,request_hash text NOT NULL,provider_id text,
 encrypted_result text,expires_at timestamptz,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE idempotency_records (
 organization_id uuid NOT NULL REFERENCES organizations(id),actor_id uuid NOT NULL REFERENCES users(id),route text NOT NULL,
 key text NOT NULL,request_hash text NOT NULL,result jsonb NOT NULL,expires_at timestamptz NOT NULL,
 PRIMARY KEY(organization_id,actor_id,route,key)
);
CREATE TABLE outbox_jobs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),organization_id uuid,kind text NOT NULL,encrypted_payload text NOT NULL,
 state text NOT NULL DEFAULT 'PENDING',attempts integer NOT NULL DEFAULT 0,available_at timestamptz NOT NULL DEFAULT now(),
 lease_until timestamptz,lease_fence integer NOT NULL DEFAULT 0,last_error text,
 created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE webhook_inbox (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),account text NOT NULL,live_mode boolean NOT NULL CHECK(live_mode=false),event_id text NOT NULL,
 event_type text NOT NULL,customer_id text,organization_id uuid,payload jsonb NOT NULL,
 state text NOT NULL DEFAULT 'PENDING',attempts integer NOT NULL DEFAULT 0,available_at timestamptz NOT NULL DEFAULT now(),
 lease_until timestamptz,lease_fence integer NOT NULL DEFAULT 0,last_error text,created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(account,live_mode,event_id)
);

CREATE INDEX projects_page ON projects(organization_id,created_at DESC,id DESC);
CREATE INDEX projects_search ON projects USING gin ((title || ' ' || description) gin_trgm_ops);
CREATE INDEX tasks_page ON tasks(organization_id,project_id,created_at DESC,id DESC);
CREATE INDEX tasks_filter ON tasks(organization_id,status,priority,due_date);
CREATE INDEX tasks_search ON tasks USING gin ((title || ' ' || description) gin_trgm_ops);
CREATE INDEX comments_page ON comments(organization_id,task_id,created_at DESC,id DESC);
CREATE INDEX audit_page ON audit_events(organization_id,created_at DESC,id DESC);
CREATE INDEX jobs_pending ON outbox_jobs(state,available_at);
CREATE INDEX inbox_pending ON webhook_inbox(state,available_at);

GRANT SELECT,INSERT,UPDATE,DELETE ON users,sessions,one_time_tokens,presessions,rate_limits TO p9_auth;
GRANT INSERT ON security_events,outbox_jobs TO p9_auth;
GRANT SELECT ON users TO p9_bootstrap;
GRANT SELECT ON memberships,organizations TO p9_policy;
GRANT INSERT,SELECT,UPDATE ON organizations,memberships,billing_accounts TO p9_bootstrap;
GRANT INSERT ON audit_events TO p9_bootstrap;
GRANT SELECT,INSERT,UPDATE,DELETE ON organizations,memberships,teams,team_members,invitations,projects,tasks,comments,idempotency_records TO p9_tenant;
GRANT SELECT ON billing_accounts TO p9_tenant;
GRANT INSERT ON billing_operations,outbox_jobs TO p9_tenant;
GRANT SELECT ON billing_operations TO p9_tenant;
GRANT SELECT,INSERT ON audit_events TO p9_tenant;
GRANT SELECT(id,email,display_name,verified_at,credential_version) ON users TO p9_tenant;
GRANT SELECT ON sessions TO p9_tenant;
GRANT SELECT,INSERT,UPDATE ON billing_accounts,billing_operations TO p9_billing;
GRANT INSERT ON audit_events TO p9_billing;
GRANT SELECT,INSERT,UPDATE ON outbox_jobs,webhook_inbox TO p9_queue;
