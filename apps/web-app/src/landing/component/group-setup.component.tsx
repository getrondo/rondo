import { Trans, useLingui } from '@lingui/react/macro';
import { resolveLocale } from '@rondo/contracts';
import Image from 'next/image';

import styles from '../style/group-setup.module.css';
import page from '../style/landing.module.css';
import { landingContent } from '../util/landing-content.util.ts';

export function GroupSetup() {
    const { i18n } = useLingui();
    const landing = landingContent(resolveLocale(i18n.locale));
    return (
        <>
            <section id="start" className={styles.start}>
                <Image src="/landing/spot-signup.webp" loading="eager" fetchPriority="low" unoptimized width={440} height={440} alt="" />
                <div>
                    <h2>
                        <Trans>Як підключити групу?</Trans>
                    </h2>
                    <p>
                        <Trans>Rondo працює лише за запрошенням.</Trans>
                    </p>
                    <ol>
                        <li>{landing.invitation}</li>
                        <li>
                            <Trans>Коли отримаєш підтвердження, відкрий Rondo в Telegram і натисни «Почати».</Trans>
                        </li>
                        <li>
                            <Trans>
                                Попередь учасників, що бот отримуватиме всі повідомлення чату. Додай його як адміністратора з правом
                                закріплювати повідомлення.
                            </Trans>
                        </li>
                        <li>
                            <Trans>Підтвердь підключення в приватному чаті.</Trans> {landing.posting}
                        </li>
                    </ol>
                    <div className={page.actions}>
                        <a className={page.primary} href={landing.telegram}>
                            <Trans>Відкрити в Telegram</Trans> <span aria-hidden="true">↗</span>
                        </a>
                        <a href={landing.guide}>
                            <Trans>Повна інструкція на GitHub</Trans> <span aria-hidden="true">↗</span>
                        </a>
                    </div>
                </div>
            </section>
            <section className={styles.answers} id="answers">
                <h2>
                    <Trans>Запитання</Trans>
                </h2>
                <div>
                    {landing.questions.map(({ question, answer }) => (
                        <details key={question}>
                            <summary>{question}</summary>
                            <p>{answer}</p>
                        </details>
                    ))}
                </div>
            </section>
        </>
    );
}
