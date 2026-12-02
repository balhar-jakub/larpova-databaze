import {
  gameByIdResolver,
  ladderResolver,
  byQueryResolver,
  byQueryWithTotalResolver,
  gamesQueryResolver,
  gamesOfAuthorsResolver,
  commentsPagedResolver,
  currentUsersCommentResolver,
} from './game.js';
import { catalogResolver, topFamilySeriesResolver } from './gameCatalog.js';
import { homepageResolver, lastCommentsPage, allCommentsPage, commentsStats, myHomeToCommentPage, MY_HOME_COMMENTS } from './homepage.js';
import { commentAsText } from './textUtils.js';
import { configResolver } from './config.js';
import {
  userByIdResolver,
  userByEmailResolver,
  loggedInUserResolver,
} from './user.js';
import {
  eventsByQueryResolver,
  usersByQueryResolver,
  usersByQueryWithTotalResolver,
  searchResolver,
} from './search.js';
import { normalizeGame } from './mappers.js';
import { groupByIdResolver, groupsByQueryResolver } from './group.js';
import { eventByIdResolver, eventCalendarResolver, eventCalendarStatsResolver } from './event.js';
import {
  seriesByIdResolver,
  seriesByQueryResolver,
  gameSeriesResolver,
  seriesCommentsResolver,
} from './series.js';
import { statisticsResolver } from './stats.js';
import { yearReviewResolver } from './yearReview.js';
import { authorizedRequiredLabelsResolver, authorizedOptionalLabelsResolver } from './label.js';
import {
  adminResolver,
  adminAllLabelsResolver,
  adminAllUsersResolver,
  adminStatsResolver,
  adminSelfRatedResolver,
} from './admin.js';
import { donationsResolver } from './donations.js';
import { articlesResolver, articleByIdResolver, gameArticlesResolver } from './article.js';
import {
  logInResolver,
  logOutResolver,
  createUserResolver,
  updateLoggedInUserResolver,
  updateLoggedInUserPasswordResolver,
  startRecoverPasswordResolver,
  finishRecoverPasswordResolver,
  startEmailLoginResolver,
} from './userMutation.js';
import {
  rateGameResolver,
  rateGameKidsResolver,
  deleteGameRatingResolver,
  setGamePlayedStateResolver,
  createOrUpdateCommentResolver,
  setCommentVisibleResolver,
  setCommentLikedResolver,
  deleteCommentResolver,
  deleteGameResolver,
  restoreGameResolver,
  createGameResolver,
  updateGameResolver,
  setGameSeriesResolver,
} from './gameMutation.js';
import { createGroupResolver, updateGroupResolver } from './groupMutation.js';
import { gameAllowedActions } from './gamePermissions.js';
import { isLinkedGameAuthor } from './eventPermissions.js';
import {
  createEventResolver,
  updateEventResolver,
  deleteEventResolver,
} from './eventMutation.js';
import {
  updateLabelResolver,
  setLabelRequiredResolver,
  setLabelAuthorizedResolver,
  deleteLabelResolver,
  setUserRoleResolver,
  deleteUserResolver,
} from './adminMutation.js';
import { isAtLeastEditor } from '../auth/appUsers.js';
import type { Context } from '../context.js';

/**
 * `registrationOpen` is derived from the tri-state `registration_status`:
 * true only while the sign-up is live (`OPEN`). Kept as a boolean for the
 * benefit of existing clients (homepage panels, calendar filter, search).
 * (The legacy `registration_open` boolean column was dropped with the
 * migration set — no deployment carries it — so no fallback reads it.)
 */
const registrationOpenResolver = (event: any): boolean =>
  event.registrationOpen ?? event.registration_status === 'OPEN';

export const resolvers: any = {
  Query: {
    config: configResolver,
    homepage: homepageResolver,
    gameById: gameByIdResolver,
    groupById: groupByIdResolver,
    groupsByQuery: groupsByQueryResolver,
    eventById: eventByIdResolver,
    seriesById: seriesByIdResolver,
    seriesByQuery: seriesByQueryResolver,
    seriesComments: seriesCommentsResolver,
    eventCalendar: eventCalendarResolver,
    eventCalendarStats: eventCalendarStatsResolver,
    statistics: statisticsResolver,
    yearReview: yearReviewResolver,
    eventsByQuery: eventsByQueryResolver,
    search: searchResolver,
    userById: userByIdResolver,
    userByEmail: userByEmailResolver,
    usersByQuery: usersByQueryResolver,
    usersByQueryWithTotal: usersByQueryWithTotalResolver,
    loggedInUser: loggedInUserResolver,
    games: gamesQueryResolver,
    authorizedRequiredLabels: authorizedRequiredLabelsResolver,
    authorizedOptionalLabels: authorizedOptionalLabelsResolver,
    admin: adminResolver,
    donations: donationsResolver,
    articles: articlesResolver,
    articleById: articleByIdResolver,
    // The all-comments listing — the page the homepage's „všechny komentáře“
    // link opens. The length/year filters and the pager drive it; the chips'
    // counts come from `commentsStats` and must match what a filter lists.
    allComments: (
      _parent: unknown,
      args: {
        offset?: number;
        limit?: number;
        length?: 'SHORT' | 'MEDIUM' | 'LONG';
        year?: number;
      },
      ctx: Context,
    ) => allCommentsPage(ctx, args),
    commentsStats: (_parent: unknown, _args: unknown, ctx: Context) => commentsStats(ctx),
  },

  GamesQuery: {
    byQuery: byQueryResolver,
    byQueryWithTotal: byQueryWithTotalResolver,
    ladder: ladderResolver,
    catalog: catalogResolver,
    topFamilySeries: topFamilySeriesResolver,
  },

  AdminQuery: {
    allLabels: adminAllLabelsResolver,
    allUsers: adminAllUsersResolver,
    stats: adminStatsResolver,
    selfRated: adminSelfRatedResolver,
  },

  // Type-level field resolvers
  HomepageQuery: {
    // The block ships its own first page; "load more" is the same query with an
    // offset, so it shares the implementation instead of repeating the excludes.
    lastComments: (
      _parent: unknown,
      args: { offset?: number; limit?: number },
      ctx: any,
    ) => lastCommentsPage(ctx, args),
  },

  MyHomepage: {
    // The "finish it" block pages the review backlog the same way the comments
    // block pages its list: the first page ships with `myHome` (computed by
    // `myHomepage`, no extra reads), the rest asks with an offset.
    toComment: (
      parent: { toComment: unknown[] },
      args: { offset?: number; limit?: number },
      ctx: Context,
    ) =>
      args.offset == null && args.limit == null
        ? parent.toComment
        : myHomeToCommentPage(
            ctx,
            Math.max(0, args.offset ?? 0),
            Math.min(Math.max(1, args.limit ?? MY_HOME_COMMENTS), 100),
          ),
  },

  Game: {
    gamesOfAuthors: gamesOfAuthorsResolver,
    articles: gameArticlesResolver,
    series: gameSeriesResolver,
    commentsPaged: commentsPagedResolver,
    currentUsersComment: currentUsersCommentResolver,
    currentUsersRating: (parent: any, _args: unknown, ctx: Context) => {
      if (!ctx.user) return null;
      const ratings = parent.csld_rating ?? [];
      return ratings.find((r: any) => r.user_id === ctx.user!.id) ?? null;
    },
    // Authors may manage the games they wrote, editors and admins any game.
    allowedActions: (parent: any, _args: unknown, ctx: any) => gameAllowedActions(parent, ctx),
  },
  Event: {
    registrationUrl: (event: any) => event.registrationUrl ?? event.registration_url ?? null,
    registrationOpen: registrationOpenResolver,
    registrationStatus: (event: any) => event.registrationStatus ?? event.registration_status ?? null,
    registrationOpensAt: (event: any) =>
      event.registrationOpensAt
        ?? (event.registration_status === 'UPCOMING' && event.registration_opens_at
          ? event.registration_opens_at.toISOString()
          : null),
    // Authors of the games linked to the event may manage it (they may only
    // remove game links, see updateEventResolver), editors and admins any
    // event. Mirrors Game.allowedActions above.
    allowedActions: async (_parent: any, _args: unknown, ctx: any) => {
      if (!ctx.user) return [];
      if (isAtLeastEditor(ctx)) return ['Edit', 'Delete'];
      const eventId = Number((_parent as any).id);
      if (isNaN(eventId)) return [];
      return (await isLinkedGameAuthor(eventId, ctx)) ? ['Edit', 'Delete'] : [];
    },
  },
  // `RecommendedEvent` carries the same raw event row (spread by `mapEventRow`),
  // so it needs the same snake_case fallbacks as `Event` itself.
  RecommendedEvent: {
    registrationUrl: (event: any) => event.registrationUrl ?? event.registration_url ?? null,
    registrationOpen: registrationOpenResolver,
    registrationStatus: (event: any) => event.registrationStatus ?? event.registration_status ?? null,
    registrationOpensAt: (event: any) =>
      event.registrationOpensAt
        ?? (event.registration_status === 'UPCOMING' && event.registration_opens_at
          ? event.registration_opens_at.toISOString()
          : null),
  },
  Label: {
    // Labels are served as raw csld_label rows (a game's labels, the admin list,
    // the authorized catalogues), where the columns are snake_case. Without these
    // resolvers every label answered isRequired/isAuthorized as null, so the edit
    // form's mandatory-labels list came out empty and its validator refused to
    // save any game — the flags are meaningful data, not decoration.
    isRequired: (row: any) => row.isRequired ?? row.is_required ?? null,
    isAuthorized: (row: any) => row.isAuthorized ?? row.is_authorized ?? null,
  },
  User: {
    commentsPaged: async (
      parent: { id: number | string },
      args: { offset: number; limit: number },
      ctx: Context,
    ) => {
      const userId = typeof parent.id === 'string' ? parseInt(parent.id, 10) : parent.id;
      if (!userId || isNaN(userId)) return { comments: [], totalAmount: 0 };
      // A deleted game is invisible to everyone except editors and admins —
      // the legacy CSLD rule (see GameBuilder.build()). A comment on such a
      // game must vanish from the profile with it: its game link would lead to
      // a page that no longer answers. The same query also honours manual
      // moderation: comments hidden on the game detail are hidden here too.
      // Editors and admins see everything, including the deleted games' rows.
      const editorSeesDeleted = isAtLeastEditor(ctx);
      const visibility = editorSeesDeleted
        ? {}
        : { is_hidden: false, csld_game: { deleted: false } };
      const comments = await ctx.db.csld_comment.findMany({
        where: { user_id: userId, ...visibility },
        orderBy: { added: 'desc' },
        skip: args.offset ?? 0,
        take: args.limit ?? 10,
        include: { csld_game: true },
      });
      const total = await ctx.db.csld_comment.count({
        where: { user_id: userId, ...visibility },
      });
      return {
        comments: comments.map((c) => ({
          ...c,
          amountOfUpvotes: c.amount_of_upvotes ?? 0,
          commentAsText: commentAsText(c.comment),
          game: normalizeGame(c.csld_game),
          user: { id: userId, name: (parent as any).name ?? '' },
        })),
        totalAmount: total,
      };
    },

    /**
     * `email` is the account identifier — how you sign in, recover a password
     * and add a game co-author — not public profile data. Handing it to every
     * caller let anyone harvest all ~3200 addresses through `usersByQuery`
     * without signing in. Only the user themselves and staff see it.
     */
    email: (parent: any, _args: unknown, ctx: Context) => {
      if (!parent?.email) return null;
      if (ctx.user && (String(ctx.user.id) === String(parent.id) || isAtLeastEditor(ctx))) {
        return parent.email;
      }
      return null;
    },

    /**
     * `lastLogin` is account activity (when did this account last sign in),
     * not public profile data — the same gate as `email`: only the user
     * themselves and staff may read it. Admin sees it in /admin/users to
     * measure the returning-user rate the audit could not (see the
     * 2026-11-01 site-usage audit).
     */
    lastLogin: (parent: any, _args: unknown, ctx: Context) => {
      if (!parent?.lastLogin) return null;
      if (ctx.user && (String(ctx.user.id) === String(parent.id) || isAtLeastEditor(ctx))) {
        return parent.lastLogin;
      }
      return null;
    },
  },

  // Mutations — stubs for now
  Mutation: {
    user: () => ({}),
    game: () => ({}),
    group: () => ({}),
    event: () => ({}),
    admin: () => ({}),
  },

  UserMutation: {
    logIn: logInResolver,
    logOut: logOutResolver,
    createUser: createUserResolver,
    updateLoggedInUser: updateLoggedInUserResolver,
    updateLoggedInUserPassword: updateLoggedInUserPasswordResolver,
    startRecoverPassword: startRecoverPasswordResolver,
    finishRecoverPassword: finishRecoverPasswordResolver,
    startEmailLogin: startEmailLoginResolver,
  },

  GameMutation: {
    createGame: createGameResolver,
    updateGame: updateGameResolver,
    deleteGame: deleteGameResolver,
    restoreGame: restoreGameResolver,
    setGameSeries: setGameSeriesResolver,
    rateGame: rateGameResolver,
    rateGameKids: rateGameKidsResolver,
    deleteGameRating: deleteGameRatingResolver,
    setGamePlayedState: setGamePlayedStateResolver,
    createOrUpdateComment: createOrUpdateCommentResolver,
    setCommentVisible: setCommentVisibleResolver,
    setCommentLiked: setCommentLikedResolver,
    deleteComment: deleteCommentResolver,
  },

  GroupMutation: {
    createGroup: createGroupResolver,
    updateGroup: updateGroupResolver,
  },

  EventMutation: {
    createEvent: createEventResolver,
    updateEvent: updateEventResolver,
    deleteEvent: deleteEventResolver,
  },

  AdminMutation: {
    updateLabel: updateLabelResolver,
    setLabelRequired: setLabelRequiredResolver,
    setLabelAuthorized: setLabelAuthorizedResolver,
    deleteLabel: deleteLabelResolver,
    setUserRole: setUserRoleResolver,
    deleteUser: deleteUserResolver,
  },
};
