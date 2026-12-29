AOS26

# Retro: receipts in the Academy app, 29 Dec 2026

An academy downloads the receipt of a paid payment as a PDF: server #227, then the app's #203 and #204.

## What went well
- The spec and a sample PDF came first, so the package, and leaving the GST number off, were settled before any code.
- One address with a 10-minute pass served both versions of the app, so moving from the browser to saving in the app needed no server change.
- The PDF was looked at before it was sent for review. The app's own font has no rupee sign, so it uses Noto Sans.

## What went wrong
- The first version opened the browser, as the Excel template does. The owner wanted it saved in the app, so the same feature was built twice in a day. The spec said that the browser saves it, but the question put to the owner didn't mention the browser.
- A server test expected quotes round the file name in the download header, and failed on GitHub the first time.
- The app's checks on a pull request don't compile the Android code, so a mistake in `MainActivity.kt` would only show after a merge. For #204 the APK workflow was started by hand on the branch.

## Added with this retro
- D-91, `CLAUDE.md` and the comments beside the address: the app gets the PDF itself.
- The app's `CLAUDE.md`: start the APK workflow on a branch that changes `android/`.

## To add
- Ask what the person sees after the tap (the browser, a saved file or a share sheet) for any new download.
- Build the APK in the app's checks when a pull request changes `android/`.

## Still open
- Nobody has downloaded a receipt on a real phone yet. Try one on Android 10 or newer, and one on Android 9 or older, where the Save screen opens.
- The Excel template of the student import still opens the browser.
