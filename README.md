# St. Jude's Parish Members Directory

Neon dark-style parish directory with a public search page and a separate administrator dashboard. Google Sheets stores member records; Google Drive stores uploaded photos.

## Important: source is ready; live deployment needs your Google account
GitHub stores the source code. This app uses the Google Apps Script web-app runtime and its secure Google Sheets/Drive permissions. GitHub Pages alone cannot securely connect to your private Sheet and Drive.

## Setup (about 10 minutes)
1. Open https://script.google.com/ and create a new standalone project.
2. Copy `Code.gs` from this repository into the Apps Script editor.
3. Add an HTML file named exactly `Index`, then copy `Index.html` from this repository into it.
4. In Apps Script **Project Settings → Script properties**, add `ADMIN_PASSWORD` with a strong, unique admin password. Never place it in GitHub.
5. Run `initializeParishApp` once from the editor and approve Google Sheets/Drive permissions. It creates a Google Sheet and a Drive photo folder in your account.
6. Deploy → New deployment → Web app. Select **Execute as: Me** and access **Anyone** (or the broadest option your Google account permits). Deploy and open the URL.
7. The public directory loads first. Use **Administrator login** to enter the private dashboard.

## Included
- Public search by member, family or house name; active records only.
- Admin-only add, edit and delete; phone and address are never returned to the public page.
- Family and house information, active/inactive status, member photo upload.
- Dashboard counts, CSV export (opens in Excel), browser print / Save as PDF.
- Responsive neon dark UI.

## Privacy
- Phone and address are administrator-only fields.
- Member photos uploaded through the app are shared as anyone-with-link viewable so they can display on the public page. Upload only photos approved for publication.
- Keep the Sheet and Apps Script project private to the parish administrator.
- Use a unique admin password and do not share it with members.
