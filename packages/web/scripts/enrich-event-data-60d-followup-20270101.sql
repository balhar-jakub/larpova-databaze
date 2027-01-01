-- Doplnění dat akcí do 60 dnů — dofollow-up po dávce z 31. 12. 2026 (jednorázový skript, mimo deploy).
--
-- Provoz: spuštěno 1. 1. 2027 na produkci (schema public) přes staged SQL na boxu
-- (`bash /tmp/run.sh -v ON_ERROR_STOP=1 -f tento_soubor`), po pg_dumpu
-- `backups/csld-public-before-event-enrichment-20270101-095058.sql`.
-- Re-run je bezpečný: každý zápis je guardovaný (`cover_image IS NULL` / prázdné
-- `registration_url`) a podruhé dá 0 změn.
--
-- Důvod: první dávka (enrich-event-data-60d.sql, 31. 12. 2026) nechala 1 akci bez coveru
-- (AD Con 2027 — jen FB událost) a denní sweep 1. 1. 2027 přinesl 3 nové akce bez coveru.
-- Tenhle batch doplňuje cover 4 akcím a registrační URL + status OPEN u AD Conu 2027
-- (oficiální přihlašování běží ve 2. vlně do 10. 1. 2027, 3. vlna do 21. 1. 2027).
--
-- Cover soubory nejsou v gitu: před během byly zapsané do $CSLD_DATA_DIR jako
-- <a>/<b>/<16-hex>.<ext> (konvence generateFilePath v fileService.ts); skript jen
-- vkládá řádky csld_image a propojuje event.cover_image. Zdrojový obrázek je u každého
-- řádku v komentáři (oficiální stránka akce pořadatele).
--
-- Guard: bez všech cílových řádků se nic nestane — chrání proti špatnému schématu
-- (csld_test je starý snapshot s jinými id) i proti změněnému názvu akce.

\set ON_ERROR_STOP on

BEGIN;

DO $guard$
DECLARE bad int;
BEGIN
  SELECT count(*) INTO bad FROM (VALUES
    (16533, 'Novoroční koncert Malý princ'),
    (16534, 'Novoroční koncert cimbálových muzik v divadle zámku Valtice'),
    (16535, 'Krojový ples v jízdárně zámku Valtice'),
    (16286, 'AD Con 2027')
  ) AS t(id, name)
  WHERE NOT EXISTS (SELECT 1 FROM event e WHERE e.id = t.id AND e.name = t.name);
  IF bad > 0 THEN
    RAISE EXCEPTION 'enrich-event-data-60d-followup-20270101: % cílových řádků nesedí na id+název (špatné schéma, nebo změněná data) — nic se nemění', bad;
  END IF;
END $guard$;

select setval('csld_image_id_seq', (select max(id) from csld_image), true);

DO $covers$
DECLARE
  rec record;
  img_id int;
  n_img int := 0;
BEGIN
  FOR rec IN SELECT * FROM (VALUES
    (16533, '1/a/1a29dc4fd193763e.jpg', 'image/jpeg')  -- https://www.sermiri.cz/photos/_akce-fotky/115073.jpg
,   (16534, 'e/f/efabb4a3791901e0.jpg', 'image/jpeg')  -- https://www.sermiri.cz/photos/_akce-fotky/115158.jpg
,   (16535, 'b/6/b648eedc03a9b66e.jpg', 'image/jpeg')  -- https://www.sermiri.cz/photos/_akce-fotky/114966.jpg
,   (16286, '7/1/71962a789d53e430.jpg', 'image/jpeg')  -- https://draconica.net/wp-content/uploads/adcon-1024x628.jpg
  ) AS t(event_id, path, contenttype)
  LOOP
    IF EXISTS (SELECT 1 FROM event WHERE id = rec.event_id AND cover_image IS NULL AND deleted IS NOT TRUE) THEN
      INSERT INTO csld_image (path, contenttype) VALUES (rec.path, rec.contenttype) RETURNING id INTO img_id;
      UPDATE event SET cover_image = img_id WHERE id = rec.event_id AND cover_image IS NULL;
      n_img := n_img + 1;
    END IF;
  END LOOP;
  RAISE NOTICE 'enrich-event-data-60d-followup-20270101: vloženo % csld_image řádků a propojeno % akcí', n_img, n_img;
END $covers$;

-- AD Con 2027: oficiální přihlašování (odkaz na Google formulář je na
-- https://adcon27.draconica.net/prihlasovani.html, ověřeno 1. 1. 2027 — 2. vlna do 10. 1.,
-- 3. vlna do 21. 1. 2027; formulář "ADcon Přihlašování" přijímá odpovědi).
UPDATE event
SET registration_url = 'https://docs.google.com/forms/d/e/1FAIpQLSfjmhxdct4_B9322gE8le6XmgPs4Z9alzkwMQzW1LvWQDanwA/viewform',
    registration_status = 'OPEN'
WHERE id = 16286 AND deleted IS NOT TRUE AND (registration_url IS NULL OR registration_url = '');

COMMIT;

-- Kontrola pro operátora: mezery do 60 dnů po dokončení.
\echo ===AFTER===
select count(*) filter (where cover_image is null) as cover_gap, count(*) filter (where coalesce(nullif(registration_url,''),'') = '') as reg_gap, count(*) as total from event where "to" > now() and deleted is not true and "from" < now() + interval '60 days';
