import { LocaleEnum } from '@rondo/contracts';

import { landingViewport } from '../../landing/constant/landing-viewport.constant.ts';
import { landing } from '../../landing/constant/landing.constant.ts';
import { Landing } from '../../landing/screen/landing.screen.tsx';
import { setupServerI18n } from '../../landing/util/setup-server-i18n.util.ts';

export const metadata = { ...landing.metadata };
export const viewport = { ...landingViewport };

export default function Home() {
    setupServerI18n(LocaleEnum.UK);
    return <Landing />;
}
