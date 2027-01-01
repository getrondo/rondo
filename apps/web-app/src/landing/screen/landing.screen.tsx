import Image from 'next/image';

import { BoardDemo } from '../component/board-demo.component.tsx';
import { GroupSetup } from '../component/group-setup.component.tsx';
import { PitchStill } from '../component/pitch-still.component.tsx';
import { PocketPitch } from '../component/pocket-pitch.component.tsx';
import { landing } from '../constant/landing.constant.ts';
import styles from '../style/landing.module.css';
import story from '../style/story.module.css';

const chapters = [
    {
        title: 'Хто грає у п’ятницю?',
        copy: 'Створи гру через /newgame. У чаті голосують 16 гравців. На три команди по п’ять є 15 місць. №16 чекає в резерві.',
        label: 'Опитування'
    },
    {
        title: '№16, виходь!',
        copy: '№5 не встигає на гру. Rondo автоматично віддає його місце першому в резерві. Знову повний склад.',
        label: 'Заміна'
    },
    {
        title: 'Червоні проти Білих',
        copy: 'У /games перевір збалансовані склади й опублікуй їх у чаті. Сині чекають своєї черги.',
        label: 'Три команди'
    },
    {
        title: 'Сейв і контратака!',
        copy: 'Білі б’ють по воротах. Воротар Червоних тягне м’яч і починає контратаку. Рахунок досі 0:0.',
        label: 'Матч'
    },
    {
        title: 'Пас №2. Гол №16!',
        copy: 'До гри №16 був у резерві. Тепер він забив переможний гол. На табло видно й того, хто віддав пас.',
        label: 'Рахунок 1:0'
    },
    {
        title: 'Сині на поле!',
        copy: 'Червоні виграли 1:0 і залишаються на полі. Білі відпочивають. Сині вступають у гру, а табло починає новий матч з нуля.',
        label: 'Зміна команд'
    }
];
const donate = 'https://savelife.in.ua/donate/';

const dimensions = { '--chapters': chapters.length, position: 'relative' } as const;
const marks = chapters.map(({ label }, index) => (
    <div
        key={label}
        {...(index === 0 ? { id: 'match' } : {})}
        className={story.mark}
        style={{ top: `calc(var(--stride) * ${index + 1})` }}
    />
));

export function Landing() {
    return (
        <div className={styles.page} id="top">
            <header className={styles.header}>
                <a className={styles.logo} href="#top">
                    <Image data-rondo-mascot="" src="/landing/mark-dark.svg" width={44} height={44} alt="" />
                    <Image src="/landing/wordmark.svg" width={112} height={32} alt="Rondo" />
                </a>
                <nav aria-label="На сторінці">
                    <a href="#match">Як це працює</a>
                    <a href="#start">Як підключити групу</a>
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
                <div className={story.story} data-story="" style={dimensions}>
                    <div className={story.frame} data-frame="">
                        <PocketPitch />
                        <section className={story.hero} data-scene="0">
                            <div>
                                <span className={styles.eyebrow}>Telegram-бот для футболу</span>
                                <h1>
                                    Збирай своїх. <em>Грай у футбол.</em>
                                </h1>
                                <p>
                                    Від опитування в чаті до фінального свистка. Rondo збирає команди й веде рахунок. Доступ за запрошенням.
                                </p>
                                <div className={[styles.actions, story.actions].join(' ')}>
                                    <a className={styles.primary} href={landing.telegram}>
                                        Відкрити в Telegram <span aria-hidden="true">↗</span>
                                    </a>
                                    <a href="#demo">
                                        Спробуй табло <span aria-hidden="true">↓</span>
                                    </a>
                                </div>
                            </div>
                            <PitchStill step={0} />
                        </section>

                        <div className={story.chapters}>
                            {chapters.map(({ title, copy, label }, index) => (
                                <section key={label} data-scene={index + 1}>
                                    <div>
                                        <span className={styles.eyebrow}>
                                            0{index + 1} / {label}
                                        </span>
                                        <h2>{title}</h2>
                                        <p>{copy}</p>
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
