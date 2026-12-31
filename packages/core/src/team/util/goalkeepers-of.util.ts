import type { TeamInputsInterface } from '../interface/team-inputs.interface.ts';

export const goalkeepersOf = (inputs: TeamInputsInterface): string[] =>
    inputs.members.flatMap(member => (member.isGk ? [member.personId] : []));
