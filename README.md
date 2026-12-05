# Walking Pad Remote

A dark, single-file Bluetooth remote for the PitPat-T01 walking pad (firmware 27). No account, server, or GitHub Pages site is required.

## Download and open

On GitHub, open **Walking-Pad-Remote.html** and choose **Download raw file**. Save it on the phone and open the downloaded file in Android Chrome, not GitHub's preview. Chrome has to expose Web Bluetooth for the way Android opens the download; that path has not been verified on the phone. First tap **Connect** and check that the Bluetooth picker appears.

Test any motion with the belt empty and the physical power switch within reach. The app's Stop button is not a substitute for a physical stop. Start takes one tap once the app verifies the belt is stopped. The app starts at 1.0 km/h and offers presets of 1.5, 2.0, 2.5, 3.0 and 3.5 km/h. The final presets passed simulation; 3.5 km/h has not been tested on the physical pad.

## Activity totals

The remote estimates moving time and distance from received belt speed, not footsteps or who was on the pad. It does not fill in time across stale or missing data. The current session resets when the page reloads. Totals are stored only in this browser when available and may disappear when the browser clears data or if it denies storage. No stats are sent anywhere. Diagnostics are in the top-right menu.

## Source and checks

- `src/`: editable source of the standalone dark edition.
- `Walking-Pad-Remote.html`: generated, self-contained static page.
- `dist/`: earlier multi-file static edition with Bluetooth diagnostics. This folder is not the Pages publishing folder.
- `tests/`: simulated remote and diagnostics tests.

Run `node build.mjs` to regenerate the standalone HTML, and `node --test tests/*.test.cjs` to run the tests. No packages to install.

## Optional hosting

To publish this remote with GitHub Pages, select the `main` branch and `/docs` folder in Settings → Pages. That folder contains only the standalone remote. For personal GitHub Pages sites the published page is public. A private download does not require enabling Pages.
