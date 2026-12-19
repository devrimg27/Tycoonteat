# Mobile app: building and releasing

The Android and iOS apps are the web client (`apps/web`) wrapped with Capacitor 7. The native
projects live in `apps/web/android` and `apps/web/ios`; `apps/web/capacitor.config.ts` holds the
app id (`com.tycoonteat.zenginler`), the name ("En Zenginler") and the plugin settings.

## What the wrapper does

- **Landscape only**: `android:screenOrientation="sensorLandscape"` in `AndroidManifest.xml`,
  landscape left/right only in `ios/App/App/Info.plist` (phone and iPad).
- **Safe areas**: `viewport-fit=cover`, and the app shell pads itself with
  `env(safe-area-inset-*)`, so notches and the home bar never cover the HUD, menu or ticker.
- **Splash screen**: shown from launch until the first screen is drawn (`bridge.ready()` hides
  it; `launchAutoHide: false`).
- **Android back button**: closes the newest open layer (card, inbox, "sen yokken"), then goes
  up one level, then to Şehrim. On Şehrim it sends the app to the background
  (`src/native/back.ts`).
- **Coming back** (`src/components/AwayCard.tsx`): on resume the game is fetched from the server
  at once and the "sen yokken" card sums up what changed. If the system closed the app in the
  background, the game kept on the device at pause is compared with the server's on the next
  start. The e2e test `resume.spec.ts` checks the card is up within 2 seconds.
- **Construction notices** (opt-in, Şirketim → Hesap → Bildirimler): when the app goes to the
  background, one local notice per running site is scheduled at the real time it finishes;
  coming back cancels them. Android 13+ asks the `POST_NOTIFICATIONS` permission when the
  player turns them on.

## Which server the app talks to

`pnpm --filter @tycoon/web app:build` builds the web part into `apps/web/dist-app` and copies it
into both native projects (`cap sync`).

- **With `VITE_API_URL`** (e.g. `VITE_API_URL=https://api.example.com/api`): the app is the real
  client of that game server, the same code as the web build. The server must allow the app's
  origins in CORS (`capacitor://localhost` on iOS, `https://localhost` on Android).
- **Without it**: the app is the on-device build (`apps/web/demo`), the same game on the in-app
  server the web preview uses, kept on the phone. This is what the debug APK ships today, because
  no game server is deployed yet. Shared markets, the rich list and tenders are a single-player
  copy in this build.

## Builds

Requirements: Node 22 and pnpm 10; JDK 21 and the Android SDK (platform 35, build-tools 35) for
Android, with `ANDROID_HOME` set or `apps/web/android/local.properties` holding `sdk.dir=…`;
macOS with Xcode 16 for iOS.

```
cd apps/web
pnpm app:icons        # optional: redraw the placeholder icons and splash screens
pnpm android:debug    # → android/app/build/outputs/apk/debug/app-debug.apk
pnpm ios:sim          # macOS only → ios/App/build/Build/Products/Debug-iphonesimulator/App.app
```

Install the debug APK with `adb install -r app-debug.apk`, or copy it to the phone and open it
(Android asks to allow installs from that source once). Install the simulator build with
`xcrun simctl install booted ios/App/build/Build/Products/Debug-iphonesimulator/App.app`.

The debug APK is signed with the Android debug key that the SDK creates on the build machine. It
is fine for testing, but cannot be uploaded to Google Play, and an APK signed by another machine's
debug key will not install over it without uninstalling first.

## Release signing (not done here)

No release keys exist in this repository and none must ever be committed. Signing is done by
the person who owns the store accounts, on their own machine or in CI with secrets.

### Android (Google Play)

1. Create an upload key once, and keep it and its passwords in a password manager:
   `keytool -genkeypair -v -keystore upload.jks -alias upload -keyalg RSA -keysize 4096 -validity 10000`
2. Keep the key out of git. Pass its details to Gradle through `~/.gradle/gradle.properties` or
   CI secrets, e.g. `TYCOON_UPLOAD_STORE_FILE`, `TYCOON_UPLOAD_STORE_PASSWORD`,
   `TYCOON_UPLOAD_KEY_ALIAS`, `TYCOON_UPLOAD_KEY_PASSWORD`.
3. Add a `signingConfigs { release { … } }` block in `android/app/build.gradle` that reads those
   properties, and set `buildTypes.release.signingConfig signingConfigs.release`.
4. Raise `versionCode` and `versionName` in `android/app/build.gradle` for every upload.
5. `cd android && ./gradlew bundleRelease` → `app/build/outputs/bundle/release/app-release.aab`.
6. Upload the bundle in Play Console with Play App Signing on: Google keeps the app signing key,
   and the upload key can be reset through Play support if it is lost.

### iOS (App Store)

1. Needs an Apple Developer Program membership and a Mac with Xcode.
2. Open `ios/App/App.xcworkspace` (or `App.xcodeproj`), choose the team under Signing &
   Capabilities, keep "Automatically manage signing" on, and set the bundle id
   `com.tycoonteat.zenginler` (register it in the developer account first).
3. Raise the version and build number, then Product → Archive, and upload from the Organizer to
   App Store Connect (TestFlight first).
4. Certificates and provisioning profiles stay in the Mac's keychain or the CI's secret store,
   never in git.

### Before a store release

- Deploy the game server and build with `VITE_API_URL` pointing at it (HTTPS).
- Replace the placeholder icons and splash screens (`docs/ART.md`).
- Turn off `webContentsDebuggingEnabled` in `capacitor.config.ts`.
- Real-money purchases (for example country unlocks) must go through Google Play Billing and
  StoreKit, with receipts checked on the server. The game has no payments yet.

## Checks on a real phone

The container that built this has no Android emulator (no hardware virtualisation) and no Mac,
so these must be checked by hand on a phone:

1. The APK installs and opens with the "En Zenginler" icon; the splash screen shows, then
   Şehrim.
2. The game stays in landscape when the phone is turned; nothing sits under the notch, the
   rounded corners or the gesture bar.
3. Touch: drag and pinch-zoom the city, tap buildings and tags, scroll long screens, type in the
   negotiation and account fields (the keyboard must not hide the field).
4. Back button: closes a lot card or the inbox first, then goes up a level, then to Şehrim, then
   leaves the app; reopening keeps the game.
5. Leave the app for a few minutes (home button), come back: the "sen yokken" card appears at
   once with the days passed and the money change.
6. Swipe the app away from recent apps, open it again: the card still appears.
7. Şirketim → Hesap → Bildirimler: turn on, allow the permission; start a construction, put the
   app in the background and wait: a notice "İnşaat bitti" arrives at the finish time. Turn off:
   no more notices. Deny the permission: the card says so.
8. The city keeps a smooth frame rate on the phone; the phone does not get hot in a few minutes.
9. Turkish characters (ı, İ, ş, ğ, ü, ö, ç, ₺) render everywhere.
10. Airplane mode (online build only): an error banner shows and the game recovers when the
    network is back.
