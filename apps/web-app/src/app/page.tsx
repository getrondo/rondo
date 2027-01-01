import { fontClasses } from '../@generic/constant/font-classes.constant.ts';
import { landing } from '../landing/constant/landing.constant.ts';
import { Landing } from '../landing/screen/landing.screen.tsx';

import type { Viewport } from 'next';

export const metadata = { ...landing.metadata };
export const viewport: Viewport = {
    width: 'device-width',
    initialScale: 1,
    viewportFit: 'cover',
    themeColor: '#211625',
    colorScheme: 'dark'
};

export default function Home() {
    return (
        <div className={fontClasses}>
            <Landing />
            <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: landing.jsonLd }} />
        </div>
    );
}
