import { LocaleEnum } from '@rondo/contracts';

import { landingManifest } from '../landing/util/landing-manifest.util.ts';

export default function manifest() {
    return landingManifest(LocaleEnum.UK);
}
