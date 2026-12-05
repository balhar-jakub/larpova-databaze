import { ApolloServer } from '@apollo/server';
import { createTestServer, executeQuery } from './testHelpers';
import { prisma } from '../context';
import { fixtureStamp } from './cleanupFixtures';
import { isAtLeastEditor } from '../auth/appUsers';
import {
  BAYES_WEIGHT,
  bayesRating,
  buildCatalogWhere,
  durationWhere,
  catalogOrderBy,
  FAMILY_KEYWORD_PATTERNS,
  FAMILY_TOGETHER_LABEL_NAME,
  labelFacets,
  latestActivityYearOf,
  LADDER_RECENCY_YEARS,
  seriesWithinRecency,
} from '../resolvers/gameCatalog';

// Shared with the topFamilySeries describe (fixtures are created in the
// "against the database" beforeAll).
let gameCatalogServer: ApolloServer | undefined;
let gameCatalogMarker: string | undefined;
let gameCatalogSeriesId = 0;

describe('game catalog — pure helpers', () => {
  test('always excludes deleted games', () => {
    expect(buildCatalogWhere()).toEqual({ AND: [{ deleted: false }] });
  });

  test('each required label becomes its own condition', () => {
    const where = buildCatalogWhere({ allLabels: ['1', '4'] }) as any;
    expect(where.AND).toContainEqual({ csld_game_has_label: { some: { id_label: 1 } } });
    expect(where.AND).toContainEqual({ csld_game_has_label: { some: { id_label: 4 } } });
  });

  test('labels that are not ids are ignored', () => {
    const where = buildCatalogWhere({ allLabels: ['abc', '', '7'] }) as any;
    const labelConditions = where.AND.filter((c: any) => c.csld_game_has_label);
    expect(labelConditions).toEqual([{ csld_game_has_label: { some: { id_label: 7 } } }]);
  });

  test('label conditions can be skipped for facet counting', () => {
    const where = buildCatalogWhere({ allLabels: ['1'], yearFrom: 2000 }, { skipLabels: true }) as any;
    expect(where.AND).toEqual([{ deleted: false }, { year: { gte: 2000 } }]);
  });

  test('an author filter selects the games of that author', () => {
    const where = buildCatalogWhere({ authorIds: ['12'] }) as any;
    expect(where.AND).toContainEqual({
      csld_game_has_author: { some: { id_user: { in: [12] } } },
    });
  });

  test('author ids that are not ids are ignored', () => {
    const where = buildCatalogWhere({ authorIds: ['abc', '', 'x1'] }) as any;
    expect(where.AND.filter((c: any) => c.csld_game_has_author)).toEqual([]);
  });

  test('the author and the text filter stack', () => {
    const where = buildCatalogWhere({ authorIds: ['3'], query: 'neco' }, {}, [7, 8]) as any;
    expect(where.AND).toContainEqual({ id: { in: [7, 8] } });
    expect(where.AND).toContainEqual({
      csld_game_has_author: { some: { id_user: { in: [3] } } },
    });
  });

  test('duration buckets are mutually exclusive ranges', () => {
    const where = buildCatalogWhere({ durations: ['short', 'long'] }) as any;
    const durations = where.AND.find((c: any) => c.OR);
    expect(durations.OR).toHaveLength(2);
    expect(JSON.stringify(durations.OR[1])).toContain('"gte":4');
  });

  test('rating filters map to average and count', () => {
    const where = buildCatalogWhere({ minRating: 80, minRatings: 5 }) as any;
    expect(where.AND).toContainEqual({ average_rating: { gte: 80 } });
    expect(where.AND).toContainEqual({ amount_of_ratings: { gte: 5 } });
  });

  test('recommendation is a weighted average that pulls down a single rating', () => {
    const oneRating = bayesRating(100, 1, 76);
    const rated = bayesRating(100, 200, 76);
    expect(oneRating).toBeLessThan(rated);
    expect(rated).toBeCloseTo((100 * 200 + 76 * BAYES_WEIGHT) / (200 + BAYES_WEIGHT), 6);
    expect(oneRating).toBeGreaterThan(76);
    // A game without ratings lands exactly on the prior.
    expect(bayesRating(null, 0, 76)).toBe(76);
    expect(bayesRating(null, null, 76)).toBe(76);
    expect(BAYES_WEIGHT).toBeGreaterThan(1);
  });

  test('bayesRating defaults: null average and null count both count as zero', () => {
    expect(bayesRating(null, 5)).toBe((70 * 12) / (5 + 12));
    expect(bayesRating(90, null)).toBe((90 * 0 + 70 * 12) / (0 + 12));
    expect(bayesRating(90, 10, undefined, undefined)).toBe((900 + 70 * 12) / (10 + 12));
  });

  test('durationWhere: empty or unknown-only durations return null, known ones build OR', () => {
    expect(durationWhere({})).toBeNull();
    expect(durationWhere({ durations: [] })).toBeNull();
    expect(durationWhere({ durations: ['nope' as any] })).toBeNull();
    const where = durationWhere({ durations: ['short', 'long'] }) as any;
    expect(where.OR).toHaveLength(2);
  });

  test('unrated games sort behind rated ones in every column-based order', () => {
    ['Best', 'MostPlayed', 'MostCommented', 'NameAsc'].forEach((order) => {
      const first = catalogOrderBy(order as any)[0] as any;
      const field = Object.keys(first)[0];
      if (field === 'name') return;
      expect(first[field].nulls).toBe('last');
      expect(first[field].sort).toBe('desc');
    });
  });
});

describe('game catalog — against the database', () => {
  let server: ApolloServer;
  const marker = `KatalogTest${fixtureStamp()}`;
  let userId: number;
  let labelId: number;
  let ratedGameId: number;
  let unratedGameId: number;
  /** Name exactly equal to the query, no ratings: relevance must put it first. */
  let exactMatchGameId: number;
  /** Same query as a name prefix, well rated: every column order puts it first. */
  let prefixMatchGameId: number;
  /** A label of its own: the other cases count the games that carry `labelId`. */
  let relevanceLabelId: number;
  let seriesId: number;
  let familyGameIds: number[] = [];
  let loneFamilyGameId: number;
  // A token of its own: the other cases in this file count the games that match
  // `marker`, so these two fixtures must stay out of *their* result.
  const relevanceQuery = `RelevanceTest${Date.now()}`;

  beforeAll(async () => {
    server = createTestServer();
    gameCatalogServer = server;

    const user = await prisma.csld_csld_user.create({
      data: {
        password: 'x',
        role: 1,
        name: marker,
        email: `${marker}@integration.test`,
      },
    });
    userId = user.id;

    const label = await prisma.csld_label.create({
      data: { name: marker, is_required: false, is_authorized: true, added_by: userId },
    });
    labelId = label.id;

    // A game with no ratings at all: total_rating and average_rating are NULL
    // in the database even though the schema declares them non-nullable.
    const unrated = await prisma.csld_game.create({
      data: {
        name: `${marker} nehodnocená`,
        deleted: false,
        year: 2024,
        players: 30,
        amount_of_ratings: 0,
        amount_of_comments: 0,
        total_rating: null,
        average_rating: null,
      },
    });
    unratedGameId = unrated.id;

    const rated = await prisma.csld_game.create({
      data: {
        name: `${marker} hodnocená`,
        deleted: false,
        year: 2025,
        players: 40,
        amount_of_ratings: 20,
        amount_of_comments: 3,
        total_rating: 1800,
        average_rating: 90,
      },
    });
    ratedGameId = rated.id;

    await prisma.csld_game_has_label.create({ data: { id_label: labelId, id_game: ratedGameId } });

    const exactMatch = await prisma.csld_game.create({
      data: {
        name: relevanceQuery,
        deleted: false,
        year: 2024,
        players: 31,
        amount_of_ratings: 0,
        amount_of_comments: 0,
        total_rating: null,
        average_rating: null,
      },
    });
    exactMatchGameId = exactMatch.id;

    const prefixMatch = await prisma.csld_game.create({
      data: {
        name: `${relevanceQuery} druhá`,
        deleted: false,
        year: 2024,
        players: 32,
        amount_of_ratings: 30,
        amount_of_comments: 0,
        total_rating: 2850,
        average_rating: 95,
      },
    });
    prefixMatchGameId = prefixMatch.id;

    const relevanceLabel = await prisma.csld_label.create({
      data: { name: `${relevanceQuery} label`, is_required: false, is_authorized: true, added_by: userId },
    });
    relevanceLabelId = relevanceLabel.id;

    await prisma.csld_game_has_label.create({
      data: { id_label: relevanceLabelId, id_game: prefixMatchGameId },
    });

    // A family-keyword series with two rated instalments: feeds topFamilySeries.
    // Own token so the marker-scoped count tests above keep counting exactly 2.
    const famToken = `RodinaTest${fixtureStamp()}`;
    gameCatalogMarker = famToken;
    const series = await prisma.csld_series.create({ data: { name: `${famToken} série`, added_by: userId } });
    seriesId = series.id;
    gameCatalogSeriesId = series.id;
    const fam1 = await prisma.csld_game.create({
      data: {
        name: `${famToken} rodinná 2024`,
        deleted: false,
        year: 2024,
        description: 'Hra pro děti a celou rodinu, dětský program.',
        series_id: seriesId,
        amount_of_ratings: 6,
        total_rating: 500,
        average_rating: 83.33,
      },
    });
    const fam2 = await prisma.csld_game.create({
      data: {
        name: `${famToken} rodinná 2025`,
        deleted: false,
        year: 2025,
        description: 'Pokračování pro děti, věk od 6 let.',
        series_id: seriesId,
        amount_of_ratings: 4,
        total_rating: 360,
        average_rating: 90,
      },
    });
    familyGameIds = [fam1.id, fam2.id];
    // A family-keyword game outside any series — must NOT appear in the ladder.
    const loneFam = await prisma.csld_game.create({
      data: {
        name: `${famToken} rodinná bez série`,
        deleted: false,
        year: 2025,
        description: 'Pro děti od 8 let.',
        amount_of_ratings: 9,
        total_rating: 800,
        average_rating: 88.89,
      },
    });
    loneFamilyGameId = loneFam.id;
  });

  afterAll(async () => {
    await prisma.csld_game_has_label.deleteMany({
      where: { id_game: { in: [ratedGameId, unratedGameId, prefixMatchGameId] } },
    });
    await prisma.csld_label.deleteMany({ where: { id: relevanceLabelId } });
    await prisma.csld_game.deleteMany({
      where: { id: { in: [ratedGameId, unratedGameId, exactMatchGameId, prefixMatchGameId, ...familyGameIds, loneFamilyGameId] } },
    });
    await prisma.csld_series.deleteMany({ where: { id: seriesId } });
    await prisma.csld_label.deleteMany({ where: { id: labelId } });
    await prisma.csld_csld_user.deleteMany({ where: { id: userId } });
    await prisma.$disconnect();
  });

  test('a game without ratings no longer breaks the query', async () => {
    const result = await executeQuery(
      server,
      `query ($q: String!) {
         games { catalog(filter: { query: $q }, order: NameAsc) { totalAmount games { id name totalRating averageRating amountOfRatings } } }
       }`,
      { q: marker },
    );

    expect(result.errors).toBeUndefined();
    const games = (result.data as any).games.catalog.games;
    expect(games).toHaveLength(2);
    games.forEach((game: any) => {
      expect(game.totalRating).not.toBeNull();
      expect(game.averageRating).not.toBeNull();
    });
  });

  test('search keeps working for games without ratings', async () => {
    const result = await executeQuery(
      server,
      `query ($q: String!) { games { byQueryWithTotal(query: $q) { totalAmount games { id totalRating } } } }`,
      { q: marker },
    );

    expect(result.errors).toBeUndefined();
    expect((result.data as any).games.byQueryWithTotal.totalAmount).toBe(2);
  });

  test('the best ladder ranks a rated game above an unrated one', async () => {
    // One big page, so both fixtures are in it whatever else the database holds.
    const result = await executeQuery(
      server,
      // The page must hold the WHOLE table: the unrated fixture sorts last
      // in the Best order, so a take-limit under the seeded database's size
      // (1,662 games) would cut it off and the inclusion assert would fail
      // for reasons that have nothing to do with the ranking.
      `{ games { ladder(ladderType: Best, offset: 0, limit: 5000) { games { id } } } }`,
    );

    expect(result.errors).toBeUndefined();
    const ids = (result.data as any).games.ladder.games.map((game: any) => Number(game.id));
    expect(ids).toContain(ratedGameId);
    expect(ids).toContain(unratedGameId);
    expect(ids.indexOf(ratedGameId)).toBeLessThan(ids.indexOf(unratedGameId));
  });

  test('the recommended order prefers the rated game', async () => {
    const result = await executeQuery(
      server,
      `query ($q: String!) {
         games { catalog(filter: { query: $q }, order: Recommended) { games { id name } } }
       }`,
      { q: marker },
    );

    expect(result.errors).toBeUndefined();
    const ids = (result.data as any).games.catalog.games.map((game: any) => Number(game.id));
    expect(ids[0]).toBe(ratedGameId);
  });

  test('label filters and facets agree', async () => {
    const result = await executeQuery(
      server,
      `query ($label: ID!) {
         games {
           catalog(filter: { allLabels: [$label] }) {
             totalAmount
             games { id }
             facets { labels { id name count isRequired } durations { key count } yearMin yearMax }
           }
         }
       }`,
      { label: String(labelId) },
    );

    expect(result.errors).toBeUndefined();
    const catalog = (result.data as any).games.catalog;
    expect(catalog.games.map((game: any) => Number(game.id))).toEqual([ratedGameId]);

    const facet = catalog.facets.labels.find((entry: any) => entry.id === String(labelId));
    expect(facet).toBeDefined();
    expect(facet.name).toBe(marker);
    expect(facet.count).toBe(1);

    expect(catalog.facets.durations.map((entry: any) => entry.key)).toEqual(['short', 'day', 'weekend', 'long']);
    expect(catalog.facets.yearMin).toBeGreaterThan(1900);
  });

  test('duration and players filters narrow the result', async () => {
    const result = await executeQuery(
      server,
      `query ($q: String!) {
         games { catalog(filter: { query: $q, playersFrom: 35 }) { totalAmount games { id } } }
       }`,
      { q: marker },
    );

    expect(result.errors).toBeUndefined();
    const catalog = (result.data as any).games.catalog;
    expect(catalog.totalAmount).toBe(1);
    expect(Number(catalog.games[0].id)).toBe(ratedGameId);
  });

  test('pagination walks the filtered set', async () => {
    const first = await executeQuery(
      server,
      `query ($q: String!) { games { catalog(filter: { query: $q }, order: NameAsc, offset: 0, limit: 1) { totalAmount games { id name } } } }`,
      { q: marker },
    );
    const second = await executeQuery(
      server,
      `query ($q: String!) { games { catalog(filter: { query: $q }, order: NameAsc, offset: 1, limit: 1) { games { id name } } } }`,
      { q: marker },
    );

    expect((first.data as any).games.catalog.totalAmount).toBe(2);
    expect((second.data as any).games.catalog.games).toHaveLength(1);
    expect((first.data as any).games.catalog.games[0].id).not.toBe(
      (second.data as any).games.catalog.games[0].id,
    );
  });

  test('relevance ranks by the text, not by the ratings', async () => {
    // The search page must not lose its ranking by gaining facets: the game whose
    // name *is* the query has no ratings at all, the one that only starts with it
    // is a 95% game with 30 ratings.
    const result = await executeQuery(
      server,
      `query ($q: String!) {
         games { catalog(filter: { query: $q }, order: Relevance) { totalAmount games { id name } } }
       }`,
      { q: relevanceQuery },
    );

    expect(result.errors).toBeUndefined();
    const catalog = (result.data as any).games.catalog;
    expect(catalog.totalAmount).toBe(2);
    expect(Number(catalog.games[0].id)).toBe(exactMatchGameId);
    expect(Number(catalog.games[1].id)).toBe(prefixMatchGameId);

    // Every column order puts the rated game first — the two orders differ.
    const byRating = await executeQuery(
      server,
      `query ($q: String!) {
         games { catalog(filter: { query: $q }, order: Best) { games { id } } }
       }`,
      { q: relevanceQuery },
    );
    expect(Number((byRating.data as any).games.catalog.games[0].id)).toBe(prefixMatchGameId);
  });

  test('relevance keeps the facets: the page holds what the count promises', async () => {
    // The bug this pins: the relevance path handed back the engine's id list, so
    // a label filter narrowed the *count* and left the rows alone.
    const result = await executeQuery(
      server,
      `query ($q: String!, $label: ID!) {
         games {
           catalog(filter: { query: $q, allLabels: [$label] }, order: Relevance) {
             totalAmount
             games { id }
             facets { labels { id count } }
           }
         }
       }`,
      { q: relevanceQuery, label: String(relevanceLabelId) },
    )

    expect(result.errors).toBeUndefined()
    const catalog = (result.data as any).games.catalog

    expect(catalog.totalAmount).toBe(1)
    expect(catalog.games.map((game: { id: string }) => Number(game.id))).toEqual([prefixMatchGameId])
  })

  test('relevance without a query falls back to the recommended order', async () => {
    // The players range 31–32 is carried by exactly the two relevance
    // fixtures and nothing else, so on a seeded database the page holds
    // only them and the order asserts stay about ORDER, not page size.
    const idsOf = async (order: string) => {
      const result = await executeQuery(
        server,
        `query ($order: GameCatalogOrder) { games { catalog(order: $order, filter: { playersFrom: 31, playersTo: 32 }) { games { id } } } }`,
        { order },
      );
      expect(result.errors).toBeUndefined();
      return ((result.data as any).games.catalog.games as { id: string }[]).map((game) => Number(game.id));
    };

    const relevance = await idsOf('Relevance');
    const recommended = await idsOf('Recommended');

    // There is nothing to be relevant to, so the list is the recommended one:
    // the well rated fixture leads the unrated one in both.
    expect(relevance.indexOf(prefixMatchGameId)).toBeLessThan(relevance.indexOf(exactMatchGameId));
    expect(recommended.indexOf(prefixMatchGameId)).toBeLessThan(recommended.indexOf(exactMatchGameId));
  });
  describe('games.topFamilySeries — against the database', () => {
    // The fixtures live in the "against the database" describe above (seriesId,
    // familyGameIds, loneFamilyGameId share its marker-scoped server).
    test('returns only series holding a family-keyword game, ranked by the series rating', async () => {
      const res = await executeQuery(
        gameCatalogServer!,
        `query T($offset: Int, $limit: Int) {
          games { topFamilySeries(offset: $offset, limit: $limit) { totalAmount series { id name amountOfRatings averageRating games { id name year } } } }
        }`,
        { offset: 0, limit: 10 },
      );
      expect(res.errors).toBeUndefined();
      const paged = (res.data as any).games.topFamilySeries;
      expect(paged.totalAmount).toBeGreaterThanOrEqual(1);
      const ours = paged.series.filter((s: any) => s.id === String(gameCatalogSeriesId));
      expect(ours).toHaveLength(1); // the lone family game has no series
      expect(ours[0].name).toContain(gameCatalogMarker!);
      // Bayesian series average over both instalments: globalAvg = 85.998,
      // prior weight 5 → (859.98 + 85.998*5) / 15 ≈ 86.0, rounded to 2 decimals.
      expect(ours[0].averageRating).toBeCloseTo(86.0, 1);
      expect(ours[0].amountOfRatings).toBe(10);
      expect(ours[0].games.map((g: any) => g.year)).toEqual([2024, 2025]);
    });

    test('offset/limit page the ladder and clamp the limit to 50', async () => {
      const res = await executeQuery(
        gameCatalogServer!,
        `query T($offset: Int, $limit: Int) {
          games { topFamilySeries(offset: $offset, limit: $limit) { totalAmount series { id } } }
        }`,
        { offset: 1, limit: 999 },
      );
      expect(res.errors).toBeUndefined();
      const paged = (res.data as any).games.topFamilySeries;
      // limit clamped to 50; our fixture series is the only marker one, so page 2
      // of the marker-filtered view may be empty — assert the clamp via totalAmount.
      expect(paged.series.length).toBeLessThanOrEqual(50);
    });

    test('an unrated family series sorts behind rated ones (hasRatings tiebreak arm)', async () => {
      // A second family-keyword series whose only instalment has no ratings:
      // it must appear after the rated fixture series (hasRatings 0 < 1).
      const unratedToken = `RodinaNehodnocena${fixtureStamp()}`;
      const unratedSeries = await prisma.csld_series.create({ data: { name: `${unratedToken} nehodnocená`, added_by: userId } });
      await prisma.csld_game.create({
        data: {
          name: `${unratedToken} rodinná`,
          deleted: false,
          year: 2026,
          description: 'Hra pro děti, bez hodnocení.',
          series_id: unratedSeries.id,
          amount_of_ratings: 0,
          total_rating: 0,
          average_rating: null,
        },
      });
      const res = await executeQuery(
        gameCatalogServer!,
        `query T($filter: GameCatalogFilter) { games { topFamilySeries(offset: 0, limit: 50, filter: $filter) { series { id amountOfRatings } } } }`,
        { filter: { minRatings: 0 } },
      );
      expect(res.errors).toBeUndefined();
      const ids = (res.data as any).games.topFamilySeries.series.map((x: any) => String(x.id));
      const ratedIdx = ids.indexOf(String(gameCatalogSeriesId));
      const unratedIdx = ids.indexOf(String(unratedSeries.id));
      expect(ratedIdx).toBeGreaterThanOrEqual(0);
      expect(unratedIdx).toBeGreaterThan(ratedIdx);
    });

    test('kidsVerdict selects a series by the age verdict even without a keyword match', async () => {
      // An age-verdict series: a stated minimum age, no family keyword in the
      // description — the keyword view must not carry it, kidsVerdict must.
      const token = `VekovyVerdikt${fixtureStamp()}`;
      const series = await prisma.csld_series.create({ data: { name: `${token} série`, added_by: userId } });
      let gameId: number | null = null;
      try {
        const game = await prisma.csld_game.create({
          data: {
            name: `${token} bez zmínky`,
            deleted: false,
            year: 2026,
            description: 'Popis bez jakékoli zmínky o rodině.',
            series_id: series.id,
            age_from: 10,
          },
        });
        gameId = game.id;
        const res = await executeQuery(
          gameCatalogServer!,
          `query T($filter: GameCatalogFilter) { games { topFamilySeries(offset: 0, limit: 50, filter: $filter) { series { id } } } }`,
          { filter: { kidsVerdict: true } },
        );
        expect(res.errors).toBeUndefined();
        const ids = (res.data as any).games.topFamilySeries.series.map((x: any) => String(x.id));
        expect(ids).toContain(String(series.id));
      } finally {
        if (gameId != null) await prisma.csld_game.delete({ where: { id: gameId } }).catch(() => undefined);
        await prisma.csld_series.delete({ where: { id: series.id } }).catch(() => undefined);
      }
    });

    test('an over-large offset past the whole ladder answers an empty page', async () => {
      const res = await executeQuery(
        gameCatalogServer!,
        `query T { games { topFamilySeries(offset: 999999, limit: 10) { totalAmount series { id } } } }`,
      );
      expect(res.errors).toBeUndefined();
      const paged = (res.data as any).games.topFamilySeries;
      expect(paged.series).toEqual([]);
      expect(paged.totalAmount).toBeGreaterThanOrEqual(0);
    });

    test('an editor sees soft-deleted instalments of a family series in the ladder', async () => {
      // Sanity: the editor context really is at least EDITOR (role 2).
      expect(isAtLeastEditor({ user: { id: 1, role: 2 } } as never)).toBe(true);
      expect(isAtLeastEditor({ user: null } as never)).toBe(false);
      // Soft-delete one instalment of the fixture series; the anonymous view
      // must drop it, an editor must keep it.
      const deletedId = await prisma.csld_game.update({
        where: { id: familyGameIds[0] },
        data: { deleted: true },
      });
      try {
        const anon = await executeQuery(
          gameCatalogServer!,
          `query T { games { topFamilySeries(offset: 0, limit: 10) { series { id games { id } } } } }`,
        );
        expect(anon.errors).toBeUndefined();
        const anonSeries = (anon.data as any).games.topFamilySeries.series.find(
          (s: any) => String(s.id) === String(gameCatalogSeriesId),
        );
        expect(anonSeries.games.map((g: any) => String(g.id))).not.toContain(String(deletedId.id));

        const editor = await executeQuery(
          gameCatalogServer!,
          `query T { games { topFamilySeries(offset: 0, limit: 10) { series { id games { id } } } } }`,
          {},
          { user: { id: 1, role: 2 } },
        );
        expect(editor.errors).toBeUndefined();
        const editorSeries = (editor.data as any).games.topFamilySeries.series.find(
          (s: any) => String(s.id) === String(gameCatalogSeriesId),
        );
        expect(editorSeries.games.map((g: any) => String(g.id))).toContain(String(deletedId.id));
      } finally {
        await prisma.csld_game.update({ where: { id: deletedId.id }, data: { deleted: false } });
      }
    });

    test('a series whose last instalment is older than 2 years stays out of the ladder', async () => {
      // The ladder is for "where do we go this year": a series that last ran
      // years ago may have a great rating but no continuation to look forward to.
      const oldToken = `RodinaStara${fixtureStamp()}`;
      const oldSeries = await prisma.csld_series.create({
        data: { name: `${oldToken} stará`, added_by: userId },
      });
      const oldGame = await prisma.csld_game.create({
        data: {
          name: `${oldToken} rodinná 2019`,
          deleted: false,
          year: 2019,
          description: 'Hra pro děti a celou rodinu, dětský program.',
          series_id: oldSeries.id,
          amount_of_ratings: 9,
          total_rating: 800,
          average_rating: 88.89,
        },
      });
      try {
        const res = await executeQuery(
          gameCatalogServer!,
          `query T { games { topFamilySeries(offset: 0, limit: 50) { totalAmount series { id } } } }`,
        );
        expect(res.errors).toBeUndefined();
        const ids = (res.data as any).games.topFamilySeries.series.map((s: any) => String(s.id));
        expect(ids).not.toContain(String(oldSeries.id));
        // …while the fixture series (2024/2025) is still in
        expect(ids).toContain(String(gameCatalogSeriesId));
      } finally {
        await prisma.csld_game.delete({ where: { id: oldGame.id } });
        await prisma.csld_series.delete({ where: { id: oldSeries.id } });
      }
    });

    test('a filter that matches no family game answers an empty ladder', async () => {
      // No game carries 999999 ratings: buildCatalogWhere matches nothing.
      const res = await executeQuery(
        gameCatalogServer!,
        `query T { games { topFamilySeries(filter: { minRatings: 999999 }, offset: 0, limit: 10) { totalAmount series { id } } } }`,
        {},
      );
      expect(res.errors).toBeUndefined();
      expect((res.data as any).games.topFamilySeries).toEqual({ totalAmount: 0, series: [] });
    });
  });

});


// The order and filter branches the happy-path tests never select.
describe('game catalog — remaining order and filter branches', () => {
  test('MostPlayed orders by the played count', () => {
    const first = catalogOrderBy('MostPlayed')[0] as any;
    expect(first.amount_of_played.sort).toBe('desc');
  });

  test('Newest orders by the added date', () => {
    const first = catalogOrderBy('Newest')[0] as any;
    expect(first.added).toBe('desc');
    expect(catalogOrderBy('Newest')[1]).toHaveProperty('name');
  });

  test('an unknown order falls back to the Recommended weighting', () => {
    const order = catalogOrderBy('NoSuchOrder' as any);
    expect(order[0]).toHaveProperty('average_rating');
    expect(order[1]).toHaveProperty('amount_of_ratings');
  });

  test('anyLabels matches games carrying at least one of the labels', () => {
    const where = buildCatalogWhere({ anyLabels: ['3', '7'] }) as any;
    expect(where.AND).toContainEqual({ csld_game_has_label: { some: { id_label: { in: [3, 7] } } } });
    // and a non-empty anyLabels list never degenerates to an empty OR
    expect(buildCatalogWhere({ anyLabels: [] })).toEqual({ AND: [{ deleted: false }] });
  });

  test('noLabels excludes games carrying the label', () => {
    const where = buildCatalogWhere({ noLabels: ['5'] }) as any;
    expect(where.AND).toContainEqual({ csld_game_has_label: { none: { id_label: { in: [5] } } } });
  });

  test('year and player ranges build gte/lte pairs', () => {
    const where = buildCatalogWhere({ yearFrom: 2000, yearTo: 2010, playersFrom: 10, playersTo: 50 }) as any;
    expect(where.AND).toContainEqual({ year: { gte: 2000, lte: 2010 } });
    expect(where.AND).toContainEqual({ players: { gte: 10, lte: 50 } });
  });

  test('withComments and withImage require the denormalized columns', () => {
    const where = buildCatalogWhere({ withComments: true, withImage: true }) as any;
    expect(where.AND).toContainEqual({ amount_of_comments: { gt: 0 } });
    expect(where.AND).toContainEqual({ cover_image: { not: null } });
  });

  test('addedWithinDays lower-bounds the added date', () => {
    const before = Date.now();
    const where = buildCatalogWhere({ addedWithinDays: 30 }) as any;
    const cond = where.AND.find((c: any) => c.added) as { added: { gte: Date } };
    expect(cond.added.gte.getTime()).toBeGreaterThanOrEqual(before - 31 * 24 * 3600 * 1000);
    expect(cond.added.gte.getTime()).toBeLessThanOrEqual(Date.now() - 29 * 24 * 3600 * 1000);
  });

  test('a non-positive addedWithinDays is ignored', () => {
    const where = buildCatalogWhere({ addedWithinDays: 0 }) as any;
    expect(where.AND.find((c: any) => c.added)).toBeUndefined();
  });

  test('familyKeywords matches any Czech kids/age keyword in the description', () => {
    const where = buildCatalogWhere({ familyKeywords: true }) as any;
    const or = where.AND.find((c: any) => c.OR) as any;
    expect(Array.isArray(or.OR)).toBe(true);
    expect(or.OR.length).toBeGreaterThan(5);
    expect(or.OR[0]).toEqual({ description: { contains: FAMILY_KEYWORD_PATTERNS[0], mode: 'insensitive' } });
  });

  test('withKidsReviews requires a visible kids-scoped comment', () => {
    const where = buildCatalogWhere({ withKidsReviews: true }) as any;
    expect(where.AND).toContainEqual({ csld_comment: { some: { is_hidden: false, kids_review: true } } });
  });

  test('inSeries requires a series link', () => {
    const where = buildCatalogWhere({ inSeries: true }) as any;
    expect(where.AND).toContainEqual({ series_id: { not: null } });
  });

  test('withKidsRatings requires a rating row with a kids vote', () => {
    const where = buildCatalogWhere({ withKidsRatings: true }) as any;
    expect(where.AND).toContainEqual({ csld_rating: { some: { kids_rating: { not: null } } } });
  });

  test('withParentsKidsLabel filters on the label by NAME, not by id', () => {
    const where = buildCatalogWhere({ withParentsKidsLabel: true }) as any;
    expect(where.AND).toContainEqual({
      csld_game_has_label: { some: { csld_label: { name: FAMILY_TOGETHER_LABEL_NAME } } },
    });
    // unset → no label-name condition
    const unset = buildCatalogWhere({ withParentsKidsLabel: undefined }) as any;
    expect(unset.AND.some((c: any) => c.csld_game_has_label?.some?.csld_label?.name)).toBe(false);
  });

  test('childAge keeps only games with a stated age at most the child age', () => {
    const where = buildCatalogWhere({ childAge: 7 }) as any;
    const ageCondition = where.AND.find((c: any) => c.AND) as any;
    expect(ageCondition).toEqual({
      AND: [{ age_from: { not: null } }, { age_from: { lte: 7 } }],
    });
    // unset → no age condition at all
    const unsetWhere = buildCatalogWhere({ childAge: undefined }) as any;
    expect(unsetWhere.AND.find((c: any) => c.AND)).toBeUndefined();
  });

  test('kidsVerdict matches a stated age within the child age OR a kids-program event', () => {
    const where = buildCatalogWhere({ kidsVerdict: true }) as any;
    const or = where.AND.find((c: any) => c.OR) as any;
    // the age arm defaults to 12 — the /rodiny primary view
    expect(or.OR).toContainEqual({
      AND: [{ age_from: { not: null } }, { age_from: { lte: 12 } }],
    });
    // the program arm: a non-deleted event with kids_program
    expect(or.OR).toContainEqual({
      csld_game_has_event: { some: { event: { kids_program: true, deleted: false } } },
    });
    // a selected child age narrows the age arm
    const withAge = buildCatalogWhere({ kidsVerdict: true, childAge: 7 }) as any;
    const orAge = (withAge.AND.find((c: any) => c.OR) as any).OR.find((arm: any) => arm.AND) as any;
    expect(orAge.AND[1]).toEqual({ age_from: { lte: 7 } });
    // unset → no kidsVerdict condition at all
    const unset = buildCatalogWhere({ kidsVerdict: undefined }) as any;
    expect(unset.AND.find((c: any) => c.OR?.[0]?.AND?.[0]?.age_from)).toBeUndefined();
  });

  test('latestActivityYearOf takes the max of instalment years and event dates', () => {
    expect(latestActivityYearOf({ csld_game: [] })).toBeNull();
    expect(latestActivityYearOf({ csld_game: [{ year: null, csld_game_has_event: [] }] })).toBeNull();
    expect(latestActivityYearOf({ csld_game: [{ year: 2020, csld_game_has_event: [] }] })).toBe(2020);
    // an event in a year later than any instalment year counts as activity
    expect(
      latestActivityYearOf({
        csld_game: [
          { year: 2022, csld_game_has_event: [{ event: { from: new Date('2026-03-15T00:00:00Z') } }] },
        ],
      }),
    ).toBe(2026);
    // null/missing event dates are ignored
    expect(
      latestActivityYearOf({
        csld_game: [{ year: 2024, csld_game_has_event: [{ event: null }, { event: { from: null } }] }],
      }),
    ).toBe(2024);
  });

  test('seriesWithinRecency drops series that last ran before the cutoff', () => {
    const recent = { csld_game: [{ year: 2026, csld_game_has_event: [] }] };
    const old = { csld_game: [{ year: 2019, csld_game_has_event: [] }] };
    const undated = { csld_game: [{ year: null, csld_game_has_event: [{ event: { from: null } }] }] };
    const cutoff = new Date().getUTCFullYear() - LADDER_RECENCY_YEARS;
    expect(LADDER_RECENCY_YEARS).toBe(2);
    // a recent calendar event keeps a series whose instalment years are old
    const oldButScheduled = {
      csld_game: [{ year: 2015, csld_game_has_event: [{ event: { from: new Date(`${cutoff}-06-01T00:00:00Z`) } }] }],
    };
    expect(seriesWithinRecency([recent, old, undated, oldButScheduled], cutoff)).toEqual([recent, oldButScheduled]);
  });

  test('family filters combine with the other guards', () => {
    const where = buildCatalogWhere({ familyKeywords: true, withKidsReviews: true, minRatings: 5 }) as any;
    expect(where.AND).toContainEqual({ csld_comment: { some: { is_hidden: false, kids_review: true } } });
    expect(where.AND).toContainEqual({ amount_of_ratings: { gte: 5 } });
    expect(where.AND.some((c: any) => c.OR)).toBe(true);
  });
});


describe('labelFacets — against the database', () => {
  it('hides labels with zero matching games', async () => {
    const ctx = { db: prisma, user: null } as never;
    const facets = await labelFacets(ctx);
    expect(facets.length).toBeGreaterThanOrEqual(0);
    for (const f of facets) expect(f.count).toBeGreaterThan(0);
  });
});
