'use client';

import { usePitch } from '../hook/use-pitch.hook.ts';
import styles from '../style/pocket-pitch.module.css';

export function PocketPitch() {
    const ref = usePitch();
    return (
        <div className={styles.stage}>
            <canvas ref={ref} aria-hidden="true" />
            <a className={styles.skip} href="#demo">
                До табло ↓
            </a>
            <div className={styles.controls}>
                <button type="button" aria-label="Нахил пристрою" hidden>
                    Нахил
                </button>
                <label className={styles.pause}>
                    <input data-motion="" type="checkbox" defaultChecked /> Анімація
                </label>
            </div>
        </div>
    );
}
