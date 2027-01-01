# ADR-0004: The record of a game is a list of entries

- **Status:** Accepted (2026-12-31)
- **Deciders:** maintainers

## Context

A group wants to remember its evenings: who won, the scores, who scored. Nobody wants a job on the pitch, the network
there is bad, and two people often record the same thing. Recording must be optional, a gap must cost nothing, and a
tap must never be lost or counted twice.

## Decision

| Concern | Choice |
|---|---|
| Stored form | `play.game_entry` only grows. Every tap is one entry with an id made on the device that recorded it, so sending it again changes nothing. The record is computed from the entries by one pure function (`fold-record.ts`), which the server, the bot and the phone share |
| Correction | A player changes their own entry at once. A change to an entry of somebody else is an objection until another player agrees. Its author can take it back and any player can decline it. An admin's change counts at once |
| Winner | With three or more teams, a best-team vote applies until every team has played, when the table decides. For two teams, a score decides the winner in either entry order. Correcting a score follows the same agreement rule |
| Matches | A score and a winner-only outcome are alternative claims about the same match. Both award 3 points for a win and 1 for a draw. Goal difference and goals scored break ties only when every match has a score. Otherwise equal points keep the original team order. Phones opt in to outcomes so older readers can still load the game |
| Private cards | A result button identifies the position on its field. The server checks it again under the community lock before appending. A stale tap refreshes the card |
| Where | One post in the group that edits itself, sent after one approval. Private steps are cards only the player sees. When the Mini App is configured, the group’s teams post opens the live board. Match cards also link to it during the game |
| Network | The board writes to the phone first and shows the result at once. Waiting taps leave in one request when there is a network. The server answers with the entries the phone does not have |
| Clock and limits | The board signals the time and the goal limit and never ends a match itself |
| Rules | `play.game_rules` per game: minutes, goal limit, draw and win rules. Defaults prefer the same venue and a start within an hour, then the venue, then the community. Two teams play the full booking without a goal limit unless configured separately. The session owns the booking and planned pitches |
| Rotation | The next pair is only a proposal (`next-teams.ts`); a tap on a resting team changes it |
| Identity on the board | The signed launch data of Telegram, checked on every request, valid for 7 days so that an evening offline still arrives |

## Player list and game record

The original bot poll and its player list share one approval. Forwarding a poll creates no other list. The record
has its own approval at the first hourly check within 18 hours after the booking ends. Each has a separate row in `play.game_post`, and both use the same delivery
code. The list has no buttons. An uncertain send cannot be recovered by a tap, so the bot never resends it.

A roster or game change clears the list digest inside the transaction. Once it commits, a single worker claims
the edit, waits for the group's edit interval and renders current names and seats. After Telegram accepts the edit
the worker locks the row and compares the sent content with a fresh render. A change during delivery leaves the
digest empty for another edit. The teams job (hourly through 23 UTC) and the nightly job take over abandoned edits and removes the headline after kick-off.
A missing message ends automatic edits. Erasure also invalidates lists of past games; other name changes reach only games that still
look for players. Deleting a game first marks its list as cancelled.

## Consequences

- A lost answer, a second phone and a repeated update need no special case.
- A goal that arrives after its match has ended elsewhere asks for another score and waits for agreement.
- Two phones that both open a match on the same pitch before either has a network record two matches. Nothing can tell
  them apart from two real ones, so a player removes the extra one.
- Each entry stores whether an admin made it, so a role given or taken later changes no earlier evening.
- Every change marks the post as stale in its own transaction. It is current again only after Telegram took the edit.
- `happened_at` keeps the time on the phone. Nothing reads it yet, but an evening delivered later cannot recover it.
- An entry is never edited, except that a merge of two people puts the remaining one into its body; a wrong one is answered with another entry. Old entries keep their meaning, so a change of
  the kinds or of the fold has to read every earlier form.
- `play.match` stays without a writer. Ratings read only the result an admin recorded (`team.rank`). Taps of players never change a rating.
  The group post shows the recorded score when present and never places a conflicting winner beside it.
