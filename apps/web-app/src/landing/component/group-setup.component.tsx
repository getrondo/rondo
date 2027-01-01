import Image from 'next/image';

import { landing } from '../constant/landing.constant.ts';
import styles from '../style/group-setup.module.css';
import page from '../style/landing.module.css';

export function GroupSetup() {
    return (
        <>
            <section id="start" className={styles.start}>
                <Image src="/landing/spot-signup.webp" loading="eager" fetchPriority="low" unoptimized width={440} height={440} alt="" />
                <div>
                    <h2>Як підключити групу?</h2>
                    <p>Rondo працює лише за запрошенням.</p>
                    <ol>
                        <li>{landing.invitation}</li>
                        <li>Коли отримаєш підтвердження, відкрий Rondo в Telegram і натисни «Почати».</li>
                        <li>
                            Попередь учасників, що бот отримуватиме всі повідомлення чату. Додай його як адміністратора з правом
                            закріплювати повідомлення.
                        </li>
                        <li>Підтвердь підключення в приватному чаті. {landing.posting}</li>
                    </ol>
                    <div className={page.actions}>
                        <a className={page.primary} href={landing.telegram}>
                            Відкрити в Telegram <span aria-hidden="true">↗</span>
                        </a>
                        <a href={landing.guide}>
                            Повна інструкція на GitHub <span aria-hidden="true">↗</span>
                        </a>
                    </div>
                </div>
            </section>
            <section className={styles.answers} id="answers">
                <h2>Запитання</h2>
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
