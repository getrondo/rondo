const weekdays: readonly (readonly [number, RegExp])[] = [
    [1, /(?:понедельник|понеділ(?:ок|ка))(?!\p{L})/iu],
    [2, /(?:вторник|вівтор(?:ок|ка))(?!\p{L})/iu],
    [3, /(?:[сc]ред[ауы]|серед[аиу])(?!\p{L})/iu],
    [4, /(?:четверг|четвер)(?!\p{L})/iu],
    [5, /(?:пятниц|пʼятниц|п'ятниц)[аеуыію]?(?!\p{L})/iu],
    [6, /(?:суббот|субот)[аеуыи]?(?!\p{L})/iu],
    [0, /(?:воскресень[ея]|неділ[яюі])(?!\p{L})/iu]
];

export const findWeekday = (text: string): number | undefined => weekdays.find(([, regex]) => regex.test(text))?.[0];
