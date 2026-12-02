import React, { useContext, useState } from 'react'

import { Game, Rating, User } from 'src/graphql/__generated__/typescript-operations'
import { createUseStyles } from 'react-jss'
import { useTranslation } from 'src/lib/i18n'
import classNames from 'classnames'
import { Maybe } from 'graphql/jsutils/Maybe'
import { Col, Row } from 'react-bootstrap'
import { darkTheme } from '../../theme/darkTheme'
import { bandClassName, GameRatingBox, ratingStyles } from '../common/GameRatingBox/GameRatingBox'
import { IconUser } from '../common/Icons/Icons'
import { getRecommendationForTenPointRating, MIN_NUM_RATINGS, RATING_BANDS, recommendationKey } from '../../utils/ratingUtils'
import { useLoggedInUser } from '../../hooks/useLoggedInUser'
import RatingStateButtons from './RatingStateButtons'
import RatingChoices from './RatingChoices'
import AuthorWarningPanel from './AuthorWarningPanel'
import { InPlaceSignInContext } from '../../context/InPlaceSignInContext/InPlaceSignInContext'

interface Props {
    readonly game: Pick<
        Game,
        'id' | 'averageRating' | 'amountOfRatings' | 'ratingStats' | 'ratingsDisabled' | 'kidsAverageRating' | 'amountOfKidsRatings'
    > & {
        currentUsersRating?: Maybe<Pick<Rating, 'rating' | 'state' | 'kidsRating'>>
        authors: Array<Pick<User, 'id'>>
    }
}

const useStyles = createUseStyles({
    wrapper: {
        color: darkTheme.text,
        fontSize: '0.8rem',
        textAlign: 'center',
    },
    left: {
        display: 'flex',
        flexDirection: 'column',
        padding: '0 10px',
        textAlign: 'center',
    },
    right: {
        padding: '0 10px 25px',
    },
    statsRow: {
        display: 'flex',
        alignItems: 'center',
        marginBottom: 10,
    },
    // Wide enough for the longest label ("Silně nedoporučuji") at 0.7rem.
    statsLabel: {
        width: 112,
        marginRight: 5,
        fontSize: '0.7rem',
        textAlign: 'right',
    },
    statHolder: {
        width: 170,
        height: 20,
        backgroundColor: darkTheme.backgroundControl,
        borderRadius: 4,
    },
    statGauge: {
        height: '100%',
        borderRadius: 4,
        transition: 'width 0.3s ease-in',
    },
    login: {
        textAlign: 'center',
        marginBottom: 20,
    },
    totalPlayed: {
        margin: '20px 0 10px',
    },
    yourRating: {
        marginBottom: 25,
    },
    ratingsDisabled: {
        fontSize: '0.75rem',
        color: darkTheme.text,
    },
    // The separate kids-program aggregate, shown under the game's own box only
    // when somebody has actually rated the kids program.
    kidsBox: {
        marginTop: 12,
        marginBottom: 6,
    },
    kidsBoxTitle: {
        display: 'block',
        fontSize: '0.72rem',
        color: darkTheme.textGreenDark,
        fontWeight: 600,
        marginBottom: 4,
    },
    // The kids-program rating input: the same five levels as the main rating,
    // visually separated so it does not read as a second chance to rate the game.
    kidsRatingBlock: {
        marginTop: 18,
        paddingTop: 14,
        borderTop: `1px solid ${darkTheme.backgroundControl}`,
        textAlign: 'left' as const,
    },
    kidsRatingTitle: {
        display: 'block',
        fontWeight: 600,
        fontSize: '0.8rem',
        marginBottom: 4,
    },
    kidsRatingHint: {
        fontSize: '0.72rem',
        color: darkTheme.text,
        margin: '0 0 8px',
    },
    signInButton: {
        border: 0,
        background: 'transparent',
        color: darkTheme.textGreen,
        padding: '4px 0',

        '&:hover': {
            color: darkTheme.text,
        },
    },
    ...ratingStyles,
})

export const GameRatingPanel = ({
    game: {
        id: gameId,
        averageRating,
        amountOfRatings,
        ratingStats,
        currentUsersRating,
        authors,
        ratingsDisabled,
        kidsAverageRating,
        amountOfKidsRatings,
    },
}: Props) => {
    const classes = useStyles()
    const { t } = useTranslation('common')
    const loggedInUser = useLoggedInUser()
    const [selfRatingDismissed, setSelfRatingDismissed] = useState(false)
    const signInContext = useContext(InPlaceSignInContext)

    const countsByRating = new Map<number, number>()
    ;(ratingStats ?? []).forEach(entry => {
        countsByRating.set(entry.rating, (countsByRating.get(entry.rating) ?? 0) + (entry.count ?? 0))
    })
    const totalRatingsCount = (ratingStats ?? []).reduce((sum, entry) => sum + (entry.count ?? 0), 0)
    const hasEnoughRatings = amountOfRatings >= MIN_NUM_RATINGS

    // The chart shows the five recommendation levels instead of rating points,
    // in the same order as the input below it.
    const recommendationBands = RATING_BANDS.map(band => ({
        recommendation: band.recommendation,
        className: classes[bandClassName[band.recommendation]],
        share:
            hasEnoughRatings && totalRatingsCount > 0
                ? Math.round(
                      (band.readings.reduce((sum, value) => sum + (countsByRating.get(value) ?? 0), 0) * 100) /
                          totalRatingsCount,
                  )
                : 0,
    }))

    const ratingNum = currentUsersRating?.rating ?? 0
    const rating = ratingNum ? t(recommendationKey(getRecommendationForTenPointRating(ratingNum))) : '-'
    const ratingState = currentUsersRating?.state ?? 0
    const kidsRatingNum = currentUsersRating?.kidsRating ?? 0
    const currentUserId = loggedInUser?.id
    const isAuthorWarningShown =
        !!currentUserId && authors.map(({ id }) => id).includes(currentUserId) && !selfRatingDismissed

    return (
        <div className={classes.wrapper}>
            <Row>
                <Col xs={5} className={classes.left}>
                    <GameRatingBox amountOfRatings={amountOfRatings} rating={averageRating} size="big" />
                    <span className={classes.totalPlayed}>
                        <IconUser />
                        &nbsp;&nbsp;
                        {t('GameDetail.totalPlayed', { amountOfRatings })}
                    </span>
                    {loggedInUser && (
                        <span className={classes.yourRating}>{t('GameDetail.yourRating', { rating })}</span>
                    )}
                    {loggedInUser && <RatingStateButtons gameId={gameId} state={ratingState} />}
                    {(amountOfKidsRatings ?? 0) > 0 && (
                        <div className={classes.kidsBox}>
                            <span className={classes.kidsBoxTitle}>{t('GameDetail.kidsProgram')}</span>
                            <GameRatingBox
                                amountOfRatings={amountOfKidsRatings ?? 0}
                                rating={kidsAverageRating}
                                size="small"
                            />
                        </div>
                    )}
                </Col>
                <Col xs={7} className={classes.right}>
                    {recommendationBands.map(band => (
                        <div className={classes.statsRow} key={band.recommendation}>
                            <div className={classes.statsLabel}>{t(recommendationKey(band.recommendation))}</div>
                            <div className={classes.statHolder}>
                                <div
                                    className={classNames(classes.statGauge, band.className)}
                                    style={{ width: `${band.share}%` }}
                                />
                            </div>
                        </div>
                    ))}
                </Col>
            </Row>
            {!loggedInUser && (
                <div className={classes.login}>
                    {t('GameDetail.logInToRateBefore')}
                    <button type="button" onClick={() => signInContext.setValue(true)} className={classes.signInButton}>
                        {t('GameDetail.logInToRateButton')}
                    </button>
                    {t('GameDetail.logInToRateAfter')}
                </div>
            )}
            {currentUserId && ratingsDisabled && (
                <div className={classes.ratingsDisabled}>{t('GameDetail.ratingsDisabled')}</div>
            )}
            {currentUserId && !ratingsDisabled && isAuthorWarningShown && (
                <AuthorWarningPanel onDismiss={() => setSelfRatingDismissed(true)} />
            )}
            {currentUserId && !ratingsDisabled && !isAuthorWarningShown && (
                <>
                    <RatingChoices gameId={gameId} rating={ratingNum} />
                    {/* The children's accompanying program gets its own vote —
                        a parent can rate just the kids program of a big larp
                        (PP, Helmáč…) without judging the whole event. */}
                    <div className={classes.kidsRatingBlock}>
                        <span className={classes.kidsRatingTitle}>{t('GameDetail.kidsRatingTitle')}</span>
                        <p className={classes.kidsRatingHint}>{t('GameDetail.kidsRatingHint')}</p>
                        <RatingChoices gameId={gameId} rating={kidsRatingNum} kids />
                    </div>
                </>
            )}
        </div>
    )
}
