# SAHROUD TASBIH Android

This Android app wraps the published SAHROUD Tasbih web application in Android WebView.

- Application ID: `com.sahroud.tasbih`
- Minimum Android: 6.0 (API 23)
- JavaScript, DOM storage, audio playback and optional location permission are enabled.
- Android Back navigates the in-app WebView history.
- The HTML/PWA website remains unchanged and is still available at https://sahroud.github.io/A/tasbih/

Build a debug APK with:

```bash
gradle assembleDebug
```

APK output: `app/build/outputs/apk/debug/app-debug.apk`

The workflow artifact also includes the standalone HTML application source.


نسخه HTML همراه خروجی APK در artifact قرار می‌گیرد.
