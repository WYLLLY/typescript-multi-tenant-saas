ALTER TABLE memberships ADD COLUMN version integer NOT NULL DEFAULT 1;
ALTER TABLE memberships ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();
GRANT SELECT(display_name) ON users TO p9_policy;

CREATE FUNCTION public.organization_directory(target uuid)
RETURNS TABLE(user_id uuid,display_name text,email text,role text,version integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT m.user_id,u.display_name,
 CASE WHEN o.owner_user_id=public.context_user() OR self.role='ADMIN' THEN u.email ELSE NULL END,
 CASE WHEN o.owner_user_id=m.user_id THEN 'OWNER' ELSE m.role END,m.version
 FROM public.memberships m JOIN public.users u ON u.id=m.user_id
 JOIN public.organizations o ON o.id=m.organization_id
 JOIN public.memberships self ON self.organization_id=o.id AND self.user_id=public.context_user()
 WHERE target=public.context_org() AND o.id=target ORDER BY m.created_at,m.user_id
$$;
ALTER FUNCTION public.organization_directory(uuid) OWNER TO p9_policy;
REVOKE ALL ON FUNCTION public.organization_directory(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.organization_directory(uuid) TO p9_tenant;

CREATE TABLE organization_creation_keys (
 actor_id uuid NOT NULL REFERENCES users(id),key text NOT NULL,request_hash text NOT NULL,
 organization_id uuid REFERENCES organizations(id),expires_at timestamptz NOT NULL,
 PRIMARY KEY(actor_id,key)
);
GRANT SELECT,INSERT,UPDATE ON organization_creation_keys TO p9_bootstrap;
CREATE FUNCTION public.create_organization_once(org_name text,org_slug text,idem_key text,body_hash text)
RETURNS TABLE(organization_id uuid,error_code text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=public.context_user();entry record;created uuid;
BEGIN
 IF actor IS NULL OR idem_key !~ '^[A-Za-z0-9_-]{16,128}$' OR body_hash !~ '^[a-f0-9]{64}$' THEN
   RETURN QUERY SELECT NULL::uuid,'INPUT_INVALID'::text;RETURN;
 END IF;
 INSERT INTO public.organization_creation_keys(actor_id,key,request_hash,expires_at)
 VALUES(actor,idem_key,body_hash,clock_timestamp()+interval '24 hours') ON CONFLICT DO NOTHING;
 SELECT * INTO entry FROM public.organization_creation_keys k WHERE k.actor_id=actor AND k.key=idem_key FOR UPDATE;
 IF entry.expires_at>clock_timestamp() AND entry.organization_id IS NOT NULL THEN
   IF entry.request_hash<>body_hash THEN RETURN QUERY SELECT NULL::uuid,'IDEMPOTENCY_MISMATCH'::text;RETURN;END IF;
   IF NOT EXISTS(SELECT 1 FROM public.memberships m WHERE m.organization_id=entry.organization_id AND m.user_id=actor) THEN
     RETURN QUERY SELECT NULL::uuid,'NOT_FOUND'::text;RETURN;
   END IF;
   RETURN QUERY SELECT entry.organization_id,NULL::text;RETURN;
 END IF;
 created:=public.create_organization(org_name,org_slug);
 UPDATE public.organization_creation_keys k SET organization_id=created,request_hash=body_hash,expires_at=clock_timestamp()+interval '24 hours'
 WHERE k.actor_id=actor AND k.key=idem_key;
 RETURN QUERY SELECT created,NULL::text;
END $$;
ALTER FUNCTION public.create_organization_once(text,text,text,text) OWNER TO p9_bootstrap;
REVOKE ALL ON FUNCTION public.create_organization_once(text,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_organization_once(text,text,text,text) TO p9_tenant;

GRANT SELECT(email) ON users TO p9_bootstrap;
GRANT SELECT,UPDATE ON invitations TO p9_bootstrap;
CREATE FUNCTION public.accept_invitation(digest text)
RETURNS TABLE(organization_id uuid,error_code text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=public.context_user();target uuid;inv record;seats integer;
BEGIN
 IF digest !~ '^[a-f0-9]{64}$' THEN RETURN QUERY SELECT NULL::uuid,'INVITATION_INVALID'::text;RETURN;END IF;
 SELECT i.organization_id INTO target FROM public.invitations i JOIN public.users u ON u.email=i.email
 WHERE i.token_hash=digest AND i.status='PENDING' AND i.expires_at>clock_timestamp() AND u.id=actor AND u.verified_at IS NOT NULL;
 IF target IS NULL THEN RETURN QUERY SELECT NULL::uuid,'INVITATION_INVALID'::text;RETURN;END IF;
 PERFORM o.id FROM public.organizations o WHERE o.id=target FOR UPDATE;
 -- A fresh statement after the organization wait rechecks the token and current verified identity.
 SELECT i.* INTO inv FROM public.invitations i JOIN public.users u ON u.email=i.email
 WHERE i.organization_id=target AND i.token_hash=digest AND i.status='PENDING' AND i.expires_at>clock_timestamp()
 AND u.id=actor AND u.verified_at IS NOT NULL;
 IF NOT FOUND OR EXISTS(SELECT 1 FROM public.memberships m WHERE m.organization_id=target AND m.user_id=actor) THEN
   RETURN QUERY SELECT NULL::uuid,'INVITATION_INVALID'::text;RETURN;
 END IF;
 SELECT (SELECT count(*) FROM public.memberships m WHERE m.organization_id=target)
   +(SELECT count(*) FROM public.invitations i WHERE i.organization_id=target AND i.status='PENDING' AND i.expires_at>clock_timestamp()) INTO seats;
 IF seats>5 THEN RETURN QUERY SELECT NULL::uuid,'MEMBER_QUOTA'::text;RETURN;END IF;
 INSERT INTO public.memberships(organization_id,user_id,role) VALUES(target,actor,inv.role);
 UPDATE public.invitations SET status='ACCEPTED' WHERE id=inv.id;
 INSERT INTO public.audit_events(organization_id,actor_type,actor_id,action,resource_type,resource_id)
 VALUES(target,'USER',actor,'invitation.accepted','invitation',inv.id);
 RETURN QUERY SELECT target,NULL::text;
END $$;
ALTER FUNCTION public.accept_invitation(text) OWNER TO p9_bootstrap;
REVOKE ALL ON FUNCTION public.accept_invitation(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.accept_invitation(text) TO p9_tenant;
