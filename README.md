# Drip

Drip turns a phone into a leak listener. It hears dripping faucets and running toilets, counts the drips, and estimates how many gallons a year they waste. The listening happens on the phone. Audio is never uploaded or saved.

Built for [GenHacks](https://genhacks-open.devpost.com/) (Healthcare & Environmental track).

## Status

- **Phase 1 (done): recorder.** You label sounds in your home (`drip`, `running`, `flush`, `quiet`) and it saves 38 numbers per 2-second clip, then exports them as a CSV.
- **Phase 2 (built, waiting on real recordings): training.** Trains the model, tests it on rooms it never heard, and exports it for the phone.
- **Phase 3 (built, waiting on a real test): live listener.** `listen.html` labels the last 2 seconds once a second, counts drips, and estimates gallons per year. Without a trained model it runs in count-only mode.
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

## The live listener (Phase 3)

Open `listen.html` (linked from the recorder page) and tap **Start listening**.

1. **Live label.** Once a second, it turns the last 2 seconds into the same 38 numbers the recorder saves and runs `web/model.json`. Below 60% confidence it shows "not sure".
2. **Drip counter** (`web/js/counter.js`). Every frame (about 21 ms) has a spectral flux value. The counter keeps the last 1.5 seconds, takes the median as the room's baseline, and counts a drip when flux jumps well above it. A jump within 150 ms of the last drip is ignored, so a drip and its splash count once. The **Sensitivity** slider sets how far above the baseline a drip has to be.
3. **Only drips in drip seconds.** Spikes are held for a second and kept only if the model called that second `drip`. Talking and dishes don't count.
4. **Gallons per year** = drips per minute x 525,600 x mL per drip / 3,785.41. The default drip is 0.25 mL (USGS). "Measure my drip" sets your own size from 100 drips in a measuring cup.
5. **60-second test.** Counts for one minute while you count by hand, then saves both numbers on the phone. The plan's goal is within 10% at 3 drip speeds.

With no `model.json` yet, it runs in **count-only mode**: every sharp sound counts. That's fine for testing the counter at the faucet, but don't film it as the finished app.

`tests/counter.test.js` runs synthetic drips through the real Meyda code. At 0.5 to 4 drips a second in a quiet room, the count is within 10%. Two limits it shows: above about 6 drips a second, the 150 ms rule merges drips, and drips under loud running water are undercounted.

## Built with

- [Meyda 5.6.3](https://meyda.js.org/) for audio features (MIT, vendored in `web/vendor/`)
- Plain HTML, CSS and JavaScript, with no build step
- Python + scikit-learn for training (Phase 2)
- Vercel for hosting
- **Claude Code** (AI coding assistant), used to write and test the code. GenHacks requires AI tools to be listed.

## Sources

- EPA WaterSense, [Fix a Leak Week](https://www.epa.gov/watersense/fix-leak-week): household leak statistics.
- USGS, [drip calculator](https://water.usgs.gov/edu/activity-drip.html): 1/4 mL per drip.
