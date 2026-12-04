-- Prisma requires an explicit unique for this compound 1:1 reservation relation.
-- organization_id is already the account PK; this does not change cardinality
-- or the deferred organization-aware reservation FK from migration0009.
ALTER TABLE billing_accounts ADD CONSTRAINT billing_accounts_org_checkout_unique
 UNIQUE(organization_id,checkout_operation_id);
