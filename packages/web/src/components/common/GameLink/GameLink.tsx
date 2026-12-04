import React from 'react'

import { Game } from 'src/graphql/__generated__/typescript-operations'
import Link from 'next/link'
import { useRoutes } from '../../../hooks/useRoutes'

interface Props {
    readonly game: Pick<Game, 'id' | 'name'>
    readonly className?: string
    /** The link text; defaults to the game name. */
    readonly children?: React.ReactNode
}

export const GameLink: React.FC<Props> = ({ game, className, children }) => {
    const routes = useRoutes()
    const route = routes.gameDetail(game.id, game.name ?? '')

    return (
        <Link href={route.as} legacyBehavior>
            {/* Default to the game name: a call site that passes no children would
                otherwise render an empty, invisible and unclickable <a>. */}
            <a className={className}>{children ?? game.name}</a>
        </Link>
    )
}
