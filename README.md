# 365 Savings Tracker

A personal tracker for the 365-number savings challenge. Pick any unused number from 1 to 365, deposit
that many rupees, and confirm it. Completing every number saves ₹66,795.

## Run it

Needs Node 22.12 or later.

```sh
npm install
npm run dev      # http://localhost:5173
npm test         # challenge rules, storage format and CSV
npm run build    # type check and production build in dist/
```

## Install it on a phone

Host `dist/` at the root of an HTTPS address. On Android, open it in Chrome and choose **⋮ → Add to Home
screen → Install**. On iPhone, open it in Safari and choose **Share → Add to Home Screen**. It then opens
offline too. Offline support is only active in the production build, not in `npm run dev`.

## Where data lives

Records are saved in the browser's local storage, on one device, with no sign-in. Anyone using the same
browser profile can see them. Data belongs to the exact address, so `localhost:5173` and `localhost:4173`
have separate records. Use **Settings → Download backup** regularly.

## Code map

- `src/domain/challenge.ts`: all rules and calculations, as pure functions
- `src/storage/repository.ts`: storage interface and the browser implementation
- `src/integrations/`: reads PDF and CSV statements on the device
- `src/domain/importMatch.ts`: pairs statement rows with challenge numbers
- `src/components/`: screens

## Statement import

Download a PDF or CSV statement from any bank and choose it on the Import screen. (In Slice: **Accounts →
Passbook → Download Statement**.) The
file is read in the browser and never uploaded or stored; only the rows you confirm are saved. The reader
handles common bank layouts, but has been tested only with made-up statements, not real ones. Scanned pages cannot be read.

## Gmail (optional)

Finds statement files (last 400 days) and payment emails (last 60 days) from the banks you name, and reads
them in the browser. Signing in does not create an account or sync records between devices. It uses
Google's read-only Gmail permission. The access token stays in memory and is never saved.

1. In [Google Cloud Console](https://console.cloud.google.com), create a project and enable the **Gmail API**.
2. Set up the OAuth consent screen as **External**, leave it in **Testing**, and add your Gmail address as a test user.
3. Create an OAuth client ID of type **Web application**. Under authorised JavaScript origins, add
   `http://localhost:5173` and the address of the hosted app.
4. Paste the client ID on the Import screen, which saves it in that browser. To set it for every browser instead,
   put it in `.env.local` as `VITE_GOOGLE_CLIENT_ID=...` and restart. Set the same variable on the host.

## Status

Built: landing page (at the plain address), dashboard, number board, manual confirmation, history, edit and undo with a change log, CSV export,
backup and restore, phone install, and statement import.

Not built: sign-in and cloud sync, reports, pausing, and multiple challenge years. There is no direct bank
connection.
