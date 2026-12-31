-- Doplnění dat akcí do 60 dnů: cover obrázky + registrační URL (jednorázový skript, mimo deploy).
--
-- Provoz: spuštěno 31. 12. 2026 na produkci (schema public) přes staged SQL na boxu
-- (`bash /tmp/run.sh -v ON_ERROR_STOP=1 -f tento_soubor`), po pg_dumpu; ověřeno GraphQL
-- `eventCalendar` + stránka /kalendar. Re-run je bezpečný: každý příkaz je guardovaný
-- (`cover_image IS NULL` / prázdné `registration_url`) a podruhé dá 0 změn.
--
-- Cover soubory nejsou v gitu: před během byly zapsané do $CSLD_DATA_DIR jako
-- <a>/<b>/<16-hex>.<ext> (konvence generateFilePath v fileService.ts); skript jen
-- vkládá řádky csld_image a propojuje event.cover_image. Zdrojový obrázek je u každého
-- řádku v komentáři (oficiální web / fotogalerie pořadatele).
--
-- Guard: bez všech cílových řádků se nic nestane — chrání proti špatnému schématu
-- (csld_test je starý snapshot s jinými id) i proti změněnému názvu akce.
-- `csld_image_id_seq` je pozadu za max(id) (legacy import psal explicitní id), proto
-- se před vklady dorovná.

\set ON_ERROR_STOP on

BEGIN;

DO $guard$
DECLARE bad int;
BEGIN
  SELECT count(*) INTO bad FROM (VALUES
    (16315, 'XXVIII. Cyklus starého tance A.D. 2026/2027'),
    (16351, 'Highland games Úvaly 2027'),
    (16352, 'Advent z pokladnic starých mistrů na hradě Svojanov'),
    (16467, 'Novoroční vyhrávání s kapelou Benedictus'),
    (16497, 'Novoroční koncert Hradeckého komorního tucteta'),
    (16530, 'Čtverylky – zima 27'),
    (16531, 'Renesance - zima 27'),
    (16493, 'Bojuj jako pouliční rváč, Bartitsu, špinavé triky, veřejný seminář sebeobrany'),
    (16392, 'Tříkrálový ples 2027'),
    (16468, 'Novoroční koncert žesťového kvintetu FIVE BRASS na zámku Duchcov'),
    (16360, 'Kamil Hozák — šerm šavlí a dlouhým mečem (seminář)'),
    (16529, '19. století – zima 27'),
    (16528, 'Nácvik formací 2027'),
    (16270, 'Bratislava by Night: Golden Blood'),
    (16469, 'Novoroční koncert na hradě Švihov'),
    (16487, 'Bojuj jako lapka Kingdom Come: Deliverance, veřejný workshop, tesák a meč, štít, obuch, nůž, hole'),
    (16450, 'Secvičná SUB UTRAQUE a přátel'),
    (16436, '16. Rudolfínský ples'),
    (16517, 'Burns Night Prague 2027'),
    (2816, 'Krystalium: Winter Waltz (mezinárodní)'),
    (2817, 'Ostrov olihní — 6. běh'),
    (16353, 'Zaklínačský ples 2027'),
    (16426, 'Methancity Ples'),
    (15879, 'Frostpunk: The Last Recon (mezinárodní)'),
    (2820, 'Blankspace — mezinárodní běh 5'),
    (16460, 'Zámecký ples 2027 — Děčín'),
    (16490, 'Šermířská burza — Plzeň'),
    (16488, 'Bojuj jako španělský grand, veřejný workshop šermu rapírem a dýkou či pláštěm'),
    (16348, 'TTT 2027 — Tvarůžkův týmový turnaj (HEMA šavle)'),
    (16451, 'Perúnove Hromnice Žilina — Strigôň, Žiarislav, Bytosti, Ramchat'),
    (16499, 'Deloraine v Bratislave, Majestic Music Club, 6.2.2027 - Dryáda Tour 2027'),
    (16500, 'BRAN / Malostranská Beseda'),
    (16501, 'BRAN / Leitnerka'),
    (2818, 'Ostrov olihní — 7. běh'),
    (2804, 'Projekt Alice 2.02'),
    (16502, 'Deloraine v Pardubicích, Žlutý pes, 12.2.2027 - Dryáda TOUR 2027'),
    (16503, 'BRAN / Galerka'),
    (16412, 'Komorní bál na Marjánce 2027'),
    (16424, 'Bal Luster: Noc Serc'),
    (16498, 'Gothic Theatre V. v Žatci'),
    (16504, 'BRAN / Na Věčnosti'),
    (16494, 'Bojuj jako prepper, veřejný seminář sebeobrany improvizovanými zbraněmi, zombie, apokalypsa'),
    (16527, 'Šermířská burza — Olomouc'),
    (16515, 'Galanoc upírů 2027 | hrad Vildštejn'),
    (16505, 'DELORAINE V JIHLAVĚ, Déčko, 20.2.2027 - DRYÁDA TOUR 2027'),
    (16260, 'Together at Last — 9. běh (mezinárodní)'),
    (16431, 'Ples upírů – Soireé de la Décadence')
  ) AS t(id, name)
  WHERE NOT EXISTS (SELECT 1 FROM event e WHERE e.id = t.id AND e.name = t.name);
  IF bad > 0 THEN
    RAISE EXCEPTION 'enrich-event-data-60d: % cílových řádků nesedí na id+název (špatné schéma, nebo změněná data) — nic se nemění', bad;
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
    (2804, '9/5/95c773f9bb812b91.jpg', 'image/jpeg')  -- 
,     (2816, 'b/0/b0e78dd3d1a1e3a2.jpg', 'image/jpeg')  -- https://strapi.larpventure.com/uploads/krsww01_f4e4ab9756.jpg
,     (2817, '4/8/48b2e09fa5be7ca2.webp', 'image/webp')  -- https://ostrovolihni.cz/img/bgs/header.webp
,     (2818, 'd/f/dfae6505989b6b95.webp', 'image/webp')  -- https://ostrovolihni.cz/img/bgs/header.webp
,     (2820, '7/5/75a3e4535dc63fa0.jpg', 'image/jpeg')  -- https://fracturedreality.de/blankspace/images/BlankSpaceMini_2027.jpg
,     (15879, '0/b/0b0538c4cd9eedb2.jpg', 'image/jpeg')  -- https://strapi.larpventure.com/uploads/fbshare_ed53295dab.jpg
,     (16260, '4/b/4bec4e92f7143e0f.png', 'image/png')  -- https://togetheratlastlarp.weebly.com/uploads/1/1/9/2/119215481/together-at-last-banner_orig.png
,     (16270, '9/b/9b2f031c9cc35753.jpg', 'image/jpeg')  -- https://www.kulturavpetrzalke.sk/thumbs/uploads/2027_01/1792405194-8-1000-650-GoldenBlood_web.jpg
,     (16315, 'b/8/b8016b49c714f227.jpg', 'image/jpeg')  -- https://www.sermiri.cz/photos/_akce-fotky/112992.jpg
,     (16348, '8/9/890ad08a207450f1.jpg', 'image/jpeg')  -- https://www.sermiri.cz/photos/_akce-fotky/113649.jpg
,     (16351, '7/7/7789a063fce3f7e2.jpg', 'image/jpeg')  -- https://www.sermiri.cz/photos/_akce-fotky/114110.jpg
,     (16352, 'a/6/a6dae44590afbed9.jpg', 'image/jpeg')  -- https://www.sermiri.cz/photos/_akce-fotky/114111.jpg
,     (16353, 'b/5/b5ec545b46eceb50.webp', 'image/webp')  -- https://conmorhen.cz/media/prod/oznameni.webp
,     (16360, 'e/6/e653dd0fa56c899b.jpg', 'image/jpeg')  -- https://www.sermiri.cz/photos/_akce-fotky/114076.jpg
,     (16392, 'a/b/ab98aca23536d02e.jpg', 'image/jpeg')  -- https://www.sermiri.cz/photos/_akce-fotky/114242.jpg
,     (16412, '1/7/171e0f727ab1d99f.jpg', 'image/jpeg')  -- https://www.sermiri.cz/photos/_akce-fotky/114439.jpg
,     (16424, 'f/5/f5486e60066bc0c0.jpg', 'image/jpeg')  -- https://strapi.balluster.pl/uploads/ogimg4_91287b8b09.jpg
,     (16426, '8/5/8527bf019ece79ba.jpg', 'image/jpeg')  -- https://framerusercontent.com/images/rcGSAjpBVoDk4n49RuEQ6Q7o9I.jpg?width=1920&height=1300
,     (16431, 'd/3/d37aaf7e4053b011.jpg', 'image/jpeg')  -- https://www.smsticket.cz/cdn/events/2026/77355/315-b6be1591a176415cb2d7f50300ba884c.jpg
,     (16436, 'd/9/d964c562c034d343.jpg', 'image/jpeg')  -- https://www.rudolfinskyples.cz/wp-content/uploads/2026/10/260124-039_15.RudolPles_Barka-1.jpg
,     (16450, '1/b/1b28a13762c7262c.jpg', 'image/jpeg')  -- https://www.sermiri.cz/photos/_akce-fotky/114706.jpg
,     (16451, 'd/2/d25eff8e67642b40.jpg', 'image/jpeg')  -- https://www.sermiri.cz/photos/_akce-fotky/114707.jpg
,     (16460, '3/e/3e0570e6e841bb76.jpg', 'image/jpeg')  -- https://www.sermiri.cz/photos/_akce-fotky/114621.jpg
,     (16467, '1/8/181e6c29bdb02f09.jpg', 'image/jpeg')  -- https://www.sermiri.cz/photos/_akce-fotky/114682.jpg
,     (16468, '4/d/4de6c9e8cdce8e1c.jpg', 'image/jpeg')  -- https://www.sermiri.cz/photos/_akce-fotky/114774.jpg
,     (16469, '2/4/24455de68f178665.jpg', 'image/jpeg')  -- https://www.sermiri.cz/photos/_akce-fotky/114813.jpg
,     (16487, 'a/e/ae91abca9aebb98d.jpg', 'image/jpeg')  -- https://www.sermiri.cz/photos/_akce-fotky/114874.jpg
,     (16488, 'd/1/d1112af1c8f43b52.jpg', 'image/jpeg')  -- https://www.sermiri.cz/photos/_akce-fotky/114875.jpg
,     (16490, 'f/8/f8da162f5085d01e.jpg', 'image/jpeg')  -- https://historyexpo.cz/wp-content/uploads/2026/12/plzen-fb-udalost-jaro-27.jpg
,     (16493, 'b/a/ba63c42334565fc8.jpg', 'image/jpeg')  -- https://www.sermiri.cz/photos/_akce-fotky/114873.jpg
,     (16494, '9/8/98f7856603ee7dcc.jpg', 'image/jpeg')  -- https://www.sermiri.cz/photos/_akce-fotky/114877.jpg
,     (16497, '5/8/58da9f316d20071d.jpg', 'image/jpeg')  -- https://www.sermiri.cz/photos/_akce-fotky/114993.jpg
,     (16498, 'c/3/c3bdabdad6af05b2.jpg', 'image/jpeg')  -- https://www.sermiri.cz/photos/_akce-fotky/115049.jpg
,     (16499, 'a/3/a34549c77c0bfcd5.jpg', 'image/jpeg')  -- https://www.sermiri.cz/photos/_akce-fotky/115057.jpg
,     (16500, '8/5/85fdfd58e11ef41e.jpg', 'image/jpeg')  -- https://www.sermiri.cz/photos/_akce-fotky/115050.jpg
,     (16501, 'b/9/b9c912a807029249.jpg', 'image/jpeg')  -- https://www.sermiri.cz/photos/_akce-fotky/115058.jpg
,     (16502, '9/2/92f14528ac26d916.jpg', 'image/jpeg')  -- https://www.sermiri.cz/photos/_akce-fotky/115051.jpg
,     (16503, '1/d/1d6303e20a9a7f18.jpg', 'image/jpeg')  -- https://www.sermiri.cz/photos/_akce-fotky/115052.jpg
,     (16504, '1/7/17f5f12bc4aff2f3.jpg', 'image/jpeg')  -- https://www.sermiri.cz/photos/_akce-fotky/115054.jpg
,     (16505, 'b/3/b32b9b69f113c4ff.jpg', 'image/jpeg')  -- https://www.sermiri.cz/photos/_akce-fotky/115055.jpg
,     (16515, '2/7/27c932afc52b205c.jpg', 'image/jpeg')  -- https://www.sermiri.cz/photos/_akce-fotky/115087.jpg
,     (16517, 'c/4/c4939ddf8df5bd3c.jpg', 'image/jpeg')  -- https://www.sermiri.cz/photos/_akce-fotky/115094.jpg
,     (16527, '2/7/27beae56f2486935.jpg', 'image/jpeg')  -- https://www.sermiri.cz/photos/_akce-fotky/115156.jpg
,     (16528, '0/5/053f2069e26412ae.jpg', 'image/jpeg')  -- https://www.sermiri.cz/photos/_akce-fotky/114978.jpg
,     (16529, 'e/0/e0d7b3fcd1efe6a3.jpg', 'image/jpeg')  -- https://www.sermiri.cz/photos/_akce-fotky/115004.jpg
,     (16530, 'b/9/b96275c47ea3f0ae.jpg', 'image/jpeg')  -- https://www.sermiri.cz/photos/_akce-fotky/115005.jpg
,     (16531, 'a/c/ac5dfea862e5256d.jpg', 'image/jpeg')  -- https://www.sermiri.cz/photos/_akce-fotky/114998.jpg
  ) AS t(event_id, path, contenttype)
  LOOP
    IF EXISTS (SELECT 1 FROM event WHERE id = rec.event_id AND cover_image IS NULL AND deleted IS NOT TRUE) THEN
      INSERT INTO csld_image (path, contenttype) VALUES (rec.path, rec.contenttype) RETURNING id INTO img_id;
      UPDATE event SET cover_image = img_id WHERE id = rec.event_id AND cover_image IS NULL;
      n_img := n_img + 1;
    END IF;
  END LOOP;
  RAISE NOTICE 'enrich-event-data-60d: vloženo % csld_image řádků a propojeno % akcí', n_img, n_img;
END $covers$;

-- Registrační / prodejní odkazy ověřené na stránce pořadatele (stav k 31. 12. 2026):
UPDATE event SET registration_url = 'https://hemasquire.eu/t/ttt-2027', registration_status = 'OPEN' WHERE id = 16348 AND deleted IS NOT TRUE AND (registration_url IS NULL OR registration_url = '');
UPDATE event SET registration_url = 'https://conmorhen.cz/ples/vstupenky.html' WHERE id = 16353 AND deleted IS NOT TRUE AND (registration_url IS NULL OR registration_url = '');
UPDATE event SET registration_url = 'https://www.methancityples.cz/vstupenky', registration_status = 'OPEN' WHERE id = 16426 AND deleted IS NOT TRUE AND (registration_url IS NULL OR registration_url = '');
UPDATE event SET registration_url = 'https://tootoot.fm/sk/events/6ad534a3bb03a65e501fd1de', registration_status = 'OPEN' WHERE id = 16451 AND deleted IS NOT TRUE AND (registration_url IS NULL OR registration_url = '');
UPDATE event SET registration_url = 'https://www.divadlozatec.cz/detail/63526/GOTHIC-THEATRE-vol-5', registration_status = 'OPEN' WHERE id = 16498 AND deleted IS NOT TRUE AND (registration_url IS NULL OR registration_url = '');
UPDATE event SET registration_url = 'https://www.smsticket.cz/vstupenky/79443-deloraine-v-bratislave-dryada-tour-2027-majestic-music-club-bratislava', registration_status = 'OPEN' WHERE id = 16499 AND deleted IS NOT TRUE AND (registration_url IS NULL OR registration_url = '');
UPDATE event SET registration_url = 'https://goout.net/cs/bran-zimni-turne-2027/szygopy/', registration_status = 'OPEN' WHERE id = 16500 AND deleted IS NOT TRUE AND (registration_url IS NULL OR registration_url = '');
UPDATE event SET registration_url = 'https://goout.net/cs/bran/szleuoy/', registration_status = 'OPEN' WHERE id = 16501 AND deleted IS NOT TRUE AND (registration_url IS NULL OR registration_url = '');
UPDATE event SET registration_url = 'https://www.smsticket.cz/vstupenky/79908-deloraine-v-pardubicich-zluty-pes-dryada-tour-2027-music-club-zluty-pes-pardubice', registration_status = 'OPEN' WHERE id = 16502 AND deleted IS NOT TRUE AND (registration_url IS NULL OR registration_url = '');
UPDATE event SET registration_url = 'https://www.klubgalerka.cz/program/bran-hudba-z-bretane/', registration_status = 'OPEN' WHERE id = 16503 AND deleted IS NOT TRUE AND (registration_url IS NULL OR registration_url = '');
UPDATE event SET registration_url = 'https://www.smsticket.cz/vstupenky/79274-bran-klub-na-vecnosti-znojmo', registration_status = 'OPEN' WHERE id = 16504 AND deleted IS NOT TRUE AND (registration_url IS NULL OR registration_url = '');
UPDATE event SET registration_url = 'https://www.smsticket.cz/vstupenky/79905-deloraine-v-jihlave-decko-dryada-tour-2027-d-club-jihlava', registration_status = 'OPEN' WHERE id = 16505 AND deleted IS NOT TRUE AND (registration_url IS NULL OR registration_url = '');
UPDATE event SET registration_url = 'https://vstupenky.vildstejn.cz/galanoc-upiru', registration_status = 'OPEN' WHERE id = 16515 AND deleted IS NOT TRUE AND (registration_url IS NULL OR registration_url = '');
UPDATE event SET registration_url = 'https://skotskehry.bzuco.cloud/cs/tickets/cs/', registration_status = 'OPEN' WHERE id = 16517 AND deleted IS NOT TRUE AND (registration_url IS NULL OR registration_url = '');
UPDATE event SET registration_url = 'https://www.kouzlo-starych-tancu.cz/kontakt/', registration_status = 'OPEN' WHERE id = 16529 AND deleted IS NOT TRUE AND (registration_url IS NULL OR registration_url = '');
UPDATE event SET registration_url = 'https://www.kouzlo-starych-tancu.cz/kontakt/', registration_status = 'OPEN' WHERE id = 16530 AND deleted IS NOT TRUE AND (registration_url IS NULL OR registration_url = '');
UPDATE event SET registration_url = 'https://www.kouzlo-starych-tancu.cz/kontakt/', registration_status = 'OPEN' WHERE id = 16531 AND deleted IS NOT TRUE AND (registration_url IS NULL OR registration_url = '');

COMMIT;

-- Kontrola pro operátora: mezery do 60 dnů před/po (po dokončení nesmí zbýt nic nového
-- kromě akcí bez veřejného registračního odkazu / coveru).
\echo ===AFTER===
select count(*) filter (where cover_image is null) as cover_gap, count(*) filter (where coalesce(nullif(registration_url,''),'') = '') as reg_gap, count(*) as total from event where "to" > now() and deleted is not true and "from" < now() + interval '60 days';
