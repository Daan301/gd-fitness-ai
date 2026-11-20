# Private Android APK

This workflow packages GD Fitness AI as an installable Android app for personal use. It is a WebView wrapper around your deployed HTTPS app, so the backend must be running and reachable from your phone. It does not bundle FastAPI, your database, or Ollama into the APK.

## Build it

1. Deploy the existing app using the deployment instructions (for example, Render or your own server) and make sure the deployment has HTTPS.
2. In GitHub, open **Actions → Build private Android APK → Run workflow**.
3. Enter your deployment's HTTPS URL (for example, `https://your-app.example.com`) and run it.
4. When the workflow finishes, open the run and download the **gd-fitness-ai-private-apk** artifact.
5. Extract the ZIP on your phone, tap the APK, and allow Android to install from that source if prompted.

The artifact is a debug-signed APK, suitable for personal sideloading. It is not a Play Store release. Artifacts are retained for 14 days. Anyone who can access the repository's Actions artifacts may be able to download the APK; keep the repository private if you want to limit access.

## Privacy / personal use

The Android wrapper does not bypass the app's existing authentication. Keep login enabled and use a strong password. The APK points to the HTTPS server URL supplied at build time. The app still requires network connectivity to use server-backed features.
