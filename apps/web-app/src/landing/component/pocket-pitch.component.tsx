'use client';

import { Trans, useLingui } from '@lingui/react/macro';

import { usePitch } from '../hook/use-pitch.hook.ts';
import styles from '../style/pocket-pitch.module.css';

export function PocketPitch() {
    const { t } = useLingui();
    const ref = usePitch();
    return (
        <div className={styles.stage}>
            <canvas ref={ref} aria-hidden="true" />
            <output className={styles.warmup} aria-label={t`Розминка… Завантаження анімації`}>
                <Trans>Розминка…</Trans>
            </output>
            <a className={styles.kickoff} href="#match">
                <Trans>Гортай ↓</Trans>
            </a>
            <a className={styles.skip} href="#demo">
                <Trans>До табло ↓</Trans>
            </a>
            <div className={styles.controls}>
                <button type="button" aria-label={t`Нахил пристрою`} hidden>
                    <Trans>Нахил</Trans>
                </button>
                <label className={styles.pause}>
                    <input data-motion="" type="checkbox" defaultChecked /> <Trans>Анімація</Trans>
                </label>
            </div>
        </div>
    );
}
