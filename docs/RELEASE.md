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

- **With `VITE_UPDATE_KEY` too** (the "Güncelleme kodu" that `sunucu/2-ADRES.bat` shows): the app
  also updates its web part from that server; see "Updates without the store". Every build that goes
  to a store needs both.

## Updates without the store

A new version of the game is an update of the server pack: the owner runs `1-KUR.bat`, which
rebuilds the servers, the web game and the phone app's web part together. Phones take the last one
by themselves (`apps/web/src/native/updater.ts`, `@capgo/capacitor-updater` in manual mode; nothing
is sent to Capgo's service).

- **Making it**: `sunucu/web.Dockerfile` builds the app for the owner's address, and the one-off
  service `guncelleme` packs and signs it (`apps/web/scripts/update.ts`) into
  `https://<address>/app/update.json` and a zip beside it. An unchanged app keeps its version. Only
  with a fixed address.
- **Taking it**: at the start, and on coming back after 30 minutes, the app reads `update.json`,
  checks the ECDSA P-256 signature with the key built into it, and downloads a newer version in the
  background; the plugin refuses a zip with another SHA-256. It starts at the next opening, or at once
  with "Şimdi yenile". An older version is never taken.
- **Undoing it**: a version that has shown no screen after 20 seconds is undone by the plugin. It is
  tried twice, then left alone until a newer one comes.
- **Versions that no longer fit**: the app sends its protocol (`packages/game-core/src/protocol.ts`:
  the save schema and `API_REVISION`) with every call. The server refuses an older app
  (426 `UPDATE_REQUIRED`: it updates before the game goes on; a browser reloads) and a newer one
  (503 `SERVER_OLD`: it waits). Raise `API_REVISION` when an API change would break older apps.
- **The keys**: `1-KUR.bat` makes the pair on the owner's computer. The private half stays in
  `sunucu/.env` and reaches only the signing container, which has no network. Never copy it into the
  repository or a chat. If it is lost, installed apps can only be updated through the store, with an
  app built with the new public key.

**When the store is still needed:** when anything outside the web part changes (a Capacitor plugin,
Android files, permissions, the icon). Then raise `versionCode` in `android/app/build.gradle` and
`minBuild` in `apps/web/native.json` to it, and list the changed plugins there (a unit test
compares the list with `package.json`). Put the new app in the store first and update the server once
it can be downloaded: from then on older apps ask their players to go to the store.

Google Play forbids apps that replace their own native code outside the store; web code run in a web
view is excepted, as long as it does not break the store's other rules. Apple's rule is alike.
Read both again before the release, and keep purchases on the store's billing in every update.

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

- Deploy the game server (on the owner's computer: `sunucu/KURULUM.md`) and build with
  `VITE_API_URL` pointing at it (HTTPS) and `VITE_UPDATE_KEY`, both from `2-ADRES.bat`.
- Replace the placeholder icons and splash screens (`docs/ART.md`).
- Turn off `webContentsDebuggingEnabled` in `capacitor.config.ts`.
- Purchases and rewarded ads: set up as in "Store and ads" below. Until then the server refuses
  every purchase (`STORE_DISABLED`) and the app shows Google's sample test ads.

## Store and ads

Purchases go through Google Play Billing (`@capgo/native-purchases`); rewarded ads through AdMob
(`@capacitor-community/admob`). The app never grants anything itself: it sends the Play purchase
token to `POST /api/store/purchase`, and the server looks it up with the Google Play Developer
API, grants it to the main game once per token, then consumes it (repeatable products) or
acknowledges it (the starter pack and boosts for good). A purchase the game refuses is left
unacknowledged, and Google refunds it after three days.

### Google Play Console

1. Create the app with the package name `com.tycoonteat.zenginler`.
2. Monetize → Products → In-app products: create one managed product per id in
   `packages/economy/src/store.ts` (`PRODUCTS`), with the prices from `economy.config.ts`:
   `boost_patron_15|30|60|120|240|perm`, the same for `builder` and `sales`, `gold_80`,
   `gold_450`, `gold_1000`, `gold_2800` and `starter_pack`; and the province packs
   `province_small`, `province_medium`, `province_large` (₺4,99 / ₺9,99 / ₺19,99) and the region
   packs `region_marmara`, `region_ege`, `region_akdeniz`, `region_ic-anadolu`,
   `region_karadeniz`, `region_dogu-anadolu`, `region_guneydogu-anadolu` (₺49,99 each). Province
   and region packs are consumed after the grant, so they can be bought again for another
   province. The app sends the chosen province with a province pack (`target` in
   `POST /api/store/purchase`); the server refuses a province of another size (`BAD_TARGET`), a
   province already open (`ALREADY_OWNED`), and a region with every province open.
   Also create `country` (₺29,99), one country of the player's choice, consumed after the grant in
   the same way; its `target` is the country's id (for example `jp`). A province pack bought while a
   country abroad is on screen opens a province of that country.
   And create `waste` (₺14,99), which opens the waste business in the main game; it is consumed
   after the grant, and the server refuses it once the business is open (`ALREADY_OWNED`).
3. Create a Google Cloud service account, enable the Google Play Android Developer API, and in
   Play Console → Users and permissions invite the service account with "View financial data"
   and "Manage orders and subscriptions".
4. Give the server, as environment variables (never commit them):
   - `PLAY_PACKAGE_NAME=com.tycoonteat.zenginler`
   - `PLAY_SERVICE_ACCOUNT_JSON=` the service account's key file (the whole JSON).
     Without both, the store is off (`GET /api/config` answers `store: false`).
5. Add licence testers (Play Console → Settings → License testing) to buy without being charged.

### AdMob

1. Create the AdMob app and a rewarded ad unit.
2. Put the AdMob app id in `apps/web/android/app/src/main/res/values/strings.xml`
   (`admob_app_id`; Google's sample id is there now) and build with
   `VITE_ADMOB_REWARDED_ID=<your rewarded unit id>`. Without it the app shows Google's sample
   unit in test mode. Put it in `apps/web/.env.production` and commit that file (the id is public):
   updates are built on the owner's computer, and would bring the test ads back without it.
3. In the ad unit's settings turn on server-side verification with the callback URL
   `https://<your server>/api/ads/reward`. The app sends the account id as the user id and the
   reward kind (`cash` or `patron`) as custom data. The server checks Google's ECDSA signature
   with the keys at `ADMOB_KEYS_URL` (default Google's published list) and pays each transaction
   once.

### iOS

App Store purchases are not supported yet: the server answers `PLATFORM_UNSUPPORTED` to them.
StoreKit receipts need App Store Server API keys, which this project does not have.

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
10. Updates (online build only): change something visible, update the server pack, open the app:
    "Yeni sürüm hazır" shows; close and open it: the change is there. Then, on a test server, publish
    an app whose `index.html` has no script: the phone comes back to the version before by itself.
    A new player's start screen and the offline card must not stay under the splash screen.
11. Airplane mode (online build only): an error banner shows and the game recovers when the
    network is back.
