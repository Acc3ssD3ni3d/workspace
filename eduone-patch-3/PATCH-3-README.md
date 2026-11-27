# EduOne Workspace - patch 3

Unzip INTO the project root (eduone-workspace/), choose "replace" for existing
files. No new packages, no migration. Then `npm run dev`.
Delete the `.next` folder once so the new next.config.js is picked up.

## What it fixes

1. Duplicate folders (2026 / 2027 / Docs with Public + Private copies)
   - lib/drive-structure.ts (new): one automatic folder per user, merged if a
     duplicate already exists (files inside are moved, nothing is lost).
   - Other people's year / month / Docs folders are no longer listed next to
     yours. Files others made public show INSIDE your matching folder.
   - Year, month and Docs folders have no Public / Private tag, no Share
     button and cannot be made public. Files and folders inside them can.
   - Creating a folder with a name that already exists in the same place is
     refused.
2. Deleting old files: an expired Google connection (invalid_grant) no longer
   blocks Trash / Delete forever / Empty trash. The item is removed in EduOne
   and a warning says the Google copy was left in Google Drive.
   The Google error is logged without the refresh token.
3. Settings: "Name" field. Members and admins edit their own name.
   Admin > Users: pencil button edits anyone's name.
4. Admin > Users:
   - Sign-in status column: Logged in (date) / Never logged in,
     Password changed / Default password, Google connected / Reconnect /
     Not connected. New filters for each.
   - Buttons: edit name, resend invitation (new temporary password), send
     password reset link, notify to connect Google (in-app + email), set
     password. "Remind all to connect Google" at the top.
5. Settings > Google shows "Reconnect needed" when Google rejected the token.
6. User model: the password-reset fields were missing from the schema, so the
   forgot-password flow could not save its token. Added.
7. next.config.js: removes the ssh2 / cpu-features "Module not found" warnings.

## Notes

- "Default password" means passwordChangedAt is empty. Existing users who
  changed their password before this patch show "Default password" until they
  change it once more.
- Resend invitation creates a NEW temporary password (the first one is never
  stored). It does not change the Hostinger mailbox password.
- Admin-owned year folders that were public become non-public the next time
  that admin opens Drive.
- Files: see the list in the zip. Original line endings are kept.
