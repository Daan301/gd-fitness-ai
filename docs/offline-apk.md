# Offline Android app (offline/)

Fully offline fitness tracker packaged with Capacitor. No server, account or network needed; data is stored in the app's local storage.

Features: workouts (sets with weight/reps/RIR, edit/delete, rest timer, history, PRs), exercise library + custom exercises, templates, nutrition (calories/macros vs targets, food log, quick foods), progress charts (body weight, weekly volume, estimated 1RM), profile/targets, JSON backup/restore.

Build: Actions → **Build offline Android APK** → Run workflow (also runs on pushes touching `offline/`, `package.json` or `capacitor.config.json`). Download artifact `gd-fitness-offline-apk` and install `app-debug.apk`.

Local checks: `npm install && npm test`.

Data from the previous minimal offline app (`gdf-offline-v1`) is migrated automatically on first launch, and old-format JSON backups can still be imported. The app ID is unchanged (`com.gdfitness.offline`), so installing over the old APK keeps its data (same debug key required, otherwise uninstall first after exporting a backup).
