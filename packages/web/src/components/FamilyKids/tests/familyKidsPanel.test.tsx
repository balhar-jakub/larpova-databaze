/**
 * FamilyKidsPanel: renders the family view sections from the mocked Apollo
 * client, toggles the filter chips into the catalog variables, and opens a
 * series drawer with its flat review list.
 */
import React from 'react'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import { jest } from '@jest/globals'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { translate } from 'src/lib/translationLookup'

const cs = JSON.parse(
    readFileSync(
        fileURLToPath(new URL('../../../../public/static/locales/cs/common.json', import.meta.url)),
        'utf8',
    ),
)

type QueryAnswer = { data: Record<string, unknown> }

const queries: Record<string, () => Promise<QueryAnswer>> = {}
// .graphql imports are stubbed to {} in jest, so route by variables instead:
// FamilyGames carries `order`, FamilyEvents carries `kidsProgram`, TopFamilySeries
// carries `filter` without `order`, SeriesComments/FamilySeriesGames carry `seriesId`.
const route = (variables: Record<string, unknown> | undefined): string => {
    const v = variables ?? {}
    if ('seriesId' in v) return 'seriesId'
    if ('kidsProgram' in v) return 'FamilyEvents'
    if ('order' in v) return 'FamilyGames'
    if ('filter' in v) return 'TopFamilySeries'
    return 'unknown'
}
const clientMock = { query: jest.fn((options: { query: unknown; variables?: Record<string, unknown> }) => {
    const name = route(options.variables)
    const answer = queries[name]
    return answer ? answer() : Promise.resolve({ data: {} })
}) }

jest.unstable_mockModule('src/lib/i18n', () => ({
    useTranslation: () => ({
        t: (key: string, options?: Record<string, unknown>) => translate(cs, key, options),
        locale: 'cs',
        ready: true,
    }),
}))
jest.unstable_mockModule('@apollo/client', () => ({
    useApolloClient: () => clientMock,
}))
jest.unstable_mockModule('next/router', () => ({
    useRouter: () => ({ push: () => undefined, replace: () => undefined, pathname: '/rodiny', query: {} }),
}))
jest.unstable_mockModule('next/link', () => ({
    // legacyBehavior (used by GameLink) passes the anchor as the child and
    // keeps the href on it — the real link is the child <a>, not a wrapper.
    default: ({ href, children, legacyBehavior, ...rest }: {
        href: string
        children: React.ReactNode
        legacyBehavior?: boolean
        [k: string]: unknown
    }) =>
        legacyBehavior && React.isValidElement(children) ? (
            React.cloneElement(children as React.ReactElement<{ href?: string }>, { href, ...rest })
        ) : (
            <a href={href} {...rest}>{children}</a>
        ),
}))
jest.unstable_mockModule('next/head', () => ({ default: () => null }))
// Mirrors the real component: a call site without children falls back to the
// game name, so an empty, unclickable title anchor cannot pass the suite.
jest.unstable_mockModule('../../common/GameLink/GameLink', () => ({
    GameLink: ({ game, children }: { game: { id: string; name: string }; children?: React.ReactNode }) => (
        <a href={`/hry/${game.id}`}>{children ?? game.name}</a>
    ),
}))
jest.unstable_mockModule('../../common/UserLink/UserLink', () => ({
    default: ({ userId, children }: { userId: string; children?: React.ReactNode }) => <a href={`/uzivatel/${userId}`}>{children}</a>,
}))
jest.unstable_mockModule('../../common/GameRatingBox/GameRatingBox', () => ({
    GameRatingBox: () => <span data-testid="rating-box" />,
}))

const gamesData: QueryAnswer = {
    data: {
        games: {
            catalog: {
                totalAmount: 1,
                games: [
                    {
                        id: 'g1',
                        name: 'Rodinný larp',
                        year: 2026,
                        averageRating: 85,
                        amountOfRatings: 12,
                        description: '<p>Pro děti.</p>',
                        players: 12,
                        hours: 6,
                        days: null,
                        ageFrom: 7,
                        kidsAverageRating: 80,
                        amountOfKidsRatings: 2,
                        labels: [],
                        authors: [],
                        groups: [],
                        events: [],
                        coverImage: { id: 'img9' },
                        web: null,
                        amountOfComments: 2,
                        series: { id: 's1', name: 'Florie' },
                    },
                ],
            },
        },
    },
}

const eventsData: QueryAnswer = {
    data: {
        eventCalendar: {
            totalAmount: 3,
            events: [
                {
                    id: 'e1',
                    name: 'Dětský tábor',
                    from: '2027-07-01',
                    to: '2027-07-07',
                    loc: 'Les',
                    web: 'https://tabor.test',
                    registrationUrl: 'https://reg.test',
                    registrationOpen: true,
                    registrationStatus: null,
                    registrationOpensAt: null,
                    amountOfPlayers: 20,
                    kidsProgram: true,
                    labels: [],
                    games: [
                        { id: 'g7', name: 'Hra akce', coverImage: { id: 'img1' } },
                    ],
                    coverImage: null,
                },
                {
                    id: 'e2',
                    name: 'Uzavřená akce',
                    from: '2027-08-01',
                    to: '2027-08-02',
                    loc: null,
                    web: null,
                    registrationUrl: null,
                    registrationOpen: false,
                    registrationStatus: 'CLOSED',
                    registrationOpensAt: null,
                    amountOfPlayers: null,
                    kidsProgram: true,
                    labels: [],
                    games: [],
                    coverImage: { id: 'img2' },
                },
                {
                    id: 'e3',
                    name: 'Akce bez přihlášky',
                    from: '2027-09-01',
                    to: '2027-09-02',
                    loc: null,
                    web: null,
                    registrationUrl: null,
                    registrationOpen: false,
                    registrationStatus: null,
                    registrationOpensAt: null,
                    amountOfPlayers: null,
                    kidsProgram: true,
                    labels: [],
                    games: [],
                    coverImage: null,
                },
            ],
        },
    },
}

const topSeriesData: QueryAnswer = {
    data: {
        games: {
            topFamilySeries: {
                totalAmount: 1,
                series: [
                    {
                        id: 's1',
                        name: 'Florie',
                        amountOfGames: 3,
                        amountOfRatings: 10,
                        averageRating: 86,
                        firstYear: 2000,
                        lastYear: 2026,
                        games: [],
                    },
                ],
            },
        },
    },
}

const seriesGamesData: QueryAnswer = {
    data: {
        seriesById: {
            id: 's1',
            name: 'Florie',
            amountOfGames: 1,
            amountOfRatings: 10,
            averageRating: 86,
            firstYear: 2026,
            lastYear: 2026,
            games: [
                {
                    id: 'g9',
                    name: 'Florie 2026',
                    year: 2026,
                    averageRating: 86,
                    amountOfRatings: 10,
                    labels: [],
                    authors: [],
                    groups: [],
                    events: [],
                    coverImage: null,
                    web: null,
                    amountOfComments: 1,
                    series: null,
                    description: null,
                    players: 20,
                    hours: null,
                    days: 3,
                },
            ],
        },
    },
}

const seriesCommentsData: QueryAnswer = {
    data: {
        seriesComments: {
            totalAmount: 1,
            comments: [
                {
                    id: 'c1',
                    comment: '<p>Skvělý dětský program</p>',
                    kidsReview: true,
                    added: '2026-08-01T10:00:00.000Z',
                    game: { id: 'g9', name: 'Florie 2026', year: 2026 },
                    user: { id: 'u1', name: ' Jana ', image: null },
                },
            ],
        },
    },
}

let FamilyKidsPanel: typeof import('../FamilyKidsPanel')['default']

beforeAll(async () => {
    FamilyKidsPanel = (await import('../FamilyKidsPanel')).default
})

beforeEach(() => {
    cleanup()
    clientMock.query.mockClear()
    queries['FamilyGames'] = () => Promise.resolve(gamesData)
    queries['FamilyEvents'] = () => Promise.resolve(eventsData)
    queries['TopFamilySeries'] = () => Promise.resolve(topSeriesData)
    let seriesCalls = 0
    queries['seriesId'] = () => {
        seriesCalls += 1
        // First seriesId call is FamilySeriesGames, the second is SeriesComments.
        return Promise.resolve(seriesCalls % 2 === 1 ? seriesGamesData : seriesCommentsData)
    }
})

describe('FamilyKidsPanel', () => {
    it('renders the family games, events and the TOP ladder from the API answers', async () => {
        render(<FamilyKidsPanel />)
        await new Promise((r) => setTimeout(r, 100))
        expect(await screen.findByText('Rodinný larp')).toBeTruthy()
        // The stated minimum age shows as the "7+" badge; the kids-program
        // aggregate appears on the card once it has any votes.
        expect(screen.getAllByText('7+').length).toBeGreaterThan(0)
        expect(screen.getAllByText('dětský program:', { exact: false }).length).toBeGreaterThan(0)
        // The events panel links to the event detail, the event web and the
        // registration form.
        expect(screen.getAllByText('detail akce »').length).toBeGreaterThan(0)
        expect(screen.getByText('web akce')).toBeTruthy()
        expect(screen.getByText('přihlásit se')).toBeTruthy()
        expect(screen.getByText('Dětský tábor')).toBeTruthy()
        expect(screen.getByText('Florie')).toBeTruthy()
        // The events query asked for kidsProgram events only.
        const eventsCall = clientMock.query.mock.calls.find(
            (c) => (c[0] as { variables?: Record<string, unknown> }).variables?.kidsProgram === true,
        )
        expect(eventsCall).toBeTruthy()
    })

    it('renders game titles as real links and puts the cover thumbnails inside those links', async () => {
        const { container } = render(<FamilyKidsPanel />)
        const title = await screen.findByText('Rodinný larp')
        // The card title must be a visible, clickable anchor to the game detail.
        expect(title.closest('a')?.getAttribute('href')).toBe('/hry/g1')
        // The thumbnail of the game opens the same game detail.
        const gameCover = container.querySelector('img[src="/game-image/?id=g1&imageId=img9"]')
        expect(gameCover?.closest('a')?.getAttribute('href')).toBe('/hry/g1')
        // The event cover (a game's cover shown on the event card) opens the event.
        const eventCover = container.querySelector('img[src="/game-image/?id=g7&imageId=img1"]')
        const eventHref = eventCover?.closest('a')?.getAttribute('href') ?? ''
        expect(eventHref).toContain('/event/')
        expect(eventHref).toContain('e1')
    })

    it('toggles the filter chips into the catalog variables', async () => {
        render(<FamilyKidsPanel />)
        await screen.findByText('Rodinný larp')
        clientMock.query.mockClear()

        fireEvent.click(screen.getByText('S hodnocením dětského programu'))
        await waitFor(() => expect(clientMock.query).toHaveBeenCalled())
        const vars = (clientMock.query.mock.calls.find(
            (c) => 'order' in ((c[0] as { variables?: Record<string, unknown> }).variables ?? {}),
        )![0] as unknown as { variables: { filter: Record<string, unknown> } }).variables.filter
        expect(vars.withKidsRatings).toBe(true)

        fireEvent.click(screen.getByText('S dětskou recenzí (textem)'))
        await waitFor(() => {
            const calls = clientMock.query.mock.calls.filter(
                (c) => 'order' in ((c[0] as { variables?: Record<string, unknown> }).variables ?? {}),
            )
            const last = (calls[calls.length - 1][0] as unknown as { variables: { filter: Record<string, unknown> } }).variables.filter
            expect(last.withKidsReviews).toBe(true)
        })

        // The age filter works like a price: games without a stated minimum age drop out.
        fireEvent.change(screen.getByLabelText('Věk dítěte'), { target: { value: '7' } })
        await waitFor(() => {
            const calls = clientMock.query.mock.calls.filter(
                (c) => 'order' in ((c[0] as { variables?: Record<string, unknown> }).variables ?? {}),
            )
            const last = (calls[calls.length - 1][0] as unknown as { variables: { filter: Record<string, unknown> } }).variables.filter
            expect(last.childAge).toBe(7)
        })

        fireEvent.click(screen.getByText('Malá skupina (do 15 hráčů)'))
        fireEvent.click(screen.getByText('Jeden den'))
        await waitFor(() => {
            const calls = clientMock.query.mock.calls.filter(
                (c) => 'order' in ((c[0] as { variables?: Record<string, unknown> }).variables ?? {}),
            )
            const last = (calls[calls.length - 1][0] as unknown as { variables: { filter: Record<string, unknown> } }).variables.filter
            expect(last.playersTo).toBe(15)
            expect(last.durations).toEqual(['short', 'day'])
        })
    })

    it('defaults to the under-12 age verdict list: childAge 12 with no keyword filter', async () => {
        render(<FamilyKidsPanel />)
        await screen.findByText('Rodinný larp')
        const filterOf = (call: unknown[]) =>
            ((call[0] as { variables?: { filter?: Record<string, unknown> } }).variables ?? {}).filter ?? {}
        const familyCalls = clientMock.query.mock.calls.filter(
            (c) => 'order' in ((c[0] as { variables?: Record<string, unknown> }).variables ?? {}),
        )
        const first = filterOf(familyCalls[0])
        expect(first.childAge).toBe(12)
        expect(first.familyKeywords).toBeUndefined()
        // The TOP ladder runs the verdict filter by default too — series with a
        // game verified for kids (stated age or kids-program event).
        const topCall = clientMock.query.mock.calls.find((c) => {
            const v = (c[0] as { variables?: Record<string, unknown> }).variables ?? {}
            return 'filter' in v && !('order' in v) && !('kidsProgram' in v) && !('seriesId' in v)
        })
        expect(topCall).toBeTruthy()
        expect((topCall![0] as unknown as { variables: { filter: Record<string, unknown> } }).variables.filter).toEqual({
            kidsVerdict: true,
        })
    })

    it('applies the keyword chip only in the any-age view', async () => {
        render(<FamilyKidsPanel />)
        await screen.findByText('Rodinný larp')
        clientMock.query.mockClear()
        fireEvent.change(screen.getByLabelText('Věk dítěte'), { target: { value: '' } })
        await waitFor(() => {
            const calls = clientMock.query.mock.calls.filter(
                (c) => 'order' in ((c[0] as { variables?: Record<string, unknown> }).variables ?? {}),
            )
            const last = (calls[calls.length - 1][0] as unknown as { variables: { filter: Record<string, unknown> } }).variables.filter
            expect(last.familyKeywords).toBe(true)
        })
        // the ladder follows the same logic — keyword view in the any-age state
        const topCalls = clientMock.query.mock.calls.filter((c) => {
            const v = (c[0] as { variables?: Record<string, unknown> }).variables ?? {}
            return 'filter' in v && !('order' in v) && !('kidsProgram' in v) && !('seriesId' in v)
        })
        const topLast = (topCalls[topCalls.length - 1][0] as unknown as { variables: { filter: Record<string, unknown> } }).variables.filter
        expect(topLast.familyKeywords).toBe(true)
        expect(topLast.kidsVerdict).toBeUndefined()
        expect(topLast.minRatings).toBe(3)
    })

    it('a failed games query still settles the loading state', async () => {
        queries['FamilyGames'] = () => Promise.reject(new Error('boom'))
        render(<FamilyKidsPanel />)
        await waitFor(() => expect(screen.queryByText('Načítám…')).toBeNull())
    })

    it('opens a series drawer with the flat review list tagged by year and kids flag', async () => {
        render(<FamilyKidsPanel />)
        const top = await screen.findByText('Florie')
        fireEvent.click(top.parentElement?.parentElement ?? top) // .topName -> .topBody -> .topRow
        expect((await screen.findAllByText('Florie 2026')).length).toBeGreaterThan(0)
        expect(screen.getAllByText(/2026/).length).toBeGreaterThan(0)
        await waitFor(() => expect(screen.getByText('Skvělý dětský program', { exact: false })).toBeTruthy())
    })
})
