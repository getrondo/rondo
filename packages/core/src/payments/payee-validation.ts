import * as Option from 'effect/Option';

const ibanShape = /^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/u;
const bicShape = /^[A-Z]{6}[A-Z0-9]{2}(?:[A-Z0-9]{3})?$/u;
const nameShape = /^[\p{Script=Latin}0-9 /\-?:().,'+&]+$/u;
const austrianIbanLength = 20;
const letterOffset = 55;

const compact = (input: string): string => input.replaceAll(/[\s-]/gu, '').toUpperCase();

const remainderOf97 = (iban: string): number => {
    let remainder = 0;

    for (const character of `${iban.slice(4)}${iban.slice(0, 4)}`) {
        const digits = /\d/u.test(character) ? character : String((character.codePointAt(0) ?? 0) - letterOffset);
        remainder = Number(`${remainder}${digits}`) % 97;
    }

    return remainder;
};

const isIban = (iban: string): boolean =>
    ibanShape.test(iban) && remainderOf97(iban) === 1 && (!iban.startsWith('AT') || iban.length === austrianIbanLength);

const hasLuhnSum = (digits: string): boolean => {
    let sum = 0;

    for (let index = 0; index < digits.length; index += 1) {
        const digit = Number(digits.charAt(digits.length - 1 - index));
        const doubled = index % 2 === 1 ? digit * 2 : digit;
        sum += doubled > 9 ? doubled - 9 : doubled;
    }

    return sum % 10 === 0;
};

const isCardNumber = (digits: string): boolean => digits.length >= 16 && digits.length <= 19 && hasLuhnSum(digits);

const isBic = (bic: string): boolean => bicShape.test(bic);

const isRecipientName = (name: string): boolean => name.length >= 2 && name.length <= 70 && nameShape.test(name);

export const parseIban = (input: string): Option.Option<string> => Option.liftPredicate(compact(input), isIban);

export const parseBic = (input: string): Option.Option<string> => Option.liftPredicate(compact(input), isBic);

export const parseCard = (input: string): Option.Option<{ readonly number: string; readonly holder: string }> => {
    const trimmed = input.trim();
    const holderStart = trimmed.search(/[^\d -]/u);
    const number = (holderStart === -1 ? trimmed : trimmed.slice(0, holderStart)).replaceAll(/\D/gu, '');
    const holder = holderStart === -1 ? '' : trimmed.slice(holderStart).trim();

    return Option.liftPredicate(
        { number, holder },
        card => isCardNumber(card.number) && card.holder.length >= 2 && card.holder.length <= 60
    );
};

export const parseRecipientName = (input: string): Option.Option<string> =>
    Option.liftPredicate(input.trim().replaceAll(/\s+/gu, ' '), isRecipientName);

const groupsOfFour = (value: string): string => value.replaceAll(/(.{4})(?=.)/gu, '$1 ');

export const formatIban = groupsOfFour;

export const formatCard = groupsOfFour;

export const maskCard = (number: string): string => `•••• ${number.slice(-4)}`;

const minimumIbanDigits = 8;

// Every word start is tried on its own, so a failed candidate never swallows the IBAN that follows it
const hasIbanWithin = (text: string): boolean =>
    [...text.matchAll(/(?<![A-Za-z0-9])[A-Za-z]{2}\d{2}/gu)].some(lead => {
        const span = /^[A-Za-z]{2}\d{2}(?:[\s-]*[A-Za-z0-9]){11,30}/u.exec(text.slice(lead.index))?.[0] ?? '';
        const letters = compact(span);

        return Array.from({ length: 20 }, (_unused, index) => 34 - index).some(
            length => letters.slice(0, length).replaceAll(/\D/gu, '').length >= minimumIbanDigits && isIban(letters.slice(0, length))
        );
    });

const hasCardWithin = (text: string): boolean =>
    [...text.matchAll(/\d(?:[ -]?\d){15,18}/gu)].some(match => isCardNumber(match[0].replaceAll(/\D/gu, '')));

export const looksLikePaymentDetails = (text: string): boolean => hasIbanWithin(text) || hasCardWithin(text);
