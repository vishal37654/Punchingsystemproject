# Daily Gmail ingestion (Apps Script)

Scheduled ingestion runtime for Canteen Analytics (the Canteen Punching
Management System of `docs/PRD.md`). Runs as
a standalone Apps Script project owned by the designated mailbox account, on a
daily time-driven trigger, timezone `Asia/Kolkata`.

## What is here now

| File | Status | Purpose |
| --- | --- | --- |
| `Normalize.js` | Done, unit tested | Pure header, date, time, identifier and hash normalization |
| `Parse.js` | Done, unit tested | Worksheet specs, schema validation, row parsing, rejection reporting |
| `Batch.js` | Done, unit tested | Raw-table payloads, record hashing, reconciliation guard, insert chunking |
| `Config.js` | Done | Script Property contract and validation |

`Normalize.js` holds every piece of logic that can be tested without Google:

```bash
cd automation
node --test tests/normalize.test.mjs tests/parse.test.mjs tests/batch.test.mjs
```

`Parse.js` turns a worksheet — a 2D array of cell values — into records,
rejections and counts. It never reads a file and never calls Supabase, so the
Drive/XLSX reader can be swapped without touching any parsing rule.

## What is deliberately not here yet

Gmail matching, Drive/XLSX reading and the HTTP transport. Parsing, validation
and payload building are done and tested; what remains is the Google I/O at one
end and the authenticated POST at the other.

`Batch.js` takes hashing as an argument rather than importing it, so Apps Script
passes a `Utilities.computeDigest` wrapper and the tests pass Node's `crypto`.
It throws rather than build a batch whose row counts do not reconcile. They are not written yet because the rules they implement
are still unanswered (PRD 19):

- the exact sender address;
- the exact subject rule;
- the required body markers;
- the daily run time;
- whether several valid emails can arrive for one date.

Writing them now would mean inventing those values, and a wrong default would
import the wrong email silently. `Config.js` declares the keys and throws when
one is missing, so the gap fails loudly rather than guessing.

## Local tooling

Files are plain `.js`; `clasp` pushes them as `.gs`. Functions are declared at
top level because Apps Script has no module system. The
`module.exports` footer at the bottom of each file is inert under Apps Script
and exists only so `node --test` can import the same code.

## Setup, when Milestone 3 starts

1. Create a standalone Apps Script project under the approved Google account.
2. Set the project timezone to `Asia/Kolkata`.
3. Enable the Gmail and Drive advanced services.
4. Authorize the narrowest Gmail read scope that works; never request send or
   delete.
5. Add the Script Properties listed in `Config.js` (`REQUIRED_PROPERTIES`).
6. Test with a controlled test email before creating the trigger.
7. Create one daily time-driven trigger. Google fires it within a window, so the
   application must describe the schedule as approximate.

## Constraints that shape the design

- Execution limit is about 6 minutes per run, with roughly 90 minutes/day of
  trigger runtime on a consumer account. Batch the inserts, checkpoint progress
  and resume on the next run; one request per row will not finish.
- Search a rolling lookback window rather than relying on `is:unread`, so a
  delayed email is still picked up.
- Never delete or modify the source email.
- If Drive's XLSX to Sheets conversion alters any punch timestamp, abandon
  conversion and parse the workbook with a tested JavaScript XLSX library.
