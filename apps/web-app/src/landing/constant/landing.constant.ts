import type { Metadata } from 'next';

const url = 'https://rondo-alpha.vercel.app/';
const guide = 'https://github.com/getrondo/rondo/blob/main/docs/runbooks/add-bot-to-group.md#кроки-для-організатора';
const name = 'Rondo';
const title = `${name} | Telegram-бот для організації футбольних матчів`;
const description =
    'Rondo — Telegram-бот для організації футболу. Веде запис на гру, заповнює місця з резерву й формує команди. Доступ лише за запрошенням.';

const invitation = 'Напиши в Telegram тому, хто запросив тебе в Rondo, і попроси додати групу.';

const posting = 'У меню «Групи» вибери «Писати в групу після мого ✅».';

const questions = [
    {
        question: 'Чи потрібно гравцям встановлювати застосунок?',
        answer: 'Для запису на гру достатньо Telegram. Гравці відповідають на опитування у своїй групі.'
    },
    {
        question: 'Що буде, якщо всі місця зайняті?',
        answer: 'Наступні гравці потраплять у резерв. Коли місце звільниться, Rondo переведе гравця з резерву до основного складу. Організатор може увімкнути сповіщення в групі.'
    },
    {
        question: 'Як поділити гравців на команди?',
        answer: 'Відкрий /games у чаті з Rondo, вибери матч і запусти балансування команд. Перевір склади перед публікацією в групі.'
    },
    {
        question: 'Які повідомлення бачить бот?',
        answer: 'У підключеній групі бот отримує всі повідомлення, а не лише команди. Повідом про це учасників перед підключенням.'
    },
    {
        question: 'Як підключити Rondo до групи?',
        answer: `Доступ лише за запрошенням. ${invitation} Після підтвердження відкрий приватний чат із Rondo й натисни «Почати». Тоді додай бота до групи як адміністратора з правом закріплювати повідомлення й підтвердь підключення в приватному чаті. ${posting}`
    }
] as const;

const metadata = {
    title,
    description,
    alternates: { canonical: url, languages: { uk: url, 'x-default': url } },
    openGraph: { type: 'website', siteName: name, locale: 'uk_UA', url, title, description },
    twitter: { card: 'summary_large_image', title, description }
} satisfies Metadata;

const jsonLd = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    url,
    inLanguage: 'uk',
    about: { '@type': 'SoftwareApplication', name, description, url, applicationCategory: 'SportsApplication' },
    mainEntity: questions.map(({ question, answer }) => ({
        '@type': 'Question',
        name: question,
        acceptedAnswer: { '@type': 'Answer', text: answer }
    }))
}).replaceAll('<', '\\u003c');

export const landing = { name, url, guide, invitation, posting, questions, metadata, jsonLd };
