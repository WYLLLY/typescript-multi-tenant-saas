-- id is already a primary key; this explicit compound unique is redundant for
-- SQL integrity but required by Prisma's one-to-one composite owner relation.
-- The deferred owner-membership foreign key is intentionally unchanged.
ALTER TABLE organizations ADD CONSTRAINT organizations_id_owner_user_id_key UNIQUE(id,owner_user_id);
