import { LocaleEnum } from '@rondo/contracts';

import { boardWords } from '../../@generic/util/board-words.util.ts';
import { landingLanguages } from '../constant/landing-languages.constant.ts';

import type { Metadata } from 'next';

const telegram = 'https://t.me/rondo_vienna_bot';
const guide = 'https://github.com/getrondo/rondo/blob/main/docs/runbooks/add-bot-to-group.md#кроки-для-організатора';
const name = 'Rondo';

const ukBoard = boardWords(LocaleEnum.UK);
const ukInvitation = 'Напиши в Telegram тому, хто запросив тебе в Rondo, і попроси додати групу.';

const ukPosting = 'У меню «Групи» вибери «Писати в групу після мого ✅».';

const uk = {
    locale: 'uk_UA',
    title: `${name} | Telegram-бот для організації футбольних матчів`,
    description:
        'Rondo — Telegram-бот для футболу. Запис, резерв, склади й табло на 3, 4 чи 5 команд. Відзначай голи й паси, стеж за таблицею. Доступ лише за запрошенням.',
    invitation: ukInvitation,
    posting: ukPosting,
    questions: [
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
            question: 'Як організувати гру на 3, 4 чи 5 команд?',
            answer: `На одному полі починають дві команди. Якщо переможець залишається, третя команда замінює ту, що програла. Якщо одна команда веде, а кілька чекають, табло пропонує наступну в рядку «${ukBoard('resting')}». До завершення матчу можна вибрати іншу. На двох полях чотири команди можуть зіграти кожна з кожною за три тури.`
        },
        {
            question: 'Скільки триває матч?',
            answer: 'Для 3–5 команд за замовчуванням матч закінчується, коли одна команда забиває другий гол або спливають 7 хвилин. Гравці записують голи й завершують матч на табло. Для своєї групи можна змінити тривалість матчу й ліміт голів.'
        },
        {
            question: 'Як записати гол і виправити рахунок?',
            answer: `Торкнися команди, яка забила. Вибери автора гола й асистента або натисни «${ukBoard('skip')}». Зайвий гол прибери кнопкою «${ukBoard('undoGoal')}». Якщо помилився з автором, скасуй гол і запиши його ще раз. Завершив матч зарано? Натисни «${ukBoard('undoEnd')}».`
        },
        {
            question: 'Як доповнити результат після гри в Telegram?',
            answer: 'Знаєш тільки переможця? Познач його одним натисканням, а рахунок додай пізніше. У «Мої голи» вкажи, скільки забив за вечір. У групі видно трьох найкращих бомбардирів. Щоб виправити чужий результат, запропонуй зміну й дочекайся підтвердження іншого гравця.'
        },
        {
            question: 'Чи можна вести рахунок без інтернету?',
            answer: 'Заздалегідь відкрий табло з Telegram. Якщо мережа зникне, продовжуй записувати голи на телефоні. Коли з’єднання відновиться, відкрий табло й перевір, що все надіслано.'
        },
        {
            question: 'Як швидше зібратися на звичну гру?',
            answer: 'Коли Rondo запропонує звичну гру в приватному чаті, перевір час, місце й кількість місць. Підтвердь пропозицію одним натисканням, щоб надіслати опитування в групу.'
        },
        {
            question: 'Які повідомлення бачить бот?',
            answer: 'У підключеній групі бот отримує всі повідомлення, а не лише команди. Повідом про це учасників перед підключенням.'
        },
        {
            question: 'Як підключити Rondo до групи?',
            answer: `Доступ лише за запрошенням. ${ukInvitation} Після підтвердження відкрий приватний чат із Rondo й натисни «Почати». Тоді додай бота до групи як адміністратора з правом закріплювати повідомлення й підтвердь підключення в приватному чаті. ${ukPosting}`
        }
    ]
};

const enBoard = boardWords(LocaleEnum.EN);
const enInvitation = 'Message the person who invited you to Rondo on Telegram and ask them to add your group.';
const enPosting = 'In “Groups”, choose “Post after my ✅”.';

const en = {
    locale: 'en_GB',
    title: `${name} | Telegram bot for organising football matches`,
    description:
        'Organise football on Telegram with Rondo. Manage sign-ups, a waiting list and line-ups for 3–5 teams. Track goals, assists and standings. Invite only.',
    invitation: enInvitation,
    posting: enPosting,
    questions: [
        {
            question: 'Do players need to install another app?',
            answer: 'Telegram is all they need to sign up. Players vote in a poll in their group chat.'
        },
        {
            question: 'What happens when the game is full?',
            answer: 'Anyone else who signs up joins the waiting list. When a spot opens up, Rondo moves the first player on the list into the squad. The organiser can turn on group notifications.'
        },
        {
            question: 'How do I split the players into teams?',
            answer: 'Send /games in your chat with Rondo, select the game and let Rondo balance the teams. Check the line-ups before posting them in the group.'
        },
        {
            question: 'How do we play with 3, 4 or 5 teams?',
            answer: `Two teams start on one pitch. If the winners stay on, a third team replaces the losing side. When one team is ahead and several are waiting, the scoreboard suggests a team under “${enBoard('resting')}”. You can pick another before the match ends. With two pitches, four teams can all play each other in three rounds.`
        },
        {
            question: 'How long is a match?',
            answer: 'With 3–5 teams, the default is first to two goals or 7 minutes, whichever comes first. Players record goals and end the match on the scoreboard. You can change both limits for your group.'
        },
        {
            question: 'How do I record a goal or correct the score?',
            answer: `Tap the team that scored. Pick the scorer and the player who set up the goal, or tap “${enBoard('skip')}”. Tap “${enBoard('undoGoal')}” to remove a goal. Picked the wrong scorer? Undo the goal and enter it again. If you ended the match too soon, tap “${enBoard('undoEnd')}”.`
        },
        {
            question: 'How do I add results in Telegram after the game?',
            answer: 'If you only know who won, tap the winner and add the score later. Under “My goals”, enter how many you scored that evening. The group can see the top three scorers. To correct someone else’s result, suggest a change and wait for another player to confirm it.'
        },
        {
            question: 'Can I keep score offline?',
            answer: 'Open the scoreboard from Telegram while you’re online. If you lose signal, keep recording goals on your phone. Once you’re back online, open the scoreboard and check that everything was sent.'
        },
        {
            question: 'Is there a shortcut for our regular game?',
            answer: 'When Rondo suggests your usual game in a private chat, check the time, venue and number of places. Confirm with one tap to send the poll to the group.'
        },
        {
            question: 'Which messages does the bot see?',
            answer: 'Rondo receives every message in a connected group, including regular chat messages as well as commands. Tell everyone before you connect the group.'
        },
        {
            question: 'How do I connect Rondo to my group?',
            answer: `Access is by invitation only. ${enInvitation} Once approved, open a private chat with Rondo and tap “Start”. Add the bot to your group as an admin with permission to pin messages, then confirm in the private chat. ${enPosting}`
        }
    ]
};

const deBoard = boardWords(LocaleEnum.DE);
const deInvitation = 'Schreib der Person, die dich zu Rondo eingeladen hat, auf Telegram und bitte sie, deine Gruppe hinzuzufügen.';
const dePosting = 'Wähle unter „Gruppen“ die Option „Nach meinem ✅ posten“.';

const de = {
    locale: 'de_AT',
    title: `${name} | Fußballspiele mit dem Telegram-Bot organisieren`,
    description:
        'Organisiere Fußball mit Rondo in Telegram. Anmeldungen, Warteliste und Aufstellungen für 3–5 Teams. Tore, Vorlagen und Tabelle im Blick. Nur auf Einladung.',
    invitation: deInvitation,
    posting: dePosting,
    questions: [
        {
            question: 'Brauchen die Spieler eine weitere App?',
            answer: 'Zur Anmeldung reicht Telegram. Die Spieler stimmen einfach in der Umfrage im Gruppenchat ab.'
        },
        {
            question: 'Was passiert, wenn alle Plätze belegt sind?',
            answer: 'Wer sich jetzt anmeldet, kommt auf die Warteliste. Sobald ein Platz frei wird, rückt der Erste auf der Liste automatisch nach. Der Organisator kann dafür Benachrichtigungen in der Gruppe aktivieren.'
        },
        {
            question: 'Wie teile ich die Spieler in Teams ein?',
            answer: 'Sende /games im Chat mit Rondo, wähle das Spiel aus und lass Rondo ausgeglichene Teams bilden. Prüfe die Aufstellungen, bevor du sie in der Gruppe teilst.'
        },
        {
            question: 'Wie spielen wir mit 3, 4 oder 5 Teams?',
            answer: `Auf einem Feld starten zwei Teams. Bleibt der Sieger auf dem Platz, kommt das dritte Team für den Verlierer ins Spiel. Wenn ein Team führt und mehrere warten, schlägt die Anzeigetafel unter „${deBoard('resting')}“ ein Team vor. Bis zum Abpfiff kannst du ein anderes wählen. Auf zwei Feldern können vier Teams in drei Runden jeder gegen jeden spielen.`
        },
        {
            question: 'Wie lange dauert ein Match?',
            answer: 'Bei 3–5 Teams endet das Match standardmäßig, sobald ein Team sein zweites Tor schießt oder 7 Minuten um sind. Die Spieler tragen die Tore auf der Anzeigetafel ein und beenden dort das Match. Matchdauer und Torlimit kannst du für deine Gruppe ändern.'
        },
        {
            question: 'Wie trage ich ein Tor ein oder korrigiere den Spielstand?',
            answer: `Tippe auf das Team, das getroffen hat. Wähle den Torschützen und den Vorlagengeber aus oder tippe auf „${deBoard('skip')}“. Mit „${deBoard('undoGoal')}“ entfernst du ein Tor. Hast du den falschen Torschützen gewählt, nimm das Tor zurück und trage es erneut ein. Zu früh abgepfiffen? Tippe auf „${deBoard('undoEnd')}“.`
        },
        {
            question: 'Wie ergänze ich das Ergebnis nach dem Spiel in Telegram?',
            answer: 'Du weißt nur, wer gewonnen hat? Tippe auf den Sieger und ergänze den Spielstand später. Unter „Meine Tore“ trägst du ein, wie oft du an dem Abend getroffen hast. Die Gruppe sieht die drei besten Torschützen. Um ein fremdes Ergebnis zu korrigieren, schlage eine Änderung vor und warte, bis ein Mitspieler sie bestätigt.'
        },
        {
            question: 'Kann ich auch ohne Internet Tore eintragen?',
            answer: 'Öffne die Anzeigetafel über Telegram, solange du noch online bist. Fällt die Verbindung aus, trage die Tore weiter auf deinem Handy ein. Sobald du wieder online bist, öffne die Anzeigetafel und prüfe, ob alles gesendet wurde.'
        },
        {
            question: 'Wie kann ich unsere regelmäßige Fußballrunde schneller organisieren?',
            answer: 'Wenn Rondo dir im privaten Chat eure übliche Runde vorschlägt, prüfe Uhrzeit, Ort und Anzahl der Plätze. Bestätige den Vorschlag mit einem Tipp, um die Umfrage an die Gruppe zu senden.'
        },
        {
            question: 'Welche Nachrichten sieht der Bot?',
            answer: 'Rondo erhält in einer verbundenen Gruppe alle Nachrichten, auch die normalen Chatnachrichten. Informiere alle Mitglieder, bevor du die Gruppe verbindest.'
        },
        {
            question: 'Wie verbinde ich meine Gruppe mit Rondo?',
            answer: `Der Zugang ist nur auf Einladung möglich. ${deInvitation} Sobald du die Bestätigung hast, öffne den privaten Chat mit Rondo und tippe auf „Start“. Füge den Bot als Admin mit dem Recht hinzu, Nachrichten in der Gruppe anzuheften. Bestätige die Verbindung im privaten Chat. ${dePosting}`
        }
    ]
};

const content = { uk, en, de } satisfies Record<LocaleEnum, typeof uk>;

export function landingContent(locale: LocaleEnum) {
    const url = landingLanguages[locale];
    const { title, description, invitation, posting, questions, locale: region } = content[locale];
    const metadata = {
        title,
        description,
        alternates: { canonical: url, languages: landingLanguages },
        openGraph: {
            type: 'website',
            images: [{ url: '/opengraph-image.png', width: 1200, height: 630, type: 'image/png' }],
            siteName: name,
            locale: region,
            alternateLocale: Object.values(content)
                .map(page => page.locale)
                .filter(code => code !== region),
            url,
            title,
            description
        },
        twitter: { card: 'summary_large_image', images: ['/opengraph-image.png'], title, description }
    } satisfies Metadata;
    const jsonLd = JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        url,
        inLanguage: locale,
        about: { '@type': 'SoftwareApplication', name, description, url, applicationCategory: 'SportsApplication' },
        mainEntity: questions.map(({ question, answer }) => ({
            '@type': 'Question',
            name: question,
            acceptedAnswer: { '@type': 'Answer', text: answer }
        }))
    }).replaceAll('<', '\\u003c');

    return { name, url, telegram, guide, invitation, posting, questions, metadata, jsonLd };
}
