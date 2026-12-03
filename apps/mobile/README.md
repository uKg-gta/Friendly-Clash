# Friendly Clash mobile

Android-first Expo + React Native app shell. Uses Expo SDK 56, Expo Router, TypeScript and the approved Midnight & Gold visual system.

## Local development

Requirements: Node.js 20.19+ and npm.

```bash
npm ci
npm run start --workspace @friendly-clash/mobile
```

Open the project in Expo Go or an Android emulator. For a native preview, use the EAS APK profile after the project is linked to the Expo account.

## Android preview APK

The `preview` profile in `eas.json` produces an installable APK:

```bash
cd apps/mobile
npx eas-cli@latest build --platform android --profile preview
```

After the build finishes, open the build details page on an Android device and download/install the APK. Alternatively, download the APK to a computer with Android Platform Tools and run:

```bash
adb install friendly-clash-preview.apk
```

Package ID: `com.umang.friendlyclash`. EAS project linking is account-specific and must be completed once before the first cloud build. Cloud builds consume the included Expo plan quota; do not upgrade or enable paid overages without owner approval.

## Scope

Home, Games, Friends and Profile are shell-level screens only. Authentication, friend management, online rooms, server connectivity and gameplay are deferred to later phases. The development-only style gallery is not linked from the production tab bar.
