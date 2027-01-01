import type { AffinityInterface } from '../../balance/interface/affinity.interface.ts';
import type { ColouredRowInterface } from '../../balance/interface/coloured-row.interface.ts';
import type { SolverPlayerInterface } from '../../balance/interface/solver-player.interface.ts';
import type { SessionViewInterface } from '../../session/interface/session-view.interface.ts';
import type { TeamMemberInterface } from './team-member.interface.ts';
import type { TeamSettingsInterface } from './team-settings.interface.ts';
import type { PersonIdType, SignupRoleEnum } from '@rondo/contracts';

export interface TeamInputsInterface {
    readonly game: SessionViewInterface;
    readonly seats: ReadonlyMap<PersonIdType, `${SignupRoleEnum}`>;
    readonly members: readonly TeamMemberInterface[];
    readonly players: readonly SolverPlayerInterface[];
    readonly habits: ReadonlyMap<string, number>;
    readonly recent: ReadonlyMap<string, number>;
    readonly hasLevels: boolean;
    readonly history: readonly ColouredRowInterface[];
    readonly affinities: ReadonlyMap<PersonIdType, AffinityInterface>;
    readonly settings: TeamSettingsInterface;
}
