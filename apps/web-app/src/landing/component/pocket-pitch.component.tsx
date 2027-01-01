'use client';

import { usePitch } from '../hook/use-pitch.hook.ts';
import styles from '../style/pocket-pitch.module.css';

export function PocketPitch() {
    const ref = usePitch();
    return (
        <div className={styles.stage}>
            <canvas ref={ref} aria-hidden="true" />
            <div className={styles.controls}>
                <button type="button" hidden>
                    Увімкнути нахил
                </button>
                <label className={styles.pause}>
                    <input data-motion="" type="checkbox" defaultChecked /> Анімація
                </label>
            </div>
        </div>
    );
}
