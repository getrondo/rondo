import { isDefined, isNotEmptyString } from '@rnw-community/shared';
import { addDays, weekdayOf } from '@rondo/core';

import { ruleChoice } from '../../record/util/rule-choice.util.ts';

import { advance } from './advance.util.ts';
import { isPastToday } from './is-past-today.util.ts';
import { parseDate } from './parse-date.util.ts';
import { parsePreview } from './parse-preview.util.ts';
import { parseTime } from './parse-time.util.ts';
import { withPlaces } from './with-places.util.ts';

import type { MenuKeyType } from '../../@generic/type/menu-key.type.ts';
import type { NewGameDataInterface } from '../interface/new-game-data.interface.ts';
import type { PreviewInputInterface } from '../interface/preview-input.interface.ts';
import type { DraftViewType } from '../type/draft-view.type.ts';
import type { DraftSchema } from '@rondo/contracts';

type TypedOutcomeType =
    | { readonly _tag: 'draft'; readonly draft: typeof DraftSchema.cases.new.Type }
    | { readonly _tag: 'invalid'; readonly notice: MenuKeyType }
    | { readonly _tag: 'pass' };

const invalid = (notice: MenuKeyType): TypedOutcomeType => ({ _tag: 'invalid', notice });

const dateOf = (text: string, data: NewGameDataInterface): { readonly value: string } | { readonly notice: MenuKeyType } | null => {
    const parsed = parseDate(text, data.today);

    switch (parsed._tag) {
        case 'date': {
            return { value: parsed.value };
        }
        case 'past': {
            return { notice: 'pastDate' };
        }
        case 'bad': {
            return { notice: 'badDate' };
        }
        case 'other': {
            return null;
        }
        default: {
            return parsed satisfies never;
        }
    }
};

const typedDate = (draft: typeof DraftSchema.cases.new.Type, text: string, data: NewGameDataInterface): TypedOutcomeType => {
    const parsed = dateOf(text, data);

    if (!isDefined(parsed)) {
        return { _tag: 'pass' };
    }

    if ('notice' in parsed) {
        return invalid(parsed.notice);
    }

    return isPastToday(data, parsed.value, draft.localTime)
        ? invalid('pastTime')
        : { _tag: 'draft', draft: advance({ ...draft, localDate: parsed.value }) };
};

const typedTime = (draft: typeof DraftSchema.cases.new.Type, text: string, data: NewGameDataInterface): TypedOutcomeType => {
    const parsed = parseTime(text);

    if (parsed._tag === 'other') {
        return { _tag: 'pass' };
    }

    if (parsed._tag === 'bad') {
        return invalid('badTime');
    }

    return isPastToday(data, draft.localDate, parsed.value)
        ? invalid('pastTime')
        : { _tag: 'draft', draft: advance({ ...draft, localTime: parsed.value }) };
};

const typedPlaces = (draft: typeof DraftSchema.cases.new.Type, text: string): TypedOutcomeType => {
    const value = text.trim();

    if (!/^\d+$/u.test(value)) {
        return { _tag: 'pass' };
    }

    const places = Number(value);

    return places >= 1 && places <= 99 ? { _tag: 'draft', draft: withPlaces(draft, places) } : invalid('badPlaces');
};

const previewDate = (input: PreviewInputInterface, draft: typeof DraftSchema.cases.new.Type, data: NewGameDataInterface) => {
    if (isDefined(input.weekday)) {
        const tomorrow = addDays(data.today, 1);

        return { value: addDays(tomorrow, (input.weekday - weekdayOf(tomorrow) + 7) % 7) };
    }

    return isDefined(input.date) ? dateOf(input.date, data) : { value: draft.localDate };
};

const typedPreview = (draft: typeof DraftSchema.cases.new.Type, text: string, data: NewGameDataInterface): TypedOutcomeType => {
    const input = isDefined(draft.sessionId) ? null : parsePreview(text);
    const date = isDefined(input) ? previewDate(input, draft, data) : null;

    if (!isDefined(input) || !isDefined(date)) {
        return { _tag: 'pass' };
    }

    if ('notice' in date) {
        return invalid(date.notice);
    }

    const localTime = input.time ?? draft.localTime;
    const places = input.places ?? draft.places;

    if (isDefined(input.places) && input.places < 1) {
        return invalid('badPlaces');
    }

    if (isPastToday(data, date.value, localTime) || (isDefined(input.time) && parseTime(input.time)._tag !== 'time')) {
        return invalid(isDefined(input.time) && parseTime(input.time)._tag !== 'time' ? 'badTime' : 'pastTime');
    }

    return {
        _tag: 'draft',
        draft: advance({ ...draft, localDate: date.value, localTime, places, custom: draft.custom || isDefined(input.places) })
    };
};

const typedBy: Partial<
    Record<DraftViewType, (draft: typeof DraftSchema.cases.new.Type, text: string, data: NewGameDataInterface) => TypedOutcomeType>
> = {
    main: typedPreview,
    day: typedDate,
    time: typedTime,
    size: (draft, text) => typedPlaces(draft, text),
    note: (draft, text) => ({
        _tag: 'draft',
        draft: advance({
            ...draft,
            note: text
                .split('\n')
                .map(line => line.trim())
                .filter(line => isNotEmptyString(line))
                .join('\n')
        })
    })
};

export const applyText = (draft: typeof DraftSchema.cases.new.Type, text: string, data: NewGameDataInterface): TypedOutcomeType => {
    if ((draft.rule === 'm' || draft.rule === 'l') && isDefined(draft.settings)) {
        const input = ruleChoice.numeric(text);
        if (!isDefined(input)) {
            return { _tag: 'pass' };
        }
        const kind = draft.rule === 'm' ? 'm' : 'l';
        const chosen = ruleChoice.readMinutes({ kind, locale: data.locale, duration: draft.settings.duration }, input);
        if (!isDefined(chosen.patch)) {
            return { _tag: 'draft', draft: { ...draft, rule: kind, notice: chosen.notice } };
        }
        const { rule: _rule, ...main } = draft;
        const inputRule = { locale: data.locale, rules: draft.settings, kind, teamCount: 0, fields: draft.fields ?? 1 };
        return { _tag: 'draft', draft: { ...main, ...ruleChoice.draftChange(inputRule, chosen.patch) } };
    }
    return typedBy[draft.view]?.(draft, text, data) ?? { _tag: 'pass' };
};
