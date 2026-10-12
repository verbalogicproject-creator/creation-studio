# Edit and export recovery

Every queued server edit is written to the browser's IndexedDB journal before it is sent. An acknowledged edit is removed. If browser storage fails, the page says that saving failed and does not send the edit; keep the page open and enable site storage.

After a tab crash or browser restart, reopening the song reads its journal. Edits based on the saved revision replay in order. Edits the server already has are removed without applying twice. Edits from an older song format stay readable in Project, Recover; they are not replayed across a migration. Discard asks first.

After a server restart, the last 200 applied keys and their replies remain on disk. A song and its receipts share an atomic write, so losing a reply cannot duplicate an edit. Older receipts may have expired; those edits are kept by branching instead of forcing them onto the saved song.

When an agent or another tab changes the song, unsaved edits go into a new song titled “(recovered)”. It starts from the saved version at their base revision, or the current song if that version is gone. The original stays intact. An edit that cannot be applied remains in the journal for Recover. The page reports the recovery.

Exports run one at a time outside the server's event loop, each in its own folder. Cancelling removes unfinished output. After an interrupted export or server restart, the job reports failure in plain words and keeps no partial files. The saved song and earlier finished exports remain. Start another export to try again.
