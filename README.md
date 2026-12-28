# DriveDiet

DriveDiet is a browser-based storage cleanup demo built from the project presentation.

## Open it

Open `index.html` in a recent browser. The sample workspace loads automatically. Use **Add files** to scan selected files or **Scan a folder** to scan a folder in browsers that support folder selection.

## What it does

- Shows a storage overview and file categories.
- Finds exact-content duplicates among imported files using a browser-side fingerprint.
- Highlights files at least 100 MB and files last updated over six months ago.
- Lets you search, sort, select, and review files before removing them from the DriveDiet workspace list.
- Saves the workspace list in this browser so it remains after a refresh.
- Adds gentle scroll reveals, hover lift/highlight feedback, a cursor glow, and floating decorative fragments. The motion turns off when the device requests reduced motion.

Selected file contents are read in the browser to calculate fingerprints. File contents are not uploaded or saved by DriveDiet. A cleanup action removes entries from the DriveDiet workspace list only; it does not delete the originals from your device or a cloud account. Connecting Google Drive, OneDrive, or another provider requires provider authentication and API setup.
