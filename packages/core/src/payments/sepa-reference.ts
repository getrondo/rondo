import { isDefined, isNotEmptyString } from '@rnw-community/shared';

// Ukrainian national transliteration, the Russian letters follow it
const latinLetters = new Map(
    'а=a б=b в=v г=h ґ=g д=d е=e є=ie ж=zh з=z и=y і=i ї=i й=i к=k л=l м=m н=n о=o п=p р=r с=s т=t у=u ф=f х=kh ц=ts ч=ch ш=sh щ=shch ь= ю=iu я=ia ы=y э=e ё=e ъ= ʼ='
        .split(' ')
        .map(pair => {
            const [letter = '', latin = ''] = pair.split('=');

            return [letter, latin] as const;
        })
);

const referenceLimit = 140;

const latinOf = (name: string): string =>
    name.replaceAll(/\p{L}/gu, letter => {
        const lower = letter.toLowerCase();
        const latin = latinLetters.get(lower);

        if (!isDefined(latin)) {
            return letter;
        }

        return lower === letter ? latin : `${latin.charAt(0).toUpperCase()}${latin.slice(1)}`;
    });

// Banks read this line in the transfer: plain ASCII the SEPA character set accepts
export const sepaReference = (localDate: string, displayName: string): string => {
    const [, month = '', day = ''] = localDate.split('-');
    const name = latinOf(displayName)
        .replaceAll(/[^A-Za-z0-9 /\-?:().,'+]/gu, '')
        .replaceAll(/\s+/gu, ' ')
        .trim();

    return `Fussball ${day}.${month}${isNotEmptyString(name) ? ` ${name}` : ''}`.slice(0, referenceLimit);
};
