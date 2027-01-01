'use client';

import * as Effect from 'effect/Effect';
import dynamic from 'next/dynamic';
import { useState } from 'react';

import board from '../../@generic/style/board.module.css';
import styles from '../style/board-demo.module.css';
import page from '../style/landing.module.css';
import { reserveNumber } from '../util/reserve-number.util.ts';

function SampleUnavailable() {
    return <output>Не вдалося завантажити табло. Онови сторінку, щоб спробувати ще раз.</output>;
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
        loading: () => <output className={styles.loading}>Відкриваю табло…</output>
    }
);

export function BoardDemo() {
    const [count, setCount] = useState(3);
    const [round, setRound] = useState(0);
    return (
        <section id="demo" className={styles.demo} data-theme="dark">
            <div>
                <span className={page.eyebrow}>
                    Спробуй табло{' '}
                    <a className={styles.jump} href="#replay">
                        Повтор · 9 с <span aria-hidden="true">↓</span>
                    </a>
                </span>
                <h2>Запиши гол</h2>
                <noscript>Щоб спробувати табло, увімкни JavaScript.</noscript>
                <p>Торкнися Червоних, вибери №{reserveNumber(count)} за гол і №2 за пас.</p>
            </div>
            <div className={[board.board, styles.sample].join(' ')} data-demo-board="">
                <fieldset className={[board.fields, styles.teams].join(' ')} aria-label="Кількість команд">
                    {[3, 4, 5].map(size => (
                        <button key={size} type="button" aria-pressed={count === size} onClick={() => setCount(size)}>
                            <span>
                                {size} {size === 5 ? 'команд' : 'команди'}
                            </span>
                        </button>
                    ))}
                </fieldset>
                <SampleMatch key={`${count}-${round}`} count={count} />
                <div className={styles.notice}>
                    <small>Демо без публікації. Зміна кількості команд починає нову гру.</small>
                    <button className={board.quiet} type="button" onClick={() => setRound(value => value + 1)}>
                        Спочатку
                    </button>
                </div>
            </div>
            <div className={styles.review}>
                <h3 id="replay" tabIndex={-1} className={page.eyebrow}>
                    Повтор · 9 с
                </h3>
                <video
                    className={styles.replay}
                    controls
                    playsInline
                    muted
                    preload="none"
                    poster="/landing/replay.webp"
                    src="/landing/replay.mp4"
                    aria-label="Повтор матчу. Сейв, пас №2 і гол №16"
                >
                    <track default kind="captions" srcLang="uk" src="/landing/replay.vtt" label="Українська" />
                </video>
                <p>Помилився? Натисни «Скасувати гол» і запиши його знову.</p>
                <p>
                    Якщо команд 4 чи 5 і одна з них веде, табло пропонує наступну в рядку «Далі». Щоб змінити суперника, натисни іншу
                    команду до завершення матчу.
                </p>
                <p>
                    Після другого гола однієї команди або 7 хвилин гри заверши матч. Переможець залишається на полі. Для нічиєї 0:0 спершу
                    запусти таймер. У разі нічиєї вирішіть, хто залишить поле.
                </p>
            </div>
        </section>
    );
}
