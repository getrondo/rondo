'use client';

import { Plural, Trans, useLingui } from '@lingui/react/macro';
import { LocaleEnum, resolveLocale } from '@rondo/contracts';
import * as Effect from 'effect/Effect';
import dynamic from 'next/dynamic';
import { useState } from 'react';

import board from '../../@generic/style/board.module.css';
import styles from '../style/board-demo.module.css';
import page from '../style/landing.module.css';
import { reserveNumber } from '../util/reserve-number.util.ts';

function SampleUnavailable() {
    return (
        <output>
            <Trans>Не вдалося завантажити табло. Онови сторінку, щоб спробувати ще раз.</Trans>
        </output>
    );
}

const SampleMatch = dynamic(
    () =>
        Effect.runPromise(
            Effect.tryPromise({
                try: () => import('./sample-match.component.tsx'),
                catch: () => ({ _tag: 'BoardUnavailable' }) as const
            }).pipe(
                Effect.map(module => module.SampleMatch),
                Effect.orElseSucceed(() => SampleUnavailable)
            )
        ),
    {
        ssr: false,
        loading: () => (
            <output className={styles.loading}>
                <Trans>Відкриваю табло…</Trans>
            </output>
        )
    }
);

function Replay() {
    const { i18n, t } = useLingui();
    const locale = resolveLocale(i18n.locale);
    const replay = locale === LocaleEnum.UK ? '/landing/replay' : `/landing/replay.${locale}`;
    return (
        <div className={styles.review}>
            <h3 id="replay" tabIndex={-1} className={page.eyebrow}>
                <Trans>Повтор · 9 с</Trans>
            </h3>
            <video
                className={styles.replay}
                controls
                playsInline
                muted
                preload="none"
                poster={`${replay}.webp`}
                src={`${replay}.mp4`}
                aria-label={t`Повтор матчу. Сейв, пас №2 і гол №16`}
            >
                <track default={locale === LocaleEnum.UK} kind="captions" srcLang="uk" src="/landing/replay.vtt" label="Українська" />
                <track default={locale === LocaleEnum.EN} kind="captions" srcLang="en" src="/landing/replay.en.vtt" label="English" />
                <track default={locale === LocaleEnum.DE} kind="captions" srcLang="de" src="/landing/replay.de.vtt" label="Deutsch" />
            </video>
            <p>
                <Trans>Помилився? Натисни «Скасувати гол» і запиши його знову.</Trans>
            </p>
            <p>
                <Trans>
                    Якщо команд 4 чи 5 і одна з них веде, табло пропонує наступну в рядку «Далі». Щоб змінити суперника, натисни іншу
                    команду до завершення матчу.
                </Trans>
            </p>
            <p>
                <Trans>
                    Після другого гола однієї команди або 7 хвилин гри заверши матч. Переможець залишається на полі. Для нічиєї 0:0 спершу
                    запусти таймер. У разі нічиєї вирішіть, хто залишить поле.
                </Trans>
            </p>
        </div>
    );
}

export function BoardDemo() {
    const { t } = useLingui();
    const [count, setCount] = useState(3);
    const [round, setRound] = useState(0);
    const number = reserveNumber(count);
    return (
        <section id="demo" className={styles.demo} data-theme="dark">
            <div>
                <span className={page.eyebrow}>
                    <Trans>Демо табло</Trans>{' '}
                    <a className={styles.jump} href="#replay">
                        <Trans>Повтор · 9 с</Trans> <span aria-hidden="true">↓</span>
                    </a>
                </span>
                <h2>
                    <Trans>Запиши гол</Trans>
                </h2>
                <noscript>
                    <Trans>Щоб спробувати табло, увімкни JavaScript.</Trans>
                </noscript>
                <p>
                    <Trans>Торкнися Червоних, вибери №{number} за гол і №2 за пас.</Trans>
                </p>
            </div>
            <div className={[board.board, styles.sample].join(' ')} data-demo-board="">
                <fieldset className={[board.fields, styles.teams].join(' ')} aria-label={t`Кількість команд`}>
                    {[3, 4, 5].map(size => (
                        <button key={size} type="button" aria-pressed={count === size} onClick={() => setCount(size)}>
                            <span>
                                <Plural value={size} few="# команди" other="# команд" />
                            </span>
                        </button>
                    ))}
                </fieldset>
                <SampleMatch key={`${count}-${round}`} count={count} />
                <div className={styles.notice}>
                    <small>
                        <Trans>Демо без публікації. Зміна кількості команд починає нову гру.</Trans>
                    </small>
                    <button className={board.quiet} type="button" onClick={() => setRound(value => value + 1)}>
                        <Trans>Спочатку</Trans>
                    </button>
                </div>
            </div>
            <Replay />
        </section>
    );
}
