CREATE FUNCTION public.context_user() RETURNS uuid
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT CASE WHEN current_setting('app.user_id',true) ~ '^[0-9a-fA-F-]{36}$'
 THEN current_setting('app.user_id',true)::uuid ELSE NULL END
$$;
CREATE FUNCTION public.context_org() RETURNS uuid
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT CASE WHEN current_setting('app.organization_id',true) ~ '^[0-9a-fA-F-]{36}$'
 THEN current_setting('app.organization_id',true)::uuid ELSE NULL END
$$;
CREATE FUNCTION public.is_member(target uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT 1 FROM public.memberships m WHERE m.organization_id=target AND m.user_id=public.context_user())
$$;
ALTER FUNCTION public.is_member(uuid) OWNER TO p9_policy;
REVOKE ALL ON FUNCTION public.is_member(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_member(uuid) TO p9_tenant;

ALTER TABLE organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE organizations FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant ON organizations TO p9_tenant
 USING(id=public.context_org() AND public.is_member(id))
 WITH CHECK(id=public.context_org() AND public.is_member(id));

DO $$ DECLARE tab text; BEGIN
 FOREACH tab IN ARRAY ARRAY['memberships','teams','team_members','invitations','projects','tasks','comments','audit_events','billing_accounts','billing_operations','idempotency_records'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',tab);
  EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY',tab);
  EXECUTE format('CREATE POLICY tenant ON public.%I TO p9_tenant USING(organization_id=public.context_org() AND public.is_member(organization_id)) WITH CHECK(organization_id=public.context_org() AND public.is_member(organization_id))',tab);
 END LOOP;
END $$;

CREATE POLICY billing_system ON billing_accounts TO p9_billing
 USING(organization_id=public.context_org()) WITH CHECK(organization_id=public.context_org());
CREATE POLICY billing_system ON billing_operations TO p9_billing
 USING(organization_id=public.context_org()) WITH CHECK(organization_id=public.context_org());
CREATE POLICY billing_audit ON audit_events FOR INSERT TO p9_billing
 WITH CHECK(organization_id=public.context_org() AND actor_type='SYSTEM' AND actor_id IS NULL);

REVOKE SELECT ON users FROM p9_bootstrap;
GRANT SELECT(id,verified_at) ON users TO p9_bootstrap;

CREATE FUNCTION public.create_organization(org_name text,org_slug text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE org uuid:=gen_random_uuid(); actor uuid:=public.context_user(); BEGIN
 IF actor IS NULL OR NOT EXISTS(SELECT 1 FROM public.users WHERE id=actor AND verified_at IS NOT NULL) THEN
  RAISE EXCEPTION 'Verified identity required' USING ERRCODE='42501';
 END IF;
 IF length(org_name) NOT BETWEEN 1 AND 100 OR org_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' OR length(org_slug)>80 THEN
  RAISE EXCEPTION 'Invalid organization' USING ERRCODE='23514';
 END IF;
 INSERT INTO public.organizations(id,name,slug,owner_user_id) VALUES(org,org_name,org_slug,actor);
 INSERT INTO public.memberships(organization_id,user_id,role) VALUES(org,actor,'ADMIN');
 INSERT INTO public.billing_accounts(organization_id) VALUES(org);
 INSERT INTO public.audit_events(organization_id,actor_type,actor_id,action,resource_type,resource_id)
 VALUES(org,'USER',actor,'organization.created','organization',org);
 RETURN org;
END $$;
ALTER FUNCTION public.create_organization(text,text) OWNER TO p9_bootstrap;
REVOKE ALL ON FUNCTION public.create_organization(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_organization(text,text) TO p9_tenant;

CREATE FUNCTION public.my_organizations() RETURNS TABLE(id uuid,name text,slug text,role text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT o.id,o.name,o.slug,CASE WHEN o.owner_user_id=public.context_user() THEN 'OWNER' ELSE m.role END
 FROM public.organizations o JOIN public.memberships m ON m.organization_id=o.id
 WHERE m.user_id=public.context_user() ORDER BY o.created_at,o.id
$$;
ALTER FUNCTION public.my_organizations() OWNER TO p9_policy;
REVOKE ALL ON FUNCTION public.my_organizations() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.my_organizations() TO p9_tenant;

-- Fixed-name helper only reveals an invitation matching an unguessable token
-- hash and the current verified identity; it grants no membership or quota.
GRANT SELECT ON invitations TO p9_policy;
GRANT SELECT(id,email,verified_at) ON users TO p9_policy;
CREATE FUNCTION public.resolve_invitation(digest text) RETURNS TABLE(id uuid,organization_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT i.id,i.organization_id FROM public.invitations i JOIN public.users u ON u.email=i.email
 WHERE i.token_hash=digest AND i.status='PENDING' AND i.expires_at>now()
 AND u.id=public.context_user() AND u.verified_at IS NOT NULL
$$;
ALTER FUNCTION public.resolve_invitation(text) OWNER TO p9_policy;
REVOKE ALL ON FUNCTION public.resolve_invitation(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.resolve_invitation(text) TO p9_tenant;

-- An immutable tenant key closes accidental reassignment even in trusted SQL.
CREATE FUNCTION public.immutable_tenant() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 IF NEW.organization_id IS DISTINCT FROM OLD.organization_id THEN
  RAISE EXCEPTION 'Organization is immutable' USING ERRCODE='23514';
 END IF; RETURN NEW;
END $$;
DO $$ DECLARE tab text; BEGIN
 FOREACH tab IN ARRAY ARRAY['memberships','teams','team_members','invitations','projects','tasks','comments','billing_accounts','billing_operations','idempotency_records'] LOOP
  EXECUTE format('CREATE TRIGGER immutable_tenant BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.immutable_tenant()',tab);
 END LOOP;
END $$;
