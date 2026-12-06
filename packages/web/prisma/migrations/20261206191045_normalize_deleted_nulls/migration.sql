-- Hygiene: a NULL `deleted` row is invisible to every Prisma `deleted: false`
-- filter (SQL NULL fails the comparison) while gameById still serves it —
-- csld_game 3104 (Poslední bašta volá o pomoc) silently disappeared from every
-- catalog list this way on the byte-copy test schema.
-- `csld_series` and `event` already default to false and hold no NULLs (checked
-- against production on 2026-12-06); csld_game lacked both the default and the
-- cleanup.

UPDATE csld_game SET deleted = false WHERE deleted IS NULL;

ALTER TABLE csld_game ALTER COLUMN deleted SET DEFAULT false;
