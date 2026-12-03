-- A malformed context fails closed without attempting an invalid UUID cast.
CREATE OR REPLACE FUNCTION public.context_user() RETURNS uuid
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT CASE WHEN current_setting('app.user_id',true) ~ '^[0-9a-fA-F]{8}-([0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12}$'
 THEN current_setting('app.user_id',true)::uuid ELSE NULL END
$$;
CREATE OR REPLACE FUNCTION public.context_org() RETURNS uuid
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT CASE WHEN current_setting('app.organization_id',true) ~ '^[0-9a-fA-F]{8}-([0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12}$'
 THEN current_setting('app.organization_id',true)::uuid ELSE NULL END
$$;
