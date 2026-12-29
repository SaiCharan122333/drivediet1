# DriveDiet

DriveDiet helps people review files they choose from Google Drive or a folder on their device.

## What works

- Scan a chosen device folder in browsers that support the File System Access API.
- In browsers with folder picker but no write access, scan files in review-only mode.
- Choose multiple files in Google Drive with Google's Picker.
- Find exact-content duplicates within each source, highlight files at least 100 MB, and list files that have not been updated for more than six months.
- Review a specific set of files before moving Drive files to Trash or deleting device files.
- Download a CSV review list.

DriveDiet does not store scan results or file contents on a server. Google Drive access is limited to files the user chooses in Google Picker. Device file contents are read in the browser only when a duplicate check needs them. Google Drive file contents are not downloaded; Drive's checksum is used where available. Google Docs editor files can have no size or checksum in the Drive API.

Device deletion uses the browser's folder write permission and permanently removes checked files from the chosen folder. The app checks that each file still matches the scan before removal. Google Drive cleanup moves checked files to Trash, where they can be restored for up to 30 days. DriveDiet never empties Trash.

## Google Drive setup

Google Drive actions stay unavailable until the public browser identifiers below are configured.

1. In Google Cloud Console, create or choose a project.
2. Enable **Google Picker API** and **Google Drive API**.
3. Create an API key. Restrict it to the Picker API and Drive API, and to the production website plus https://docs.google.com/* as website referrers.
4. Create an OAuth client ID for a **Web application**. Add the production website origin to **Authorized JavaScript origins**. Add http://localhost:8000 too if using a local web server.
5. Set up the OAuth consent screen. DriveDiet asks only for drive.file, which gives access to files the user chooses in Google Picker. For external users, follow Google's current app verification requirements.
6. Copy the OAuth client ID, API key, and Google Cloud project number into config.js:

   ~~~js
   window.DriveDietConfig = Object.freeze({
     googleClientId: "YOUR_WEB_CLIENT_ID",
     googleApiKey: "YOUR_RESTRICTED_API_KEY",
     googleProjectNumber: "YOUR_PROJECT_NUMBER"
   });
   ~~~

The client ID, API key, and project number are visible to website visitors. The API key must be restricted in Google Cloud Console. Do not put a client secret or refresh token in this static site.

## Run locally

Use a local web server so the browser's secure file APIs are available. For example, run a static server from this folder and open its local HTTPS or localhost address. The direct device cleanup flow requires a browser that supports showDirectoryPicker() and folder write permission.

## Publish with Vercel

Import the SaiCharan122333/DriveDiet GitHub repository. Use the repository root as the project root and the **Other** framework preset. No build command is needed. Add the production Vercel origin to the OAuth client and the API key website restrictions before sharing Google Drive features with others.
