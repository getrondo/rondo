import { Trans, useLingui } from '@lingui/react/macro';
import { LocaleEnum, resolveLocale } from '@rondo/contracts';
import Image from 'next/image';

import { fontClasses } from '../../@generic/constant/font-classes.constant.ts';
import { BoardDemo } from '../component/board-demo.component.tsx';
import { GroupSetup } from '../component/group-setup.component.tsx';
import { PitchStill } from '../component/pitch-still.component.tsx';
import { PocketPitch } from '../component/pocket-pitch.component.tsx';
import { landingLanguages } from '../constant/landing-languages.constant.ts';
import { LinguiClientProvider } from '../provider/lingui-client.provider.tsx';
import styles from '../style/landing.module.css';
import story from '../style/story.module.css';
import { landingContent } from '../util/landing-content.util.ts';
import { setupServerI18n } from '../util/setup-server-i18n.util.ts';

const chapters = [
    {
        id: 'poll',
        title: <Trans>Хто грає в п’ятницю?</Trans>,
        copy: (
            <Trans>Створи гру через /newgame. У чаті голосують 16 гравців. На три команди по п’ять є 15 місць. №16 чекає в резерві.</Trans>
        ),
        label: <Trans>Опитування</Trans>
    },
    {
        id: 'reserve',
        title: <Trans>№16, у гру!</Trans>,
        copy: <Trans>Коли місце звільняється, Rondo переводить першого з резерву до складу.</Trans>,
        label: <Trans>Заміна</Trans>,
        message: <Trans>№16, звільнилося місце — ти в складі!</Trans>
    },
    {
        id: 'teams',
        title: <Trans>Дві на полі</Trans>,
        copy: <Trans>Сині чекають. Склади — у /games. За замовчуванням граємо до двох голів однієї команди або 7 хвилин.</Trans>,
        label: <Trans>Три команди</Trans>
    },
    {
        id: 'save',
        title: <Trans>Сейв! Уперед!</Trans>,
        copy: <Trans>Ще 0:0. Воротар Червоних ловить м’яч і віддає його №2.</Trans>,
        label: <Trans>Матч</Trans>
    },
    {
        id: 'goal',
        title: <Trans>Пас №2. Гол №16!</Trans>,
        copy: <Trans>№16 з резерву забиває з пасу №2. Час вийшов! Червоні перемагають Зелених 1:0.</Trans>,
        label: <Trans>Фінальний свисток</Trans>
    },
    {
        id: 'rotation',
        title: <Trans>Сині на поле!</Trans>,
        copy: <Trans>Червоні виграли 1:0 і залишаються. Сині змінюють Зелених. Новий матч — з нуля.</Trans>,
        label: <Trans>Зміна команд</Trans>
    }
];
const donationUrl = (locale: LocaleEnum) =>
    locale === LocaleEnum.UK ? 'https://savelife.in.ua/donate/' : 'https://savelife.in.ua/en/donate-en/';

const dimensions = { '--chapters': chapters.length, position: 'relative' } as const;
const marks = chapters.map(({ id }, index) => (
    <div key={id} {...(index === 0 ? { id: 'match' } : {})} className={story.mark} style={{ top: `calc(var(--stride) * ${index + 1})` }} />
));

function Header() {
    const { t, i18n } = useLingui();
    const locale = resolveLocale(i18n.locale);
    const code = locale === LocaleEnum.UK ? 'УКР' : locale.toUpperCase();
    return (
        <header className={styles.header}>
            <a className={styles.logo} href="#top">
                <Image data-rondo-mascot="" src="/landing/mark-dark.svg" width={44} height={44} alt="" />
                <Image src="/landing/wordmark.svg" width={112} height={32} alt="Rondo" />
            </a>
            <a
                className={styles.flag}
                href={donationUrl(locale)}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={t`Підтримати Україну в новій вкладці`}
            >
                <Trans>Підтримати Україну</Trans>
            </a>
            <nav aria-label={t`На сторінці`}>
                <a href="#match">
                    <Trans>Як це працює</Trans>
                </a>
                <a href="#start" aria-label={t`Як підключити групу`}>
                    <span>
                        <Trans>Як підключити групу</Trans>
                    </span>
                    <span>
                        <Trans>Підключити</Trans>
                    </span>
                </a>
            </nav>
            <details className={styles.languages}>
                <summary aria-label={`${t`Мова сторінки`} · ${code}`}>
                    {code} <span aria-hidden="true">⌄</span>
                </summary>
                <div>
                    <a
                        href={new URL(landingLanguages.uk).pathname}
                        lang="uk"
                        hrefLang="uk"
                        aria-current={locale === LocaleEnum.UK ? 'page' : false}
                    >
                        Українська
                    </a>
                    <a
                        href={new URL(landingLanguages.en).pathname}
                        lang="en"
                        hrefLang="en"
                        aria-current={locale === LocaleEnum.EN ? 'page' : false}
                    >
                        English
                    </a>
                    <a
                        href={new URL(landingLanguages.de).pathname}
                        lang="de"
                        hrefLang="de"
                        aria-current={locale === LocaleEnum.DE ? 'page' : false}
                    >
                        Deutsch
                    </a>
                </div>
            </details>
        </header>
    );
}

function Footer() {
    const { t, i18n } = useLingui();
    return (
        <footer className={styles.footer}>
            <div>
                <h2>
                    <Trans>росія має програти. Україна має перемогти.</Trans>
                </h2>
                <p>
                    <Trans>Підтримай українських захисників через фонд «Повернись живим».</Trans>
                </p>
                <a
                    href={donationUrl(resolveLocale(i18n.locale))}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={t`Зробити внесок у новій вкладці`}
                >
                    <Trans>Зробити внесок ↗</Trans>
                </a>
            </div>
            <a href="#top">
                <Trans>На початок ↑</Trans>
            </a>
        </footer>
    );
}

function TelegramAction({ href }: { readonly href: string }) {
    return (
        <a className={styles.primary} href={href}>
            <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true">
                <path d="M21.8 3.2c.7.3.6 1.3.4 2.4L19 20c-.2 1-.9 1.2-1.7.7l-6.8-5.1c-.6-.5-.5-.8 0-1.3l7.2-7c.5-.5.1-.7-.4-.4L7.5 13.2c-.7.4-1.3.4-2 .2l-4-1.3c-1-.3-1-1 .2-1.5L20 3.3c.7-.3 1.4-.3 1.8-.1Z" />
            </svg>
            <Trans>Відкрити в Telegram</Trans>
        </a>
    );
}

export function Landing() {
    const { i18n } = useLingui();
    const locale = resolveLocale(i18n.locale);
    const landing = landingContent(locale);
    return (
        <LinguiClientProvider locale={locale} messages={setupServerI18n(locale)}>
            <div className={fontClasses}>
                <div className={styles.page} id="top">
                    <Header />
                    <main>
                        <div className={story.story} data-story="" style={dimensions}>
                            <div className={story.frame} data-frame="">
                                <PocketPitch />
                                <section className={story.hero} data-scene="0">
                                    <div>
                                        <span className={styles.eyebrow}>
                                            <Trans>Telegram-бот для футболу</Trans>
                                        </span>
                                        <h1>
                                            <Trans>
                                                Збирай своїх. <em>Час грати!</em>
                                            </Trans>
                                        </h1>
                                        <p>
                                            <Trans>
                                                Rondo збирає гравців у чаті, ділить на команди й веде рахунок. Вхід за запрошенням.
                                            </Trans>
                                        </p>
                                        <div className={[styles.actions, story.actions].join(' ')}>
                                            <TelegramAction href={landing.telegram} />
                                            <a href="#demo">
                                                <Trans>Спробуй табло</Trans> <span aria-hidden="true">↓</span>
                                            </a>
                                        </div>
                                    </div>
                                    <PitchStill step={0} />
                                </section>

                                <div className={story.chapters}>
                                    {chapters.map(({ id, title, copy, label, message }, index) => (
                                        <section key={id} data-scene={index + 1}>
                                            <div>
                                                <span className={styles.eyebrow}>
                                                    0{index + 1}/0{chapters.length} · {label}
                                                </span>
                                                <h2>{title}</h2>
                                                <p>{copy}</p>
                                                {index === chapters.length - 1 ? (
                                                    <div className={story.finish}>
                                                        <TelegramAction href={landing.telegram} />
                                                    </div>
                                                ) : null}
                                                {message ? (
                                                    <div className={styles.message}>
                                                        <Image src="/landing/mark-dark.svg" width={42} height={42} alt="" />
                                                        <div>
                                                            <strong>Rondo · Telegram</strong>
                                                            {message}
                                                        </div>
                                                    </div>
                                                ) : null}
                                            </div>
                                            <PitchStill step={index + 1} />
                                        </section>
                                    ))}
                                </div>
                            </div>
                            {marks}
                        </div>
                        <BoardDemo />
                        <GroupSetup />
                    </main>
                    <Footer />
                </div>
                <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: landing.jsonLd }} />
            </div>
        </LinguiClientProvider>
    );
}
