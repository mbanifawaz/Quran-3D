# Quran 3D for Android TV

A tiny app (about 130 KB) that opens https://mbanifawaz.github.io/Quran-3D/ full screen on an Android TV, with its own tile on the home screen. The site does everything, so the app is always up to date and needs the internet. It uses the TV's own "Android System WebView"; keep that updated from the Play Store.

- Back closes the open panel first, then the app. Leaving the app stops the recitation.
- Needs Android 8 or newer.

## Install

Copy `quran3d-tv.apk` to the TV and open it, or from a computer:

    adb connect TV-ADDRESS:5555
    adb install -r quran3d-tv.apk

## Build

Needs a JDK (11 or newer) and the Android SDK in `~/Android/Sdk` with `build-tools;34.0.0` and `platforms;android-33`.

    ./build.sh          # quran3d-tv.apk
    ./build.sh debug    # quran3d-tv-debug.apk, the page can be inspected from Chrome

It signs with the key named in `~/.config/quran3d-tv/key.properties` when there is one, otherwise with the usual Android debug key. An update installs over the old app only when both have the same key.
