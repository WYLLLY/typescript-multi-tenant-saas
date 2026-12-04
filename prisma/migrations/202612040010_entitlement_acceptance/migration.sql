-- Invitation resolution still owns the Org UPDATE lock and atomic consumption.
-- Admission is checked by the shared usage-time resolver in OrganizationsService
-- after this helper, in the SAME transaction. A rejected gate rolls back member,
-- token and audit together. Do not duplicate Free-only or stale/grace logic here.
CREATE OR REPLACE FUNCTION public.accept_invitation(digest text)
RETURNS TABLE(organization_id uuid,error_code text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=public.context_user();target uuid;inv record;
BEGIN
 IF digest !~ '^[a-f0-9]{64}$' THEN RETURN QUERY SELECT NULL::uuid,'INVITATION_INVALID'::text;RETURN;END IF;
 SELECT i.organization_id INTO target FROM public.invitations i JOIN public.users u ON u.email=i.email
 WHERE i.token_hash=digest AND i.status='PENDING' AND i.expires_at>clock_timestamp() AND u.id=actor AND u.verified_at IS NOT NULL;
 IF target IS NULL THEN RETURN QUERY SELECT NULL::uuid,'INVITATION_INVALID'::text;RETURN;END IF;
 PERFORM o.id FROM public.organizations o WHERE o.id=target FOR UPDATE;
 SELECT i.* INTO inv FROM public.invitations i JOIN public.users u ON u.email=i.email
 WHERE i.organization_id=target AND i.token_hash=digest AND i.status='PENDING' AND i.expires_at>clock_timestamp()
 AND u.id=actor AND u.verified_at IS NOT NULL;
 IF NOT FOUND OR EXISTS(SELECT 1 FROM public.memberships m WHERE m.organization_id=target AND m.user_id=actor) THEN
   RETURN QUERY SELECT NULL::uuid,'INVITATION_INVALID'::text;RETURN;
 END IF;
 INSERT INTO public.memberships(organization_id,user_id,role) VALUES(target,actor,inv.role);
 UPDATE public.invitations SET status='ACCEPTED' WHERE id=inv.id;
 INSERT INTO public.audit_events(organization_id,actor_type,actor_id,action,resource_type,resource_id)
 VALUES(target,'USER',actor,'invitation.accepted','invitation',inv.id);
 RETURN QUERY SELECT target,NULL::text;
END $$;
ALTER FUNCTION public.accept_invitation(text) OWNER TO p9_bootstrap;
REVOKE ALL ON FUNCTION public.accept_invitation(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.accept_invitation(text) TO p9_tenant;
