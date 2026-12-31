import * as Layer from 'effect/Layer';

import { AliasDecisionService } from '../service/alias-decision.service.ts';
import { ErasureService } from '../service/erasure.service.ts';
import { NicknameMaskService } from '../service/nickname-mask.service.ts';
import { PersonMergeService } from '../service/person-merge.service.ts';
import { PersonService } from '../service/person.service.ts';
import { TelegramAccountService } from '../service/telegram-account.service.ts';

const accounts = Layer.mergeAll(TelegramAccountService.layer, AliasDecisionService.layer, NicknameMaskService.layer);
const people = PersonService.layer.pipe(Layer.provideMerge(accounts));

export const PersonLayer = Layer.mergeAll(PersonMergeService.layer, ErasureService.layer).pipe(Layer.provideMerge(people));
