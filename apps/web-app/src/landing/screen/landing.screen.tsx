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
        title: 'Хто грає в п’ятницю?',
        copy: 'Створи гру через /newgame. У чаті голосують 16 гравців. На три команди по п’ять є 15 місць. №16 чекає в резерві.',
        label: 'Опитування'
    },
    {
        title: '№16, у гру!',
        copy: 'Коли місце звільняється, Rondo переводить першого з резерву до складу.',
        label: 'Заміна',
        message: '№16, звільнилося місце — ти в складі!'
    },
    {
        title: 'Дві на полі',
        copy: 'Сині чекають. Склади — у /games. За замовчуванням граємо до двох голів однієї команди або 7 хвилин.',
        label: 'Три команди'
    },
    {
        title: 'Сейв! Уперед!',
        copy: 'Ще 0:0. Воротар Червоних ловить м’яч і віддає його №2.',
        label: 'Матч'
    },
    {
        title: 'Пас №2. Гол №16!',
        copy: '№16 з резерву забиває з пасу №2. Час вийшов! Червоні перемагають Зелених 1:0.',
        label: 'Фінальний свисток'
    },
    {
        title: 'Сині на поле!',
        copy: 'Червоні виграли 1:0 і залишаються. Сині змінюють Зелених. Новий матч — з нуля.',
        label: 'Зміна команд'
    }
];
const donate = 'https://savelife.in.ua/donate/';

const telegramAction = (
    <a className={styles.primary} href={landing.telegram}>
        <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true">
            <path d="M21.8 3.2c.7.3.6 1.3.4 2.4L19 20c-.2 1-.9 1.2-1.7.7l-6.8-5.1c-.6-.5-.5-.8 0-1.3l7.2-7c.5-.5.1-.7-.4-.4L7.5 13.2c-.7.4-1.3.4-2 .2l-4-1.3c-1-.3-1-1 .2-1.5L20 3.3c.7-.3 1.4-.3 1.8-.1Z" />
        </svg>
        Відкрити в Telegram
    </a>
);

const dimensions = { '--chapters': chapters.length, position: 'relative' } as const;
const marks = chapters.map(({ label }, index) => (
    <div
        key={label}
        {...(index === 0 ? { id: 'match' } : {})}
        className={story.mark}
        style={{ top: `calc(var(--stride) * ${index + 1})` }}
    />
));

const header = (
    <header className={styles.header}>
        <a className={styles.logo} href="#top">
            <Image data-rondo-mascot="" src="/landing/mark-dark.svg" width={44} height={44} alt="" />
            <Image src="/landing/wordmark.svg" width={112} height={32} alt="Rondo" />
        </a>
        <nav aria-label="На сторінці">
            <a href="#match">Як це працює</a>
            <a href="#start">
                <span>Як підключити групу</span>
                <span>Підключити</span>
            </a>
        </nav>
        <a className={styles.flag} href={donate} target="_blank" rel="noopener noreferrer" aria-label="Підтримати Україну в новій вкладці">
            Підтримати Україну
        </a>
    </header>
);

export function Landing() {
    return (
        <div className={styles.page} id="top">
            {header}
            <main>
                <div className={story.story} data-story="" style={dimensions}>
                    <div className={story.frame} data-frame="">
                        <PocketPitch />
                        <section className={story.hero} data-scene="0">
                            <div>
                                <span className={styles.eyebrow}>Telegram-бот для футболу</span>
                                <h1>
                                    Збирай своїх. <em>Час грати!</em>
                                </h1>
                                <p>Rondo збирає гравців у чаті, ділить на команди й веде рахунок. Вхід за запрошенням.</p>
                                <div className={[styles.actions, story.actions].join(' ')}>
                                    {telegramAction}
                                    <a href="#demo">
                                        Спробуй табло <span aria-hidden="true">↓</span>
                                    </a>
                                </div>
                            </div>
                            <PitchStill step={0} />
                        </section>

                        <div className={story.chapters}>
                            {chapters.map(({ title, copy, label, message }, index) => (
                                <section key={label} data-scene={index + 1}>
                                    <div>
                                        <span className={styles.eyebrow}>
                                            0{index + 1}/0{chapters.length} · {label}
                                        </span>
                                        <h2>{title}</h2>
                                        <p>{copy}</p>
                                        {index === chapters.length - 1 ? <div className={story.finish}>{telegramAction}</div> : null}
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
