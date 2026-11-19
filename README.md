# Drip

Drip turns a phone into a leak listener. It hears dripping faucets and running toilets, counts the drips, and estimates how many gallons a year they waste. The listening happens on the phone. Audio is never uploaded or saved.

Built for [GenHacks](https://genhacks-open.devpost.com/) (Healthcare & Environmental track).

## Status

- **Phase 1 (done): recorder.** You label sounds in your home (`drip`, `running`, `flush`, `quiet`) and it saves 38 numbers per 2-second clip, then exports them as a CSV.
- Phase 2: train the model.
- Phase 3: live detection, drip counting, gallons per year.
- Phase 4: phone app and night mode.

## Run it

```bash
npm run dev      # serves web/ at http://localhost:4310
npm test         # unit tests for the feature and dataset code
```

The microphone only works on `https://` pages or `localhost`. Add `?source=test` to the URL to use a built-in test sound instead of the mic.

## How the recorder works

1. The mic is opened with echo cancelling, noise suppression and auto gain turned **off**. Phones clean up voice by default, and that would erase quiet drips.
2. [Meyda](https://meyda.js.org/) splits the sound into frames of 1,024 samples. For each frame it computes 13 MFCCs (numbers that describe a sound's tone), loudness (`rms`), zero-crossing rate, spectral centroid and spectral flatness.
3. Drip computes spectral flux itself, which measures how much the sound changed since the last frame. Meyda 5.6.3's built-in `spectralFlux` is broken: it writes to an undeclared variable and reads negative array indexes.
4. Each 2-second clip becomes one row: the mean and standard deviation of those 18 values, plus the loudest `rms` and `flux`. That's 38 numbers.

The live detector will use the same code (`web/js/features.js`), so the numbers it sees match the numbers the model trained on.

## Built with

- [Meyda 5.6.3](https://meyda.js.org/) for audio features (MIT, vendored in `web/vendor/`)
- Plain HTML, CSS and JavaScript, with no build step
- Python + scikit-learn for training (Phase 2)
- Vercel for hosting
- **Claude Code** (AI coding assistant), used to write and test the code. GenHacks requires AI tools to be listed.

## Sources

- EPA WaterSense, [Fix a Leak Week](https://www.epa.gov/watersense/fix-leak-week): household leak statistics.
- USGS, [drip calculator](https://water.usgs.gov/edu/activity-drip.html): 1/4 mL per drip.
