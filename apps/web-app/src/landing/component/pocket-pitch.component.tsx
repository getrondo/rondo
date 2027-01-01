'use client';

import { isDefined } from '@rnw-community/shared';
import Image from 'next/image';
import { useEffect, useRef } from 'react';

import styles from '../style/pocket-pitch.module.css';

// Foot positions on the 720 × 540 orthographic plate, mirrored through the centre spot
const positions = [
    { x: 274, y: 240 },
    { x: 321, y: 279 },
    { x: 175, y: 270 },
    { x: 270, y: 314 },
    { x: 212, y: 352 }
];

export function PocketPitch({ animationLabel }: { readonly animationLabel: string }) {
    const stage = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const chapters = document.querySelectorAll<HTMLElement>('#match [data-step]');
        const sync = () => {
            const node = stage.current;
            if (!isDefined(node)) {
                return;
            }
            const line =
                window.innerWidth <= 800 ? node.getBoundingClientRect().height + window.innerHeight * 0.24 : window.innerHeight * 0.56;
            let step = '0';
            for (const chapter of chapters) {
                if (chapter.getBoundingClientRect().top <= line) {
                    step = chapter.dataset.step ?? '0';
                }
            }
            if (node.dataset.step !== step) {
                node.dataset.step = step;
            }
        };
        sync();
        window.addEventListener('scroll', sync, { passive: true });
        window.addEventListener('resize', sync);
        return () => {
            window.removeEventListener('scroll', sync);
            window.removeEventListener('resize', sync);
        };
    }, []);
    return (
        <div className={styles.stage} ref={stage}>
            <div className={styles.model} aria-hidden="true">
                <Image src="/landing/pitch.webp" width={1600} height={1200} className={styles.pitch} unoptimized preload alt="" />
                <div className={styles.score}>
                    <span /> : 0
                </div>
                {['red', 'white'].map(team =>
                    positions.map(({ x, y }, index) => {
                        const home = team === 'red';
                        const left = home ? x : 720 - x;
                        const top = home ? y : 620 - y;
                        const row = home ? index - 2 : 2 - index;
                        const offset = {
                            '--dx': `${((home ? 280 : 440) - row * 22 - left) / 0.67}%`,
                            '--dy': `${((home ? 313 : 345) + row * 40 - top) / 0.67}%`
                        };
                        return (
                            <div
                                key={`${team}-${x}`}
                                className={styles.player}
                                data-number={home ? index + 1 : 10 - index}
                                style={{ left: `${left / 7.2}%`, top: `${top / 5.4}%`, ...offset }}
                            >
                                <Image src={`/landing/${team}.webp`} width={192} height={192} unoptimized alt="" />
                            </div>
                        );
                    })
                )}
                <div className={styles.reserve}>11</div>
                <div className={styles.departed}>5</div>
                <div className={styles.ball} />
            </div>
            <label className={styles.pause}>
                <input type="checkbox" defaultChecked /> {animationLabel}
            </label>
        </div>
    );
}
