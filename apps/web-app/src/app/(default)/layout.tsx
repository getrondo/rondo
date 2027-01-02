import { landing } from '../../landing/constant/landing.constant.ts';

import type { ReactNode } from 'react';

export const metadata = { metadataBase: new URL(landing.url), title: landing.name, description: 'Football community bot' };

export default function RootLayout({ children }: { readonly children: ReactNode }) {
    return (
        <html lang="uk">
            <body style={{ margin: 0 }}>{children}</body>
        </html>
    );
}
