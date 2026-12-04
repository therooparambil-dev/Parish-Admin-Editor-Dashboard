# St. Jude's Parish Directory

A responsive neon-style parish directory with a public member search and a separate administrator dashboard. The Render version uses Node.js, Google Sheets for member records, and Google Drive for member photos.

## Render settings

- **Build Command:** `npm install`
- **Start Command:** `npm start`
- **Node:** 20 or newer

The application now includes `package.json`, `server.js`, and `public/index.html`. Render can build it as a Node.js web service.

## Required Google setup

1. In Google Drive, create a Google Sheet and name its first worksheet tab exactly `Members`.
2. Copy the spreadsheet ID from its URL: the text between `/d/` and `/edit`.
3. Create a Google Drive folder for parish member photos and copy its folder ID from the URL.
4. In Google Cloud Console, create a service account and enable **Google Sheets API** and **Google Drive API** for its project. Create a JSON key for that service account.
5. Share the Google Sheet with the service account email address as **Editor**.
6. Share the photo folder with the same service account email address as **Editor**.
7. In Render → your Web Service → **Environment**, add these variables:
   - `ADMIN_PASSWORD` — a strong, unique administrator password.
   - `GOOGLE_SERVICE_ACCOUNT_JSON` — the complete contents of the service account JSON key file.
   - `GOOGLE_SHEET_ID` — the spreadsheet ID.
   - `GOOGLE_DRIVE_FOLDER_ID` — the photo folder ID.
   - `GOOGLE_SHEET_TAB_ID` — worksheet numeric ID (usually `0` for the first tab; check the `gid=` value in the sheet URL).
8. Save the environment variables. Render will redeploy. Open the site and sign in using the `ADMIN_PASSWORD`.

The worksheet must be named `Members`. Its first row is created automatically with these columns: ID, Name, Family, House, Phone, Address, PhotoURL, Status, CreatedAt.

## Features

- Public search by member, family, or house name; active members only.
- Separate administrator login.
- Admin can add, edit, and delete members and upload photos.
- Phone numbers and addresses are returned only to the administrator.
- Dashboard totals, family counts, CSV export (Excel-compatible), and print / Save as PDF.
- Responsive dark neon interface.

## Privacy and deployment notes

- Do not commit service-account JSON keys or passwords to GitHub.
- Public member photos are shared as anyone-with-link viewable so they can appear in the public directory. Upload only photos approved for public display.
- Anyone with the public site URL can search active member names, family names, house names, and see uploaded photos. Do not add information that should remain private.
- Render's local filesystem is not used as the database; Google Sheets and Drive hold the persistent records and photos.
- Admin sessions are held in server memory and will be cleared when the service restarts.
