'use client';

import * as Effect from 'effect/Effect';
import dynamic from 'next/dynamic';
import { useState } from 'react';

import board from '../../@generic/style/board.module.css';
import styles from '../style/board-demo.module.css';
import page from '../style/landing.module.css';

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
                <span className={page.eyebrow}>Спробуй табло</span>
                <h2>Хто грає далі?</h2>
                <noscript>Переможець залишається на полі. Щоб спробувати табло, увімкни JavaScript.</noscript>
                <p>Торкнися Червоних, вибери автора гола й асистента. Помилився? Натисни «Скасувати гол».</p>
                <p>
                    Коли одна команда веде, вибери наступну в рядку «Далі» (якщо команд 4 чи 5). Заверши матч. Переможець залишається на
                    полі.
                </p>
                <p>Для нічиєї 0:0 запусти таймер, заверши матч і вибери, хто залишить поле.</p>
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
        </section>
    );
}
