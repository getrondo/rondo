export interface PeriodStatisticsInterface {
    readonly polls: {
        readonly unit: 'polls';
        readonly answered: number;
        readonly participationYes: number;
        readonly participationYesTwoAnswers: number;
        readonly participationYesMoreAnswers: number;
        readonly participationNo: number;
        readonly participationUnreadable: number;
        readonly reserveYes: number;
    };
    readonly games: {
        readonly unit: 'games';
        readonly withYesVote: number;
        readonly namedInSquad: number;
        readonly yesAndInSquad: number;
        readonly yesWithoutPostedSquad: number;
        readonly yesButNotInSquad: number;
        readonly inSquadWithoutVote: number;
        readonly inSquadDespiteNo: number;
        readonly attendanceRecorded: number;
    };
}
