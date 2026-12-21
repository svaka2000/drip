# Drip

Drip turns a phone into a leak listener. It hears dripping faucets and running toilets, counts the drips, and estimates how many gallons a year they waste. The listening happens on the phone. Audio is never uploaded or saved.

Built for [GenHacks](https://genhacks-open.devpost.com/) (Healthcare & Environmental track).

## Status

- **Phase 1 (done): recorder.** You label sounds in your home (`drip`, `running`, `flush`, `quiet`) and it saves 38 numbers per 2-second clip, then exports them as a CSV.
- **Phase 2 (built, waiting on real recordings): training.** Trains the model, tests it on rooms it never heard, and exports it for the phone.
- **Phase 3 (built, waiting on a trained model): live detector.** Names the sound, counts drips and estimates gallons per year. Tested on made-up sounds only, never on real water.
- **Phase 4 (simple version built, not yet run on a phone): night mode.** Keeps the screen on, logs what it hears and shows a summary in the morning.

## Run it

```bash
npm run dev      # serves web/ at http://localhost:4310
npm test         # unit tests for the JavaScript code
```

The recorder is the home page. The detector is at `/listen.html`.

The microphone only works on `https://` pages or `localhost`. Add `?source=test` to the URL to use a built-in test sound instead of the mic.

## How the recorder works

1. The mic is opened with echo cancelling, noise suppression and auto gain turned **off**. Phones clean up voice by default, and that would erase quiet drips.
2. [Meyda](https://meyda.js.org/) splits the sound into frames of 1,024 samples. For each frame it computes 13 MFCCs (numbers that describe a sound's tone), loudness (`rms`), zero-crossing rate, spectral centroid and spectral flatness.
3. Drip computes spectral flux itself, which measures how much the sound changed since the last frame. Meyda 5.6.3's built-in `spectralFlux` is broken: it writes to an undeclared variable and reads negative array indexes.
4. Each 2-second clip becomes one row: the mean and standard deviation of those 18 values, plus the loudest `rms` and `flux`. That's 38 numbers.

The live detector uses the same code (`web/js/features.js`), so the numbers it sees match the numbers the model trained on.

## Training the model (Phase 2)

```bash
npm run setup:py   # once: Python 3.12 + scikit-learn in .venv (needs uv)
npm run train      # trains on data/*.csv
npm run test:py    # tests for the training code
```

`npm run train` does three things:

1. **Tests on rooms it never heard.** For each room, it trains on every *other* room and labels this one. This "leave one room out" score is the honest number, because a real home is a room the model has never heard. It's saved to `train/out/report.md`, with precision, recall, F1 and a confusion matrix.
2. **Checks the gate.** `drip` and `running` must each reach an F1 of 0.85 on unheard rooms. If they don't, record more clips and train again.
3. **Writes `web/model.json`.** The final model learns from every room. The file includes a few test inputs with scikit-learn's answers, so the phone recomputes them and refuses to load the model if its math doesn't match.

The model is a scaler plus a small neural network (one hidden layer of 32 neurons, relu, scikit-learn's `MLPClassifier`). `web/js/model.js` runs the same math in the browser, and `tests/model.test.js` checks that it matches scikit-learn to within 1e-9.

`train/fake_data.py` makes **fake** clips for testing the pipeline. Never report numbers from fake data.

## The live detector (Phase 3)

Open `listen.html`. It needs `web/model.json`, which `npm run train` writes. Until that file exists, the page says the model hasn't been trained yet.

- **Label.** Once a second it runs the model on the last 2 seconds of sound. The label only changes when a new sound wins clearly for a moment, so it doesn't flicker.
- **Drip count.** While the label is `drip`, it counts sudden jumps in the sound. "Sudden" is measured against the last 2 seconds, so a fan doesn't hide drips and a quiet room doesn't create them. Two jumps within 150 ms count as one drip.
- **Gallons per year.** Drips per minute × 525,600 × mL per drip ÷ 3,785.41. The default drip is 0.25 mL (USGS). To use your own, catch 100 drips in a measuring cup and type in the mL.
- **60-second check.** Drip counts for a minute while you count by hand. You type in your count and it shows the difference as a percent. Results stay on the phone.

The counter looks at the sound in overlapping slices, separate from the 38 numbers the model uses. Without the overlap, a short tick that falls at the edge of a slice disappears.

### How well does it count?

**On made-up sounds only.** `npm test` checks made-up drips at about 30, 60 and 120 a minute, with background noise, and requires the count to be within 10%. Real faucets still have to be checked with the 60-second check.

Known weak spots, also from made-up sounds:

- **Talking over a slow drip** adds false drips: 67–103% too many at 30 a minute. The count only runs while the label is `drip`, so this depends on the model calling speech `quiet`.
- **A very echoey room** (1.5 seconds of echo) hides 10–23% of drips at 30 a minute.
- **A tap or fan switching on** can add up to 3 drips.

## Night mode (Phase 4)

Tap **Start night mode** on the detector page with the phone plugged in. The screen stays on but dark, and Drip writes each event with its time to `localStorage`. When you stop it, you get a summary. It keeps the last 7 nights.

**Running with no flush.** If water runs for 10 seconds with no flush in the 2 minutes before it, Drip warns that a toilet may be refilling on its own. A tap left on sounds the same, so you can switch the alert off.

If the phone stops sending sound for a while, the summary says how much it missed. If the page is closed before you stop it, what it heard so far is kept and the summary says the night was cut off.

## Try it without a mic or a trained model

```bash
npm run fake-model   # trains on made-up sounds, writes web/FAKE-model.json (ignored by git)
npm run dev
```

Then open `http://localhost:4310/listen.html?source=test&model=fake`.

To choose the sounds, add `&scene=quiet:5,drip60:20,running:15`. Each part is a sound and its length in seconds. The sounds are `drip30` (any speed), `running`, `flush`, `quiet`, `fan` and `talking`.

Practice runs are marked on screen, and their results are stored apart from real ones. **Never report a number from a practice run.**

## Built with

- [Meyda 5.6.3](https://meyda.js.org/) for audio features (MIT, vendored in `web/vendor/`)
- Plain HTML, CSS and JavaScript, with no build step
- Python + scikit-learn for training (Phase 2)
- Vercel for hosting
- **Claude Code** (AI coding assistant), used to write and test the code. GenHacks requires AI tools to be listed.

## Sources

- EPA WaterSense, [Fix a Leak Week](https://www.epa.gov/watersense/fix-leak-week): household leak statistics.
- USGS, [drip calculator](https://water.usgs.gov/edu/activity-drip.html): 1/4 mL per drip.
