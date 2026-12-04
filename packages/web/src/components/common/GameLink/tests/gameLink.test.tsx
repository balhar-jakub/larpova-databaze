/**
 * @jest-environment jsdom
 */
/**
 * GameLink renders the game name when the caller passes no children — an empty
 * <a> is invisible and unclickable, which is how the Rodiny cards lost their
 * titles and thumbnails.
 */
import React from 'react'
import { cleanup, render } from '@testing-library/react'
import { jest } from '@jest/globals'

jest.unstable_mockModule('next/link', () => ({
    // legacyBehavior (used by GameLink) passes the anchor as the child and
    // keeps the href on it.
    default: ({ href, children, legacyBehavior }: {
        href: string
        children: React.ReactNode
        legacyBehavior?: boolean
    }) =>
        legacyBehavior && React.isValidElement(children) ? (
            React.cloneElement(children as React.ReactElement<{ href?: string }>, { href })
        ) : (
            <a href={href}>{children}</a>
        ),
}))
jest.unstable_mockModule('src/hooks/useRoutes', () => ({
    useRoutes: () => ({
        gameDetail: (id: string) => ({ href: `/gameDetail?id=${id}`, as: `/larp/hra/cs/${id}` }),
    }),
}))

let GameLink: typeof import('../GameLink')['GameLink']

beforeAll(async () => {
    GameLink = (await import('../GameLink')).GameLink
})

afterEach(() => cleanup())

describe('GameLink', () => {
    it('defaults the link text to the game name when no children are given', () => {
        render(<GameLink game={{ id: '659', name: 'Legie sibiřský příběh' } as never} />)

        const anchor = document.querySelector('a')
        expect(anchor?.textContent).toBe('Legie sibiřský příběh')
        expect(anchor?.getAttribute('href')).toBe('/larp/hra/cs/659')
    })

    it('keeps explicit children as the link contents', () => {
        render(
            <GameLink game={{ id: '659', name: 'Legie sibiřský příběh' } as never}>
                <img alt="obal" src="/game-image/?id=659" />
            </GameLink>,
        )

        expect(document.querySelector('a img')?.getAttribute('alt')).toBe('obal')
    })
})
