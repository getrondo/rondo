import { landingViewport } from '../../landing/constant/landing-viewport.constant.ts';
import { Landing } from '../../landing/screen/landing.screen.tsx';
import { landingContent } from '../../landing/util/landing-content.util.ts';
import { pageLocale } from '../../landing/util/page-locale.util.ts';
import { setupServerI18n } from '../../landing/util/setup-server-i18n.util.ts';

export const viewport = { ...landingViewport };

export async function generateMetadata({ params }: PageProps<'/[lang]'>) {
    const locale = pageLocale((await params).lang);
    setupServerI18n(locale);
    return { ...landingContent(locale).metadata, manifest: `/${locale}/manifest` };
}

export default async function Home({ params }: PageProps<'/[lang]'>) {
    setupServerI18n(pageLocale((await params).lang));
    return <Landing />;
}
