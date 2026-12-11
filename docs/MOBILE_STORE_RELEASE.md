# FESTRA End-to-End Mobile App Plan (Apple App Store & Google Play Store)

FESTRA is wrapped with **Capacitor 9** (`app.festra.campus`) using a native iOS & Android container connected to your live Vercel backend (`https://eventkit-psi.vercel.app`) with bundled offline recovery (`mobile-shell/`), native icons/splashes (`assets/`), haptic feedback, native camera QR permissions, native file sharing, and Safari/Chrome Custom Tab Google OAuth deep linking.

---

## 1. What Is Already Installed & Configured in This Repo

- **Capacitor Core & Platforms**: `@capacitor/core`, `@capacitor/cli`, `@capacitor/android`, `@capacitor/ios`
- **Native Device Plugins**:
  - `@capacitor/camera` — native camera permission checks (`NSCameraUsageDescription`, Android `CAMERA`) + native photo QR fallback in `GateScannerPage` & `GateScannerModal`.
  - `@capacitor/haptics` — tactile vibration on gate QR scan outcomes (`success` / `warning` / `error`).
  - `@capacitor/filesystem` + `@capacitor/share` — replaces browser `<a download>` (which fails silently inside iOS WKWebView & Android WebView) with native Share / Save sheets for certificates (PNG/SVG/CSV) and registration QR posters (`src/lib/mobileNative.ts`).
  - `@capacitor/browser` + `@capacitor/app` — opens Google OAuth in `SFSafariViewController` / Chrome Custom Tabs (bypassing Google's `403 disallowed_useragent` WebView block) and catches `app.festra.campus://auth/callback` deep links + Android hardware back button.
  - `@capacitor/status-bar` + `@capacitor/splash-screen` + `@capacitor/assets` — generated 74 Android icons/adaptive icons/splashes and 7 iOS AppIcon + light/dark splashes inside `android/` and `ios/`.
- **Cloud Build CI**: `.github/workflows/mobile-release.yml` builds Android `.aab`/`.apk` on Ubuntu and iOS `.xcarchive` on macOS (critical since iOS Xcode compilation requires macOS, not Windows).

---

## 2. One-Time Manual Accounts & External Config (Required Before Store Upload)

### A. Supabase OAuth Deep Link Allowlist (Required for Google Sign-In Inside Mobile Apps)
1. Open **Supabase Dashboard → Authentication → URL Configuration → Redirect URLs**.
2. Add:
   - `app.festra.campus://auth/callback`
   - `https://eventkit-psi.vercel.app/auth/callback`
3. Save changes.

### B. Developer Accounts
- **Google Play Console**: One-time **$25 USD** developer registration at `https://play.google.com/console`. (New personal accounts must complete a **14-day closed test with 12+ opted-in testers** before Production release.)
- **Apple Developer Program**: **$99 USD / year** at `https://developer.apple.com` (required for TestFlight & iOS App Store distribution).

---

## 3. Building & Testing Android (Google Play Store)

You can build Android locally on Windows (after installing **Android Studio** + Android SDK) OR automatically in GitHub Actions via `.github/workflows/mobile-release.yml`.

1. **Generate an Upload Keystore (once, keep offline — never commit `.jks` files)**:
   ```bash
   keytool -genkey -v -keystore festra-upload-key.jks -keyalg RSA -keysize 2048 -validity 10000 -alias festra
   ```
2. **Test on a physical Android phone**:
   ```bash
   npm run mobile:sync:android
   npm run mobile:android
   ```
   Inside Android Studio, run on USB-connected phone or build a signed `.aab`:
   **Build → Generate Signed Bundle / APK → Android App Bundle (.aab)**.
3. **Google Play Console Submission**:
   - Create App → upload `.aab` to **Internal Testing** or **Closed Testing**.
   - Store Listing: App icon (512×512 from `assets/icon-only.png`), Feature Graphic (1024×500), 2–8 phone screenshots, Privacy Policy (`https://eventkit-psi.vercel.app/privacy`), Support Contact (`https://eventkit-psi.vercel.app/contact`).
   - Data Safety Form: Declare Email, Name, Institution, Camera usage (QR scanning only, frames processed on-device via `jsQR` and never uploaded), encrypted transit over HTTPS.

---

## 4. Building & Testing iOS (Apple App Store — iPhone & iPad)

Windows cannot run Xcode, so you have **two clean options** for the iOS `.ipa`:
1. **Using a Mac / Cloud Mac / Xcode Cloud / GitHub Actions (`macos-15`)**:
   - On Mac, clone the repo and run:
     ```bash
     npm ci
     npm run mobile:sync:ios
     npm run mobile:ios
     ```
   - In Xcode: select the `App` target → **Signing & Capabilities** → select your Apple Developer Team (bundle ID: `app.festra.campus`).
   - Optionally add **Associated Domains** capability (`applinks:eventkit-psi.vercel.app`) once your Team ID is known and host `/.well-known/apple-app-site-association` on Vercel.
   - **Product → Archive → Distribute App → TestFlight & App Store**.
2. **GitHub Actions CI**:
   - Trigger **Actions → Mobile Release (iOS & Android) → Run workflow** to produce a verified `FESTRA.xcarchive` and `.aab`/`.apk` automatically. For signed App Store auto-upload, add Apple App Store Connect API Key secrets (`APP_STORE_CONNECT_*` & distribution certificate `.p12`) to GitHub Secrets.

### Apple App Review Checklist (Avoid Rejections)
- **Guideline 4.2 (Minimum Functionality)**: FESTRA integrates native Camera QR scanning (`NSCameraUsageDescription`), native Haptics, native Share Sheets (`Certificates` / `Admit Passes`), and Safari OAuth deep links. Keep demo organizer/student test credentials inside **App Review Information → Sign-In Information** so Apple reviewers can log in immediately without needing a campus invite.
- **Privacy Strings (`Info.plist`)**: Already configured (`NSCameraUsageDescription`, `NSPhotoLibraryUsageDescription`, `NSPhotoLibraryAddUsageDescription`).
- **Privacy Policy & Support URLs**: Use `https://eventkit-psi.vercel.app/privacy` and `https://eventkit-psi.vercel.app/contact`.
