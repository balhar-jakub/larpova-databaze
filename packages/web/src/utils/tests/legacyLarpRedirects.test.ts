import { describe, test, expect } from '@jest/globals'
import { stripName, gameUrl } from '../urls'

const configModule = await import('../../../next.config.mjs')
const nextConfig = configModule.default
const { LEGACY_GAME_SLUG_REDIRECTS } = configModule

describe('legacy /larp/ game redirects in next.config.mjs', () => {
    test('the Slovak-locale game URL redirects permanently to the canonical Czech URL', async () => {
        const redirects = await nextConfig.redirects()
        const entry = redirects.find((r: { source: string }) => r.source === '/larp/:slug/sk/:id(\\d+)')

        expect(entry).toEqual({
            source: '/larp/:slug/sk/:id(\\d+)',
            destination: '/larp/:slug/cs/:id',
            statusCode: 301,
        })
    })

    test('the dead bare-slug link /larp/x-com-nova-krev redirects to the game detail', async () => {
        // The map key must be the slug the app itself generates from the game name.
        expect(stripName('X-COM: Nová krev')).toBe('x-com-nova-krev')
        expect(gameUrl(393, 'X-COM: Nová krev')).toBe('/larp/x-com-nova-krev/cs/393')
        expect(LEGACY_GAME_SLUG_REDIRECTS['x-com-nova-krev']).toBe(393)

        const redirects = await nextConfig.redirects()
        const entry = redirects.find((r: { source: string }) => r.source === '/larp/x-com-nova-krev')

        expect(entry).toEqual({
            source: '/larp/x-com-nova-krev',
            destination: '/larp/x-com-nova-krev/cs/393',
            statusCode: 301,
        })
    })

    test('the game-detail rewrites the redirects land on still exist', async () => {
        const rewrites = await nextConfig.rewrites()

        expect(rewrites).toEqual(expect.arrayContaining([
            { source: '/larp/:slug/cs/:id', destination: '/gameDetail?id=:id' },
            { source: '/larp/:slug/:id(\\d+)', destination: '/gameDetail?id=:id' },
        ]))
    })
})
