import { landing } from '../constant/landing.constant.ts';

const { languages } = landing.metadata.alternates;

export const discoveryDocument = (content: string) =>
    new Response(
        `# ${landing.name}\n\n> ${landing.metadata.description}\n\n${content}\n\n## Джерела\n\n` +
            `- [${landing.metadata.title}](${landing.url})\n- [English](${languages.en})\n- [Deutsch](${languages.de})\n` +
            `- [Відкрити в Telegram](${landing.telegram})\n- [Як підключити групу](${landing.guide})\n`,
        { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' } }
    );
