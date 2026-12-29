# 365 Savings Tracker

A personal tracker for the 365-number savings challenge. Pick any unused number from 1 to 365, deposit
that many rupees, and confirm it. Completing every number saves ₹66,795.

**Live app:** https://savings-365-tracker.vercel.app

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
- `src/integrations/`: reads PDF, Excel (.xlsx) and CSV statements on the device
- `src/domain/importMatch.ts`: pairs statement rows with challenge numbers
- `src/components/`: screens

## Where the money goes

By default the app assumes a Slice atom. An atom shares the Slice account's UPI ID, so it cannot be paid directly: the app
asks you to move the amount inside Slice, and suggests only bank payments that name an atom. For a separate account,
choose **Settings → Where you save → A separate bank account, by UPI**.

## Pay with UPI

Save your savings account's UPI ID in Settings. A chosen number then shows a QR code with the amount filled in, which a phone
can save as an image to open in a UPI app's scanner, and buttons to copy the UPI ID or an optional mobile number. You
approve the payment with your PIN in the UPI app, then confirm the deposit here. The app never moves money itself and cannot see whether a payment went through. Slice and PhonePe
declined direct payment links to a personal UPI ID, so that link is only a last option.

## Tech stack

React 19 and TypeScript, built with Vite and styled with Tailwind CSS. Vitest for tests, pdf.js to read PDF statements,
qrcode-generator for QR codes, Google Identity Services and the Gmail API for optional email checks. It is an installable
web app (PWA) with no server or database: records are in the browser's local storage. Hosted on Vercel.

## Statement import

Download a PDF, Excel (.xlsx) or CSV statement from any bank and choose it on the Import screen. (In Slice: **Accounts →
Passbook → Download Statement**.) The
file is read in the browser and never uploaded or stored; only the rows you confirm are saved. The reader
handles common bank layouts, but has been tested only with made-up statements, not real ones. Scanned pages cannot be read.

## Gmail

Finds statement files (last 400 days) and payment emails (last 60 days) from the banks you name, and reads
them in the browser. Signing in does not create an account or sync records between devices. It uses
Google's read-only Gmail permission. Each account's access token lasts about an
hour and is kept with its address in the browser tab's session storage, so a refresh does not sign you out. Closing the
tab or tapping Disconnect removes it.

To use more than one Gmail, tap **Add another Gmail** on the Import screen. All connected accounts are checked together,
and an email forwarded between them counts once.

The client ID is built in (`src/integrations/gmail.ts`) and works only from the addresses listed for it in
Google Cloud, under **Google Auth Platform → Clients**. Add `http://localhost:5173` there to sign in during
development. While the Google app is in testing mode, only its listed test users can sign in.

To use another project, enable its Gmail API, create a **Web application** client ID, and set
`VITE_GOOGLE_CLIENT_ID` in `.env.local` or on the host.

## Status

Built: landing page (at the plain address), dashboard, number board, monthly calendar, manual confirmation, history, edit and undo with a change log, CSV export,
backup and restore, phone install, UPI payment links, and statement import.

Not built: sign-in and cloud sync, reports, pausing, and multiple challenge years. There is no direct bank
connection.
