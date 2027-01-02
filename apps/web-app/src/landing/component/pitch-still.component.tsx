import { useLingui } from '@lingui/react/macro';
import { LocaleEnum, resolveLocale } from '@rondo/contracts';
import Image from 'next/image';

import styles from '../style/pocket-pitch.module.css';

// Each still is the transparent canvas at its chapter stop with tilt centred
export function PitchStill({ step }: { readonly step: number }) {
    const { i18n } = useLingui();
    const phone = step < 2 || step > 4;
    const suffix = phone && resolveLocale(i18n.locale) !== LocaleEnum.UK ? `.${i18n.locale}` : '';
    const image = (
        <Image
            className={styles.still}
            src={`/landing/stage-${step}${suffix}.webp`}
            width={1290}
            height={1001}
            preload={step === 0}
            loading={step <= 1 ? 'eager' : 'lazy'}
            decoding={step === 1 ? 'sync' : 'async'}
            unoptimized
            alt=""
        />
    );
    if (step !== 6) {
        return image;
    }
    return (
        <picture className={styles.still}>
            {/* The portrait camera omits the phone, leaving only the language-neutral pitch */}
            <source media="(max-width: 600px) and (orientation: portrait)" srcSet="/landing/stage-6-portrait.webp" />
            {image}
        </picture>
    );
}
