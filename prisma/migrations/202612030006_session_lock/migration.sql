-- Runtime cannot enumerate global identities or token digests. A fixed helper
-- locks exactly the session whose already-validated digest is provided.
REVOKE SELECT(id,email,display_name,verified_at,credential_version) ON users FROM p9_tenant;
REVOKE SELECT ON sessions FROM p9_tenant;
GRANT SELECT(credential_version),UPDATE(credential_version) ON users TO p9_policy;
GRANT SELECT,UPDATE(last_seen_at) ON sessions TO p9_policy;

CREATE FUNCTION public.lock_session(digest text)
RETURNS TABLE(user_id uuid,session_id uuid,credential_version integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid;version integer;verified timestamptz;session_record record;
BEGIN
 IF digest !~ '^[a-f0-9]{64}$' THEN RETURN; END IF;
 SELECT s.user_id INTO actor FROM public.sessions s WHERE s.token_hash=digest;
 IF actor IS NULL THEN RETURN; END IF;
 -- All revocations/reset operations lock User before Session, same as here.
 SELECT u.credential_version,u.verified_at INTO version,verified
 FROM public.users u WHERE u.id=actor FOR SHARE;
 IF verified IS NULL THEN RETURN; END IF;
 PERFORM s.id FROM public.sessions s WHERE s.token_hash=digest AND s.user_id=actor FOR SHARE;
 -- New READ COMMITTED statement after any wait, no pre-lock validity snapshot.
 SELECT s.id,s.credential_version INTO session_record FROM public.sessions s
 WHERE s.token_hash=digest AND s.user_id=actor AND s.revoked_at IS NULL
 AND s.idle_expires_at>clock_timestamp() AND s.absolute_expires_at>clock_timestamp()
 AND s.credential_version=version;
 IF NOT FOUND THEN RETURN; END IF;
 RETURN QUERY SELECT actor,session_record.id,version;
END $$;
ALTER FUNCTION public.lock_session(text) OWNER TO p9_policy;
REVOKE ALL ON FUNCTION public.lock_session(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lock_session(text) TO p9_tenant;
