-- Round 2 of the family/kids view (feedback after /rodiny shipped):
-- 1) `age_from` on the game — the minimum age the game is meant for ("7+"),
--    set in the edit form; the family view filters on it like on a price
--    (child age ≥ the game's minimum age).
-- 2) `kids_rating` beside the usual rating on the same csld_rating row — the
--    children's accompanying program is rated separately from the whole game
--    (null = nobody rated the kids program), with its own denormalized
--    aggregates on the game, recalculated by the resolver the same way
--    average_rating / amount_of_ratings are.
-- 3) The "Společná hra rodičů s dětmi" label the family view filters on.
--    Authorized so it shows up in the catalog facets and the edit-form picker.
--    Idempotent, so re-running the migration set cannot duplicate it.
--    FK-safe: csld_label.added_by references csld_csld_user, so the label is
--    created only when a user exists (an empty CI database gets the columns
--    without the label; the /rodiny chip filters by label name, so no games
--    match until an organizer tags one — the same as before the label exists).
ALTER TABLE "csld_game" ADD COLUMN "age_from" INTEGER;
ALTER TABLE "csld_rating" ADD COLUMN "kids_rating" INTEGER;
ALTER TABLE "csld_game" ADD COLUMN "kids_average_rating" DOUBLE PRECISION;
ALTER TABLE "csld_game" ADD COLUMN "amount_of_kids_ratings" INTEGER DEFAULT 0;
INSERT INTO "csld_label" ("name", "is_required", "is_authorized", "added_by")
SELECT 'Společná hra rodičů s dětmi', false, true, (SELECT id FROM "csld_csld_user" ORDER BY id LIMIT 1)
WHERE EXISTS (SELECT 1 FROM "csld_csld_user")
  AND NOT EXISTS (SELECT 1 FROM "csld_label" WHERE "name" = 'Společná hra rodičů s dětmi');
