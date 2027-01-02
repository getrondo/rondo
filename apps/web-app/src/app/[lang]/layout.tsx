import { LocaleEnum } from '@rondo/contracts';

import { landingLanguages } from '../../landing/constant/landing-languages.constant.ts';
import { pageLocale } from '../../landing/util/page-locale.util.ts';
import { setupServerI18n } from '../../landing/util/setup-server-i18n.util.ts';

export const dynamicParams = false;

export const metadata = { metadataBase: new URL(landingLanguages.uk) };

export function generateStaticParams() {
    return Object.values(LocaleEnum)
        .filter(lang => lang !== LocaleEnum.UK)
        .map(lang => ({ lang }));
}

export default async function Layout({ children, params }: LayoutProps<'/[lang]'>) {
    const locale = pageLocale((await params).lang);
    setupServerI18n(locale);
    return (
        <html lang={locale}>
            <body style={{ margin: 0 }}>{children}</body>
        </html>
    );
}
