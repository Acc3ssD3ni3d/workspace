# EduOne Workspace - patch 4 (calendar)

Unzip INTO the project root (eduone-workspace/), choose "replace" for the
existing file. No new packages, no migration. Then `npm run dev`.

Only one file changes:  app/(app)/calendar/page.tsx

## What it does

1. The list under the calendar now shows your events and meetings together
   with holidays and festivals ("Events, holidays & festivals in <month>"),
   sorted by date. Each event line shows the time, a Meeting / Personal /
   Organisation tag and a Join Google Meet icon when the event has one.
   Turning off "Holidays & festivals" leaves just your events in the list.
2. Delete: every event you are allowed to edit has a bin icon in that list.
   It always asks "Delete this event?" first. The Delete button inside the
   event form uses the same confirmation. Deleting also removes the Google
   Calendar copy and tells the people it was shared with (that was already
   how the API worked).
   Events you cannot edit (for example Organisation events when you are not
   an editor) show no bin.
3. Events are now loaded for the month on screen. Before, the page asked for
   everything and the server stopped at 300 events, so later events could be
   missing from the list. A slow answer from a previous month/tab can no
   longer overwrite the one you are looking at.

## Notes

- The list follows the open tab: "My Calendar" shows personal events and
  meetings you created or were invited to, "Organisation Calendar" shows
  organisation events and meetings sent to everyone. A meeting made for
  everyone therefore appears on the Organisation tab, not My Calendar.
- No API changes: DELETE /api/events already existed.
