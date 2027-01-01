import Image from 'next/image';

import { BoardDemo } from '../component/board-demo.component.tsx';
import { GroupSetup } from '../component/group-setup.component.tsx';
import { PitchStill } from '../component/pitch-still.component.tsx';
import { PocketPitch } from '../component/pocket-pitch.component.tsx';
import styles from '../style/landing.module.css';
import story from '../style/story.module.css';

const chapters = [
    {
        title: 'Хто грає?',
        copy: 'У п’ятницю граємо п’ять на п’ять. У /newgame вкажи час, поле й 15 місць на три команди. №16 піде в резерв.',
        label: 'Запис на гру'
    },
    {
        title: 'Хтось вибув?',
        copy: 'Усі 15 місць зайняті. №16 чекає в резерві. Щойно №5 відмовиться від гри, Rondo автоматично віддасть місце наступному в черзі.',
        label: 'Резерв'
    },
    {
        title: 'Хто з ким?',
        copy: 'У /games перевір збалансовані склади й опублікуй їх у чаті. Червоні й Білі починають, Сині чекають біля поля.',
        label: 'Команди'
    },
    {
        title: 'Який рахунок?',
        copy: 'Коли Червоні заб’ють, торкнися їхньої половини табло. Вибери, хто забив і хто віддав пас. Помилився? Скасуй гол і запиши його знову.',
        label: 'Табло'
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
                    <Image src="/landing/mark-dark.svg" width={44} height={44} alt="" />
                    <Image src="/landing/wordmark.svg" width={112} height={32} alt="Rondo" />
                </a>
                <nav aria-label="На сторінці">
                    <a href="#match">Як це працює</a>
                    <a href="#demo">Спробуй табло</a>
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
                                <p>Rondo збирає гравців у Telegram, формує команди й веде рахунок. Доступ за запрошенням.</p>
                                <div className={[styles.actions, story.actions].join(' ')}>
                                    <a className={styles.primary} href="#start">
                                        Як підключити групу <span aria-hidden="true">↓</span>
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
