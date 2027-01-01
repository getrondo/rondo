import type { TeamInputsInterface } from '../interface/team-inputs.interface.ts';
import type { PersonIdType } from '@rondo/contracts';

export const goalkeepersOf = (inputs: TeamInputsInterface): PersonIdType[] =>
    inputs.members.flatMap(member => (member.isGk ? [member.personId] : []));
