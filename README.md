# Quran 3D · المصحف ثلاثي الأبعاد

A 3D Madinah mushaf (Hafs, 604 pages) with recitation, for phones and computers. Created by Munes Bani Fawaz.

Plain HTML, CSS and JavaScript: no build step, no packages to install, no accounts, no backend. Only the optional daily reminder uses a small server: [wird-server/README.md](wird-server/README.md).

## Run

    node dev-server.mjs        # http://localhost:8123/Quran-3D/  (reloads on every change)

## Publish on GitHub Pages

1. `node tools/stamp.mjs` after any change. It updates the offline version; without it, visitors keep the old files.
2. Push, then in the repository: Settings > Pages > Deploy from a branch > `/ (root)`.

All paths are relative, so any repository name works. `id` in `manifest.webmanifest` is `/Quran-3D/`; change it if the repository has another name.

## Android TV app

On an Android TV the site works in a browser, or as a small app with its own icon: [tv-build/quran3d-tv.apk](tv-build/quran3d-tv.apk). How to install or build it: [tv-build/README.md](tv-build/README.md).

## What comes from where

| What | Source | Where it lives |
|---|---|---|
| Pages, text, surah and juz index | [quran.ws](https://quran.ws/) release of the King Fahd Complex mushaf (1441 AH), CC BY 4.0. The Complex allows free use in websites and software | `quran/`: page files unmodified, `index.json` joined from the release's words by software; all SHA-256 checked |
| Newer page releases | cdn.quran.ws, checked at start; used only if its checks pass | browser cache |
| Tajweed colours | cdn.quran.ws, SHA-256 checked | fetched when turned on, or saved whole by the download button in Settings; shown lighter in night mode |
| Recitation and timings | [mp3quran.net](https://mp3quran.net/), then [everyayah.com](https://everyayah.com/) | streamed, or saved on the reader's device on request; never stored in this repository |
| Arabic tafsirs (al-Muyassar, al-Mukhtasar, Bayan al-Maani, an-Nafahat al-Makkiyyah), word meanings from as-Siraj, and the translations (78 in 58 languages) | [QuranEnc.com](https://quranenc.com/), unmodified; title and version shown with each translation | fetched, then kept on the device; saved whole by the download button in Settings |
| Library of more tafsirs and books of word meanings, chosen by the reader | [Quranpedia.net](https://quranpedia.net/) API, text unmodified | read ayah by ayah; a book the reader downloads is saved surah by surah, then only the surahs Quranpedia reports as corrected are read again |
| three.js (MIT), quran.ws engine (MIT), fonts (OFL) | | `vendor/` |

Update the bundled mushaf: `node tools/sync-quran.mjs`, then `node tools/stamp.mjs`. It stops if any digest or count
(604 pages, 114 surahs, 6,236 ayahs, 77,432 words) is wrong. Never edit `quran/` by hand.

Audio is streamed: complete recitations are far too large for this repository. Readers can save surahs of any reciter on their own
device (Settings > Download recitations and translations); the files are kept exactly as MP3Quran sends them. MP3Quran allows copying its material
([its statement](https://www.mp3quran.net/eng/privacy)); EveryAyah publishes no terms on its home page.

A surah that starts plays its recording from the very beginning, with whatever the reciter recorded there. Starting from another
ayah begins at that ayah, and play after a pause goes on from the same word. Recordings are never cut or joined.

The connection button in the top bar switches the app offline for testing; controls that need internet are hidden while offline. Sound controls stay when at least one surah is saved.

`CHANGELOG.md` is what the app shows under "What's new". Add each release there, in both languages.

The daily wird (`js/wird.js`, panel in `js/wird-ui.js`) is an amount a day (pages, quarters, hizbs or juz) or a khatma by a date, for the general reading or for each named one. A page counts after it has been open long enough to be read (about 20 seconds for a full page), not while a recitation plays; it moves the wird only near its place. The reminder (`js/reminder.js`) is a notification at the chosen time, sent by [the small server](wird-server/README.md) and worded on the device; it follows every change and stays quiet on days that are finished. An event in the reader's own calendar is offered as well.

Several named readings can run side by side; each keeps its own page, moves on with the page turns, and is left in place by a far jump. The last page, the readings and the bookmarks are kept on the device, so the address stays clean. A link ending in `#p=255` goes to that page once; the mushaf still starts closed if that setting is on.

## Controls

| | Phone | Computer |
|---|---|---|
| Open the mushaf | tap | click, Enter |
| Next / previous page | swipe right / left | ← / →, wheel, drag |
| Ayah menu | tap an ayah | click |
| Cinematic recitation | film button, tap to stop | film button or M, click or Esc to stop, Space pauses |
| Zoom | pinch | Ctrl + wheel, + − 0 |
| Turn the view | two fingers together | right-button drag, double-click resets |
| Play | button | Space |
| Next / previous ayah | buttons, or tap an ayah | ↓ / ↑ (recited while playing, otherwise selected) |
| TV remote | | ← / → turn the page, ↑ / ↓ go to the bars, OK opens the ayah menu |
| Also | tap a margin hides the bars | V view, N night, B bookmark, L repeat, H bars, F full screen, C close, / search |

The closed mushaf shows the credits in a scrolling frame; hovering or holding it pauses the scroll. The list is `CREDITS` in `js/i18n.js`.

## Quality and speed

Every device starts at its best quality, and a strong one stays there. Behind the loading screen the app times the graphics card and,
only if it is slow, steps down `LEVELS` in `js/book.js`: first fewer pixels while moving, then also a simple light on everything around
the pages (`setLite` in `js/scene.js`). While reading it keeps watching: lower when movement lags, higher again when it is smooth.
A page at rest is always drawn at full resolution.

With the simple light, meant for TVs and other slow devices, the pages are drawn by the processor in small slices and loaded in strips,
and they keep one size. Pages that are not on show wait until nothing moves before they are prepared, but not longer than four seconds.

## Updates

The app always runs its latest version, without asking. A new one is fetched in the background and takes over at a quiet moment: behind the loading
screen, on the closed mushaf, or while the app is out of sight. Never during a recitation or a download, or while a panel is open.

## Disclaimer

Shown in the app from the closed mushaf and from Settings; the text is `NOTICE` in `js/i18n.js`. An independent, unofficial work,
not reviewed or approved by its sources, provided as is with no warranty. The printed mushaf is the reference. Tafsir and
translations are human explanations of the meanings, not the Quran itself, and this app is not a source of fatwa.

## Rule: source data is never changed

Quran pages, tafsir and translations are shown exactly as their publisher issued them. If a text looks wrong, report it to the publisher; do not edit it here.

The only religious words written in the app itself are the shahada and the title on the closed mushaf, the basmalah on the loading screen, and page labels such as «سورة» and «الجزء».

## Code

`js/book.js` pages, turning, camera, touch · `js/scene.js` cover, lectern, light · `js/page-art.js` draws a page ·
`js/net.js` online/offline switch · `js/quran.js` all Quran data · `js/player.js` recitation · `js/recitations.js` reciters, timings and saved surahs · `js/main.js` interface · `js/i18n.js` words and credits · `sw.js` offline

## Licence

The app's own code is under the [MIT licence](LICENSE). That licence does not cover material from others, which keeps its own terms:

- `quran/`: Quran pages, surah names and other data, see [quran/NOTICE.md](quran/NOTICE.md)
- `vendor/`: three.js, the quran.ws engine and fonts, each with its licence beside it
- recitations, tafsir and translations loaded from MP3Quran, EveryAyah, QuranEnc and Quranpedia
