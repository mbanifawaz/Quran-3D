# Quran 3D · المصحف ثلاثي الأبعاد

A 3D Madinah mushaf (Hafs, 604 pages) with recitation, for phones and computers. Created by Munes Bani Fawaz.

Plain HTML, CSS and JavaScript: no build step, no packages to install, no accounts, no backend.

## Run

    node dev-server.mjs        # http://localhost:8123/Quran-3D/  (reloads on every change)

## Publish on GitHub Pages

1. `node tools/stamp.mjs` after any change. It updates the offline version; without it, visitors keep the old files.
2. Push, then in the repository: Settings > Pages > Deploy from a branch > `/ (root)`.

All paths are relative, so any repository name works. `id` in `manifest.webmanifest` is `/Quran-3D/`; change it if the repository has another name.

## What comes from where

| What | Source | Where it lives |
|---|---|---|
| Pages, text, surah and juz index | [quran.ws](https://quran.ws/) release of the King Fahd Complex mushaf (1441 AH), CC BY 4.0. The Complex allows free use in websites and software | `quran/`: page files unmodified, `index.json` joined from the release's words by software; all SHA-256 checked |
| Newer page releases | cdn.quran.ws, checked at start; used only if its checks pass | browser cache |
| Tajweed colours | cdn.quran.ws, SHA-256 checked | fetched when turned on; shown lighter in night mode |
| Recitation and timings | [mp3quran.net](https://mp3quran.net/), then [everyayah.com](https://everyayah.com/) | streamed, never stored in this repository |
| Tafsir al-Muyassar and the translations (78 in 58 languages) | [QuranEnc.com](https://quranenc.com/), unmodified; title and version shown with each translation | fetched, then kept on the device; saved whole by the download button in Settings |
| three.js (MIT), quran.ws engine (MIT), fonts (OFL) | | `vendor/` |

Update the bundled mushaf: `node tools/sync-quran.mjs`, then `node tools/stamp.mjs`. It stops if any digest or count
(604 pages, 114 surahs, 6,236 ayahs, 77,432 words) is wrong. Never edit `quran/` by hand.

Audio is streamed: complete recitations are far too large for this repository. MP3Quran allows copying its material
([its statement](https://www.mp3quran.net/eng/privacy)); EveryAyah publishes no terms on its home page.

### Opening of a recitation

When a recitation starts, or goes on after a pause, the reciter's own voice says the isti'adha and the basmalah. After a
pause the ayah starts again from its beginning. Between ayahs, on a repeat and when the reciter is changed nothing is added;
going on into the next surah has the basmalah only. At-Tawbah has the isti'adha without the basmalah, at its start and in its
middle. The switch is in Settings.

The sound is the beginning of the same reciter's recording of Al-Fatihah (or At-Tawbah) at the source. `js/istiadha.js` lists the
reciters whose recording was checked to have it; the others start as before. No voice is ever borrowed from another reciter.

The connection button in the top bar switches the app offline for testing; controls that need internet are hidden while offline.

The last page and the bookmarks are kept on the device, so the address stays clean. A link ending in `#p=255` opens that page once.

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
| Also | tap a margin hides the bars | V view, N night, B bookmark, L repeat, H bars, F full screen, C close, / search |

The closed mushaf shows the credits in a scrolling frame; hovering or holding it pauses the scroll. The list is `CREDITS` in `js/i18n.js`.

## Quality and speed

Every device starts at its best quality, and a strong one stays there. Behind the loading screen the app times the graphics card and,
only if it is slow, steps down `LEVELS` in `js/book.js`: first fewer pixels while moving, then also a simple light on everything around
the pages (`setLite` in `js/scene.js`). While reading it keeps watching: lower when movement lags, higher again when it is smooth.
A page at rest is always drawn at full resolution.

With the simple light, meant for TVs and other slow devices, the pages are drawn by the processor in small slices and loaded in strips,
and they keep one size. Pages that are not on show are only prepared while nothing moves, on every device.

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
`js/net.js` online/offline switch · `js/quran.js` all Quran data · `js/player.js` recitation · `js/istiadha.js` reciters who say the isti'adha · `js/main.js` interface · `js/i18n.js` words and credits · `sw.js` offline

## Licence

The app's own code is under the [MIT licence](LICENSE). That licence does not cover material from others, which keeps its own terms:

- `quran/`: Quran pages, surah names and other data, see [quran/NOTICE.md](quran/NOTICE.md)
- `vendor/`: three.js, the quran.ws engine and fonts, each with its licence beside it
- recitations, tafsir and translations loaded from MP3Quran, EveryAyah and QuranEnc
