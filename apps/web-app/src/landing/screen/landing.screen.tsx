import Image from 'next/image';

import { GroupSetup } from '../component/group-setup.component.tsx';
import { PocketPitch } from '../component/pocket-pitch.component.tsx';
import styles from '../style/landing.module.css';

const chapters = [
    {
        title: 'Хто грає?',
        copy: 'Напиши /newgame боту в особисті повідомлення. Перевір час, поле й кількість місць. Підтвердь, і Rondo надішле опитування в групу.',
        label: 'Запис на гру'
    },
    {
        title: 'Хтось вибув?',
        copy: 'На полі десять місць, а охочих одинадцять. Якщо хтось передумає, Rondo автоматично переведе гравця з резерву в основний склад.',
        label: 'Резерв'
    },
    {
        title: 'Хто з ким?',
        copy: 'Відкрий /games і вибери матч. Rondo запропонує якомога рівніші за силами команди. Перевір склади й опублікуй їх у чаті.',
        label: 'Команди'
    },
    {
        title: 'Який рахунок?',
        copy: 'Запусти таймер на табло, відзначай голи й заверши матч. Після фінального свистка результат залишиться під рукою.',
        label: 'Табло'
    }
];
const donate = 'https://savelife.in.ua/donate/';

export function Landing() {
    return (
        <div className={styles.page} id="top">
            <header className={styles.header}>
                <a className={styles.logo} href="#top">
                    <Image src="/landing/mark-dark.svg" width={44} height={44} alt="" />
                    <Image src="/landing/wordmark.svg" width={112} height={32} alt="Rondo" />
                </a>
                <nav aria-label="На сторінці">
                    <a href="#match">Як це працює</a>
                    <a href="#answers">Запитання</a>
                </nav>
                <a
                    className={styles.flag}
                    href={donate}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="Підтримати Україну в новій вкладці"
                >
                    Підтримати Україну
                </a>
            </header>
            <main>
                <div className={styles.story}>
                    <section className={styles.hero}>
                        <span className={styles.eyebrow}>Telegram-бот для футболу</span>
                        <h1>
                            Збирай своїх. <em>Грай у футбол.</em>
                        </h1>
                        <p>
                            Rondo веде запис на гру, заповнює вільні місця з резерву й формує команди. Доступ за запрошенням організатора.
                        </p>
                        <div className={styles.actions}>
                            <a className={styles.primary} href="#start">
                                Як підключити групу <span aria-hidden="true">↓</span>
                            </a>
                            <a href="#match">
                                Як це працює <span aria-hidden="true">↓</span>
                            </a>
                        </div>
                    </section>
                    <PocketPitch animationLabel="Анімація" />
                    <div className={styles.chapters} id="match">
                        {chapters.map(({ title, copy, label }, index) => (
                            <section key={label} data-step={index + 1}>
                                <span className={styles.eyebrow}>
                                    0{index + 1} / {label}
                                </span>
                                <h2>{title}</h2>
                                <p>{copy}</p>
                            </section>
                        ))}
                    </div>
                </div>
                <GroupSetup />
            </main>
            <footer className={styles.footer}>
                <div>
                    <h2>росія має програти. Україна має перемогти.</h2>
                    <p>Підтримай українських захисників через фонд «Повернись живим».</p>
                    <a href={donate} target="_blank" rel="noopener noreferrer" aria-label="Зробити внесок у новій вкладці">
                        Зробити внесок ↗
                    </a>
                </div>
                <a href="#top">На початок ↑</a>
            </footer>
        </div>
    );
}
