import type { Prisma } from '@prisma/client';
import type { Context } from '../context.js';
import { normalizeGame } from './mappers.js';
import { gameIdsForQuery } from './search.js';
import { normalizeSeries } from './series.js';
import { isAtLeastEditor } from '../auth/appUsers.js';

/** Visible instalments of a series for this viewer (mirrors series.ts). */
function instalmentsWhere(ctx: Context) {
  return isAtLeastEditor(ctx) ? {} : { deleted: false };
}

/**
 * Catalog = the browse surface of the games list (replaces the ladder there).
 *
 * The ladder could only order by one raw column, which made two of its tabs
 * identical and put unrated games at the top of "Best" (PostgreSQL sorts NULLs
 * first for DESC). The catalog adds filters, real facets and an order that
 * cannot be expressed as a single column (a Bayes-weighted recommendation
 * score), so the ranking is stable for games with few ratings.
 */

/**
 * Rating bands shared with the frontend — see src/utils/ratingUtils.ts.
 * 70 is where the frontend starts calling a game "recommended"; the value is
 * also the fallback prior when no rated game exists at all.
 */
export const RECOMMENDED_FROM = 70;

/**
 * Weight of the prior in the recommendation score, in "number of ratings".
 * A game needs roughly this many ratings before its own average dominates the
 * database average, which keeps 1-rating outliers out of the top of the list.
 */
export const BAYES_WEIGHT = 12;

export const DEFAULT_ORDER = 'Recommended';

export type CatalogOrder =
  | 'Recommended'
  | 'Relevance'
  | 'Best'
  | 'MostPlayed'
  | 'Newest'
  | 'MostCommented'
  | 'NameAsc';

export interface CatalogFilter {
  query?: string | null;
  /** Author ids — the "hry od X" link of a search result. */
  authorIds?: (string | number)[] | null;
  allLabels?: (string | number)[] | null;
  anyLabels?: (string | number)[] | null;
  noLabels?: (string | number)[] | null;
  durations?: string[] | null;
  yearFrom?: number | null;
  yearTo?: number | null;
  playersFrom?: number | null;
  playersTo?: number | null;
  minRating?: number | null;
  minRatings?: number | null;
  withComments?: boolean | null;
  withImage?: boolean | null;
  addedWithinDays?: number | null;
  /** Games whose description mentions children/family/age (full-text over `description`). */
  familyKeywords?: boolean | null;
  /** Games with at least one kids-scoped review (`csld_comment.kids_review`). */
  withKidsReviews?: boolean | null;
  /** Games with at least one kids-program rating (`csld_rating.kids_rating`). */
  withKidsRatings?: boolean | null;
  /** Games carrying the "Společná hra rodičů s dětmi" label — parents play
   * together with the kids, not just accompany them. */
  withParentsKidsLabel?: boolean | null;
  /** Games suitable for a child of this age: the stated minimum age is at most
   * this (the family view's "suitable for age X" — the price-slider analogue).
   * Games without a stated age are excluded while the filter is set. */
  childAge?: number | null;
  /** Age-verdict games: a stated minimum age at most the selected child age
   * (12 when no age is chosen — the /rodiny default), or a game whose
   * non-deleted event carries kids_program. The age-driven selection of the
   * /rodiny TOP ladder. */
  kidsVerdict?: boolean | null;
  /** Games belonging to a series (recurring games) — the family view groups by series. */
  inSeries?: boolean | null;
}

export interface CatalogArgs {
  filter?: CatalogFilter | null;
  order?: CatalogOrder | null;
  offset?: number | null;
  limit?: number | null;
}

/**
 * Duration buckets. Games usually carry either `hours` (about a quarter of the
 * database) or `days` (about a third), so the buckets are keyed off whichever
 * is present and stay mutually exclusive: `days` 0/NULL means "single day" and
 * is split by hours, otherwise days decide.
 */
export const DURATION_KEYS = ['short', 'day', 'weekend', 'long'] as const;
export type DurationKey = (typeof DURATION_KEYS)[number];

/**
 * Substrings that mark a game description as child/family-relevant. Matched
 * case-insensitively against `csld_game.description` — the only place the
 * "vhodné pro děti / věkové omezení" information lives today (a name search for
 * "děti" finds only 5 of the 326 games whose description mentions it).
 */
export const FAMILY_KEYWORD_PATTERNS = [
  'dětsk', ' pro děti', 'dítě', 'děti', 'rodinn', 'mladistv',
  ' od ', ' let', 'věk', 'dětský program', 'program pro děti', 'hlídání dětí',
] as const;

/**
 * The label the family view's "Společná hra rodičů s dětmi" chip filters on.
 * The migration (`…add_family_kids_rating_age`) creates it; matching by NAME
 * rather than by a hardcoded id keeps the chip working no matter what
 * autoincrement value the label got in each environment.
 */
export const FAMILY_TOGETHER_LABEL_NAME = 'Společná hra rodičů s dětmi';

const NO_DAYS: Prisma.csld_gameWhereInput = { OR: [{ days: null }, { days: 0 }] };

export const DURATION_WHERE: { [key in DurationKey]: Prisma.csld_gameWhereInput } = {
  short: { AND: [NO_DAYS, { hours: { gte: 1, lte: 8 } }] },
  day: { AND: [NO_DAYS, { hours: { gte: 9, lte: 30 } }] },
  weekend: { days: { gte: 1, lte: 3 } },
  long: { days: { gte: 4 } },
};

/**
 * Columns the game card needs — the ladder only sent labels, so cards had no
 * image. The two author links are there for the search page, whose game rows say
 * *why* a game is in the list (`shoda: autor Jan Novák`) and who wrote it;
 * `normalizeGame` already maps both, and loading them for the ~24 rows of one
 * page costs nothing next to the label join that was already there.
 */
export const GAME_CATALOG_INCLUDE = {
  csld_game_has_label: { include: { csld_label: true } },
  csld_image_csld_game_cover_imageTocsld_image: true,
  csld_game_has_author: { include: { csld_csld_user: true } },
  csld_game_has_group: { include: { csld_csld_group: true } },
};

export const GAME_LIST_INCLUDE = {
  csld_game_has_label: { include: { csld_label: true } },
};

const toIntIds = (values?: (string | number)[] | null): number[] =>
  (values ?? [])
    .map((value) => Number(value))
    .filter((value) => Number.isInteger(value) && value > 0);

const orderByInput = (sort: 'asc' | 'desc'): Prisma.SortOrderInput => ({ sort, nulls: 'last' });

const NAME_ORDER: Prisma.csld_gameOrderByWithRelationInput = { name: orderByInput('asc') };

/**
 * `Recommended` is intentionally missing here: it is ranked in memory (see
 * pageGameIds) because the score is not a column. `Relevance` is missing for the
 * same reason and is handled before this switch — the order of the matched ids
 * *is* the relevance, and without a query there is nothing to be relevant to
 * (pageGameIds falls back to `Recommended`).
 */
export function catalogOrderBy(order: CatalogOrder): Prisma.csld_gameOrderByWithRelationInput[] {
  // Average, not the sum: total_rating rewards games that simply have more
  // ratings, and nulls last keeps unrated games out of the top.
  const bestRated = [
    { average_rating: orderByInput('desc') },
    { amount_of_ratings: orderByInput('desc') },
    NAME_ORDER,
  ];

  switch (order) {
    case 'Best':
      return bestRated;
    case 'MostPlayed':
      // Games people actually marked as played — ordering by amount_of_ratings
      // made this list identical to the best rated one.
      return [{ amount_of_played: orderByInput('desc') }, NAME_ORDER];
    case 'Newest':
      return [{ added: 'desc' }, NAME_ORDER];
    case 'MostCommented':
      return [{ amount_of_comments: orderByInput('desc') }, NAME_ORDER];
    case 'NameAsc':
      return [NAME_ORDER];
    default:
      return bestRated;
  }
}

export interface WhereOptions {
  /** Skip label conditions — facet counts must not be narrowed by their own dimension. */
  skipLabels?: boolean;
  skipDurations?: boolean;
}

/** Label conditions: every allLabels id must be present, anyLabels is an OR,
 * noLabels must be absent. Skipped entirely by facet counting. */
function labelWheres(filter: CatalogFilter): Prisma.csld_gameWhereInput[] {
  const wheres: Prisma.csld_gameWhereInput[] = [];
  toIntIds(filter.allLabels).forEach((id) => {
    wheres.push({ csld_game_has_label: { some: { id_label: id } } });
  });

  const anyLabels = toIntIds(filter.anyLabels);
  if (anyLabels.length) {
    wheres.push({ csld_game_has_label: { some: { id_label: { in: anyLabels } } } });
  }

  const noLabels = toIntIds(filter.noLabels);
  if (noLabels.length) {
    wheres.push({ csld_game_has_label: { none: { id_label: { in: noLabels } } } });
  }
  return wheres;
}

/** Duration-bucket conditions: an OR over the selected buckets' ranges. */
export function durationWhere(filter: CatalogFilter): Prisma.csld_gameWhereInput | null {
  if (!filter.durations?.length) return null;
  const buckets = DURATION_KEYS.filter((key) => filter.durations?.includes(key)).map(
    (key) => DURATION_WHERE[key],
  );
  return buckets.length ? { OR: buckets } : null;
}

/** A nullable-range condition (year, players): gte/lte only when set. */
function rangeWhere(from: number | null | undefined, to: number | null | undefined): { gte?: number; lte?: number } | null {
  if (from == null && to == null) return null;
  const range: Prisma.IntNullableFilter = {};
  if (from != null) range.gte = from;
  if (to != null) range.lte = to;
  return range;
}

/**
 * `queryIds` is the result of the shared search engine for `filter.query`
 * (`gameIdsForQuery`): the text filter cannot be a Prisma condition, because it
 * has to fold diacritics and match word prefixes. Callers resolve it first —
 * asynchronously — and pass the ids in; `null` means "the query is too short to
 * filter on" and it is ignored, which keeps the box usable while typing.
 *
 * Facets are counted with the same where, so the label counts always answer the
 * same question the list does ("kolik her odpovídá filtru").
 */

/** Family-specific catalog guards (kids keywords / kids reviews / series membership),
 * kept out of buildCatalogWhere so the where-builder stays at its registered complexity. */
function familyGuards(filter: CatalogFilter): Prisma.csld_gameWhereInput[] {
  // One row per family flag: [on, guard]. The keyword list is data-shaped (Czech
  // inflections); kept in one place so the count and the filter never drift apart.
  const rows: [boolean | null | undefined, Prisma.csld_gameWhereInput][] = [
    [
      filter.familyKeywords,
      {
        OR: FAMILY_KEYWORD_PATTERNS.map((p) => ({ description: { contains: p, mode: 'insensitive' as const } })),
      },
    ],
    [filter.withKidsReviews, { csld_comment: { some: { is_hidden: false, kids_review: true } } }],
    [filter.withKidsRatings, { csld_rating: { some: { kids_rating: { not: null } } } }],
    [
      filter.withParentsKidsLabel,
      { csld_game_has_label: { some: { csld_label: { name: FAMILY_TOGETHER_LABEL_NAME } } } },
    ],
    // Two ANDed conditions instead of one `{ not: null, lte: x }`: the nullable
    // int filter composes them the same way, but split rows read as exactly
    // what they mean — an age must be stated AND at most the child's age.
    [
      filter.childAge != null,
      {
        AND: [{ age_from: { not: null } }, { age_from: { lte: filter.childAge ?? 0 } }],
      },
    ],
    // The age-verdict guard: either the stated minimum age fits the selected
    // child age (12 when unset — the /rodiny default), or the game runs an
    // event with a kids program (the "adult game with a kids section" verdict,
    // which states no age). Events carry no age data of their own.
    [
      filter.kidsVerdict,
      {
        OR: [
          { AND: [{ age_from: { not: null } }, { age_from: { lte: filter.childAge ?? 12 } }] },
          { csld_game_has_event: { some: { event: { kids_program: true, deleted: false } } } },
        ],
      },
    ],
    [filter.inSeries, { series_id: { not: null } }],
  ];
  return rows.filter(([on]) => on).map(([, guard]) => guard);
}

export function buildCatalogWhere(
  filter: CatalogFilter = {},
  options: WhereOptions = {},
  queryIds?: number[] | null,
): Prisma.csld_gameWhereInput {
  const and: Prisma.csld_gameWhereInput[] = [{ deleted: false }];

  const query = filter.query?.trim();
  const authorIds = toIntIds(filter.authorIds);
  if (authorIds.length) {
    and.push({ csld_game_has_author: { some: { id_user: { in: authorIds } } } });
  }

  if (!options.skipLabels) {
    and.push(...labelWheres(filter));
  }

  if (!options.skipDurations) {
    const duration = durationWhere(filter);
    if (duration) {
      and.push(duration);
    }
  }

  // Scalar range/flag guards as rows: [predicate, guard] — one push per row keeps
  // the builder's cyclomatic complexity flat (gate: max 10 for new code).
  const year = rangeWhere(filter.yearFrom, filter.yearTo);
  const players = rangeWhere(filter.playersFrom, filter.playersTo);
  const rows: [unknown, Prisma.csld_gameWhereInput][] = [
    [query && Array.isArray(queryIds), { id: { in: queryIds ?? [] } }],
    [year, { year: year as NonNullable<typeof year> }],
    [players, { players: players as NonNullable<typeof players> }],
    [filter.minRating != null, { average_rating: { gte: filter.minRating ?? 0 } }],
    [filter.minRatings != null, { amount_of_ratings: { gte: filter.minRatings ?? 0 } }],
    [filter.withComments, { amount_of_comments: { gt: 0 } }],
    [filter.withImage, { cover_image: { not: null } }],
    [
      filter.addedWithinDays != null && filter.addedWithinDays > 0,
      { added: { gte: new Date(Date.now() - (filter.addedWithinDays ?? 0) * 24 * 60 * 60 * 1000) } },
    ],
  ];
  for (const [on, guard] of rows) {
    if (on) and.push(guard);
  }

  and.push(...familyGuards(filter));

  return { AND: and };
}

/** Bayes-weighted average: (sum + prior * weight) / (count + weight). */
export function bayesRating(
  averageRating?: number | null,
  amountOfRatings?: number | null,
  prior = RECOMMENDED_FROM,
  weight = BAYES_WEIGHT,
): number {
  const count = amountOfRatings ?? 0;
  const sum = (averageRating ?? 0) * count;
  return (sum + prior * weight) / (count + weight);
}

/**
 * Upper bound on how many games are ranked in memory for `Recommended`.
 * The whole table is ~1.5k rows; the cap only guards against a runaway filter.
 */
const RECOMMENDED_CANDIDATE_LIMIT = 20000;

async function averageRatingOfRatedGames(ctx: Context): Promise<number> {
  const aggregate = await ctx.db.csld_game.aggregate({
    where: { deleted: false, amount_of_ratings: { gt: 0 }, average_rating: { not: null } },
    _avg: { average_rating: true },
  });
  return aggregate._avg.average_rating ?? RECOMMENDED_FROM;
}

export async function pageGameIds(
  ctx: Context,
  where: Prisma.csld_gameWhereInput,
  order: CatalogOrder,
  offset: number,
  limit: number,
  queryIds?: number[] | null,
): Promise<number[]> {
  // `Relevance` is the search engine's own ranking: `gameIdsForQuery` returns
  // the matched ids best match first (exact title, title start, every word at a
  // word start, substring), so the position in that list *is* the relevance and
  // there is nothing to sort by in the database. The other facets — a label, a
  // year, a rating — are conditions `where` already carries (together with the
  // matched ids), so the page is fetched through them and only its *order* comes
  // from the engine; a list of `queryIds.slice(...)` would quietly ignore every
  // facet and hand back rows the count next to the heading does not include.
  // Without a query to be relevant to — the catalog's text box can be empty —
  // it falls back to `Recommended`.
  if (order === 'Relevance') {
    if (Array.isArray(queryIds)) {
      const rows = await ctx.db.csld_game.findMany({ where, select: { id: true } })
      const position = new Map(queryIds.map((id, index) => [id, index]))

      return rows
        .map((row) => row.id)
        .sort((first, second) => (position.get(first) ?? 0) - (position.get(second) ?? 0))
        .slice(offset, offset + limit);
    }
    return pageGameIds(ctx, where, 'Recommended', offset, limit, null);
  }

  if (order !== 'Recommended') {
    const rows = await ctx.db.csld_game.findMany({
      where,
      orderBy: catalogOrderBy(order),
      skip: offset,
      take: limit,
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }

  const [candidates, prior] = await Promise.all([
    ctx.db.csld_game.findMany({
      where,
      select: { id: true, average_rating: true, amount_of_ratings: true },
      take: RECOMMENDED_CANDIDATE_LIMIT,
    }),
    averageRatingOfRatedGames(ctx),
  ]);

  // A game nobody has rated scores exactly the prior, which would tie it with
  // an average game — and ties fall back to the id, so brand-new games would
  // lead the list. No evidence ranks last instead; "Newest" is where new games
  // belong.
  return candidates
    .map((candidate) => ({
      id: candidate.id,
      hasRatings: (candidate.amount_of_ratings ?? 0) > 0 ? 1 : 0,
      score: bayesRating(candidate.average_rating, candidate.amount_of_ratings, prior),
    }))
    .sort((a, b) => b.hasRatings - a.hasRatings || b.score - a.score || a.id - b.id)
    .slice(offset, offset + limit)
    .map((ranked) => ranked.id);
}

export interface CatalogFacets {
  labels: { id: string; name: string | null; count: number; isRequired: boolean }[];
  durations: { key: string; count: number }[];
  yearMin: number | null;
  yearMax: number | null;
}

export type LabelFacet = CatalogFacets['labels'][number];

/**
 * The label facet block: every authorized label with the number of games the
 * where-clause leaves. Extracted so the homepage tiles and the catalog sidebar
 * cannot drift apart — the homepage calls it with no filter at all.
 */
async function computeLabelFacets(
  ctx: Context,
  labelWhere: Prisma.csld_gameWhereInput,
): Promise<LabelFacet[]> {
  const [labelGroups, labelRows] = await Promise.all([
    ctx.db.csld_game_has_label.groupBy({
      by: ['id_label'],
      where: { csld_game: labelWhere },
      _count: { _all: true },
    }),
    ctx.db.csld_label.findMany({
      where: { OR: [{ is_authorized: true }, { is_required: true }] },
      select: { id: true, name: true, is_required: true },
    }),
  ]);

  const counts = new Map(labelGroups.map((group) => [group.id_label, group._count._all]));

  return labelRows
    .map((label) => ({
      id: String(label.id),
      name: label.name,
      count: counts.get(label.id) ?? 0,
      isRequired: label.is_required ?? false,
    }))
    .sort(
      (a, b) =>
        Number(b.isRequired) - Number(a.isRequired) ||
        b.count - a.count ||
        (a.name ?? '').localeCompare(b.name ?? '', 'cs'),
    );
}

/**
 * Label tiles for the homepage: what the whole catalog holds, unfiltered.
 * The visitor reaches the catalog by clicking one instead of by choosing from a
 * filter panel they have never seen.
 *
 * Labels nobody has used are left out: the catalog's own facet row lists every
 * authorized label (a filter panel has to be able to show "nothing here"), but a
 * tile reading "0" on the first screen only offers a click into an empty list.
 */
export async function labelFacets(ctx: Context): Promise<LabelFacet[]> {
  const labels = await computeLabelFacets(ctx, buildCatalogWhere());
  return labels.filter((label) => label.count > 0);
}


async function buildFacets(
  ctx: Context,
  filter: CatalogFilter,
  queryIds?: number[] | null,
): Promise<CatalogFacets> {
  const labelWhere = buildCatalogWhere(filter, { skipLabels: true }, queryIds);
  const durationWhere = buildCatalogWhere(filter, { skipDurations: true }, queryIds);

  const [labels, yearAggregate, durationCounts] = await Promise.all([
    computeLabelFacets(ctx, labelWhere),
    ctx.db.csld_game.aggregate({ where: labelWhere, _min: { year: true }, _max: { year: true } }),
    Promise.all(
      DURATION_KEYS.map((key) =>
        ctx.db.csld_game.count({ where: { AND: [durationWhere, DURATION_WHERE[key]] } }),
      ),
    ),
  ]);

  return {
    labels,
    durations: DURATION_KEYS.map((key, index) => ({ key, count: durationCounts[index] })),
    yearMin: yearAggregate._min.year ?? null,
    yearMax: yearAggregate._max.year ?? null,
  };
}

export async function catalogResolver(
  _parent: unknown,
  args: CatalogArgs,
  ctx: Context,
) {
  const offset = Math.max(0, args.offset ?? 0);
  const limit = Math.min(Math.max(1, args.limit ?? 24), 100);
  const filter = args.filter ?? {};
  const order = args.order ?? DEFAULT_ORDER;
  // The text filter is resolved by the shared search engine first, so it also
  // covers the authors and folds diacritics; the ids then narrow the where.
  const queryIds = await gameIdsForQuery(ctx, filter.query);
  const where = buildCatalogWhere(filter, {}, queryIds);

  const [totalAmount, ids] = await Promise.all([
    ctx.db.csld_game.count({ where }),
    pageGameIds(ctx, where, order, offset, limit, queryIds),
  ]);

  const [games, facets] = await Promise.all([
    ids.length
      ? ctx.db.csld_game.findMany({ where: { id: { in: ids } }, include: GAME_CATALOG_INCLUDE })
      : Promise.resolve([] as Awaited<ReturnType<typeof ctx.db.csld_game.findMany>>),
    buildFacets(ctx, filter, queryIds),
  ]);

  const byId = new Map(games.map((game) => [game.id, game]));

  return {
    games: ids
      .map((id) => byId.get(id))
      .filter((game): game is NonNullable<typeof game> => Boolean(game))
      .map((game) => normalizeGame(game)),
    totalAmount,
    facets,
  };
}

/**
 * How far back a series may last have run to stay in the TOP ladder. An event
 * that ended years ago most likely has no continuation to look forward to — a
 * parent choosing "where to go this year" cannot use a 4-year-old classic.
 * Game year and calendar events are both "activity": a recent instalment whose
 * year nobody filled in still shows up through its event date.
 */
export const LADDER_RECENCY_YEARS = 2;

/** Latest activity year of one series row: max of instalment years and the
 * years of the instalments' calendar events; null when the series carries
 * no date information at all. */
export function latestActivityYearOf(
  row: {
    csld_game: {
      year: number | null;
      csld_game_has_event: { event: { from: Date | string | null } | null }[];
    }[];
  },
): number | null {
  let latest: number | null = null;
  for (const game of row.csld_game) {
    for (const candidate of [
      game.year,
      ...game.csld_game_has_event.map((link) =>
        link.event?.from ? new Date(link.event.from).getUTCFullYear() : null,
      ),
    ]) {
      if (candidate != null && (latest == null || candidate > latest)) latest = candidate;
    }
  }
  return latest;
}

/** Drop series whose latest activity is older than the cutoff year. Pure, so
 * the recency filter is exercised by a unit test even on the empty CI database
 * (the resolver itself short-circuits on an empty id list). */
export function seriesWithinRecency(
  rows: {
    csld_game: {
      year: number | null;
      csld_game_has_event: { event: { from: Date | string | null } | null }[];
    }[];
  }[],
  cutoffYear: number,
): typeof rows {
  return rows
    .map((r) => ({ row: r, latest: latestActivityYearOf(r) }))
    .filter(({ latest }) => latest != null && latest >= cutoffYear)
    .map(({ row }) => row);
}

/**
 * TOP series for children/families: series that contain at least one game
 * matching the (optional) catalog filter — `familyKeywords` by default — ranked
 * by the series-wide Bayesian average rating (see `normalizeSeries`), rated
 * series first, unrated last. Only series with activity within the last
 * `LADDER_RECENCY_YEARS` years qualify. The /rodiny view's "Žebříček TOP larpů
 * pro děti".
 */
export async function topFamilySeriesResolver(
  _parent: unknown,
  args: { filter?: CatalogFilter | null; offset?: number | null; limit?: number | null },
  ctx: Context,
) {
  const offset = Math.max(0, args.offset ?? 0);
  const limit = Math.min(Math.max(1, args.limit ?? 10), 50);
  const filter: CatalogFilter = { ...(args.filter ?? {}) };
  // `familyKeywords` + `minRatings` are the default family selection, applied
  // only when the caller passes no filter of their own — the age-verdict
  // selection (kidsVerdict) is a family selection in its own right and must
  // not be ANDed with the keyword fulltext.
  if (args.filter == null) {
    filter.familyKeywords = true;
    filter.minRatings = 3;
  }
  const where = buildCatalogWhere(filter, {}, null);
  const cutoffYear = new Date().getUTCFullYear() - LADDER_RECENCY_YEARS;

  const seriesIds = (
    await ctx.db.csld_game.findMany({
      where,
      select: { series_id: true },
      distinct: ['series_id'],
    })
  )
    .map((g) => g.series_id)
    .filter((id): id is number => id != null);

  if (!seriesIds.length) return { totalAmount: 0, series: [] };

  const rows = await ctx.db.csld_series.findMany({
    where: { id: { in: seriesIds }, deleted: false },
    include: {
      csld_game: {
        where: instalmentsWhere(ctx),
        orderBy: [{ year: 'asc' }, { id: 'asc' }],
        include: {
          csld_game_has_label: { include: { csld_label: true } },
          csld_game_has_author: { include: { csld_csld_user: true } },
          csld_game_has_group: { include: { csld_csld_group: true } },
          csld_image_csld_game_cover_imageTocsld_image: true,
          csld_game_has_event: { include: { event: { select: { from: true } } } },
        },
      },
    },
  });

  const series = seriesWithinRecency(rows as never, cutoffYear)
    .map((row) => normalizeSeries(row))
    .filter(Boolean)
    .map((s: any) => ({
      series: s,
      hasRatings: (s.amountOfRatings ?? 0) > 0 ? 1 : 0,
      score: bayesRating(s.averageRating, s.amountOfRatings),
    }))
    .sort((a, b) => b.hasRatings - a.hasRatings || b.score - a.score || a.series.id - b.series.id);

  return {
    totalAmount: series.length,
    series: series.slice(offset, offset + limit).map((s) => s.series),
  };
}
