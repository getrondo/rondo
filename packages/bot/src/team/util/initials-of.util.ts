import { isDefined } from '@rnw-community/shared';

const guestNumber = /^(?<host>.+) (?<number>\+\d+)$/u;

export const initialsOf = (name: string, letters: number): string => {
    const guest = guestNumber.exec(name)?.groups;
    const [first = '', second] = (guest?.host ?? name).split(/\s+/u);
    const short = isDefined(second) ? `${first} ${second.slice(0, letters)}.` : first;

    return isDefined(guest) ? `${short} ${guest.number}` : short;
};
