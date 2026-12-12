# Tournament scoring modes

The mode selected on a tournament determines the scorecard and ranking. Competition teams are separate from tee groups. Formats are scoped to one tournament round; this release does not create elimination brackets, handle payments, or change players' profile handicaps.

| Format | Individual | Team |
| --- | --- | --- |
| Stroke Play Gross | Actual strokes; lowest total wins | Sum every member's strokes |
| Stroke Play Net | Organizer enters each player's playing handicap before starting | Organizer enters one team allowance, subtracted from the team total |
| Stroke Play System 36 | Eighteen holes; allowance is 36 minus hole points, scored 2 for par or better, 1 for bogey, and 0 for double bogey or worse | Calculate each member's Net and sum all members' results |
| Stroke Play Double Peoria | Eighteen holes: use a sealed draw of twelve holes, excluding a par 3, 4, and 5 from each nine; allowance is 80% of 1.5 times strokes on selected holes minus course par (rounded to a whole number) | Same draw for the entire competition; calculate and sum every member's Net |
| Stableford Gross | Most points wins; par 2, bogey 1, double bogey or worse or a declared pickup 0 | Sum all members' Gross Stableford points |
| Match Play | Scratch scheduled pairings; two sides confirm hole results, with concessions, early wins, and event terms for ties or sudden death | Named teams separate from tee groups; captains confirm outcomes. The organizer selects the team hole rule. |
| Scramble Gross/Net | — | One team score per hole; Net subtracts an organizer-entered team allowance |
| Foursomes Gross/Net | — | Two partners alternate strokes with one ball; one team score per hole, with organizer-entered team allowance for Net |
| Four-Ball Gross/Net | — | Two individual scores, best value per hole. Net first applies each partner's playing handicap using the organizer-entered stroke indexes. |
| Custom | Organizer records the rules, manually enters totals for checked-in players, and publishes the ranking | Organizer records the rules and manually enters team names and totals. |

The committee owns publication. Double Peoria selections are not shown during play. CSV and copy-only LINE summaries are available for completed results; the app does not send messages to LINE. Match Play records agreed hole outcomes; it does not infer Match Play winners from unsigned Stroke Play cards.

Primary references: [R&A Rule 3](https://www.randa.org/en/rog/the-rules-of-golf/rule-3), [Rule 21](https://www.randa.org/en/rog/the-rules-of-golf/rule-21), [Rule 22](https://www.randa.org/en/rog/the-rules-of-golf/rule-22), [Rule 23](https://www.randa.org/en/rog/the-rules-of-golf/rule-23), [Pattana Golf Challenge regulations (System 36)](https://pattana.co.th/wp-content/uploads/2024/04/17889301.pdf#page=5), and [Compekun Double Peoria rules](https://compekun.com/en/help/51).

## Release prerequisites

Apply the new scoring migrations in filename order before releasing the web app. Team scoring relies on the earlier System 36 and Double Peoria calculation functions; team Match Play relies on its individual Match Play migration. The migrations add new storage or functions and alter existing scoring logic; they are not a command to modify existing event records.

Verify each format in an isolated test tournament including owner, participants and a nonparticipant. Retain Gross, manual Net and System 36 regression coverage.
