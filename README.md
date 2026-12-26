# Drip

**Your phone can hear a leak.** Put it near a sink or a toilet. Drip names the sound, counts the drips, and works out how many gallons a year you're losing. It's a web page, so there's nothing to install, and no sound ever leaves your phone.

**Try it: https://drip-lilac-seven.vercel.app** (no leak needed: it has real recordings you can play)

Built for [GenHacks 2026](https://genhacks-open.devpost.com/), Healthcare & Environmental track.

## Why

The [EPA](https://www.epa.gov/watersense/fix-leak-week) says the average home's leaks waste more than 9,300 gallons of water a year, and that 9% of homes leak 50 gallons or more a day. A faucet that drips once a second wastes more than 3,000 gallons a year. Many leaks are quiet, or happen at night, so nobody notices.

## What it does

- **Names the sound:** a drip, running water, a flush, or no leak.
- **Counts drips** and shows drips a minute and gallons a year.
- **Watches overnight.** If water runs for 10 seconds with no flush in the 2 minutes before, Drip writes down when. It could be a toilet refilling on its own, or just a tap.
- **Checks itself.** A 60-second test compares its count with yours.

## How it works

```
microphone ──► 2 seconds of sound ──► neural network ──► "drip"
          └──► the last 22 seconds ──► find the beat  ──► 11 drips, one every 2.5 s
```

**The network** starts from [EfficientAT](https://github.com/fschmid56/EfficientAT), a small network that already learned everyday sounds from AudioSet. We gave it a new ending with four answers and fine-tuned it on 1,572 real recordings from 859 people. While training, each recording is replayed the way a phone might hear it: quieter, echoey, over a fan, through a cheap microphone.

**The counting** was the hard part. Drips bounce: one drip makes a main hit and then a few splashes. Our first version counted many splashes as drips. It passed all its tests on made-up drips, then counted 121 drips in real recordings that had 66. But a leaking faucet keeps time, like a slow clock. So Drip splits the sound into 24 bands of pitch, slides it over itself to find the shortest gap where it matches well, and counts beats. The splashes fall between beats and drop out. See [`web/js/rhythm.js`](web/js/rhythm.js).

## How good is it?

Everything here was tested on recordings by people Drip had never heard. The test recordings were kept aside until the end.

| | |
|---|---:|
| Names the sound correctly (1,529 clips from 465 people; always guessing "no leak" would get 60%) | **93%** (95% range 91% to 94%) |
| Gets drip / running water / flush / no-leak clips right | 87% / 91% / 87% / 95% |
| Counts drips (the counter alone, first 10 seconds of 9 recordings) | **66 of 66** |
| Our first version, trained and tested on the same recordings | 79%, and 121 drips counted instead of 66 |

The full tables are in [`docs/test-report.md`](docs/test-report.md). The true drip counts were read off pictures of the sound before the counter ran ([`data/drip-counts.json`](data/drip-counts.json)). Those counts use the first 10 seconds of each recording. Afterwards we played one of the nine for its full 28 seconds, and the counter got lost when the faucet slowed down. We fixed that, so that one recording is no longer a surprise to it. The count on all nine stayed 66 of 66. Played through the whole app, network included, it's 65 of 66.

The five recordings you can play on the site come from the test half too, but we picked clear ones.

**What we haven't tested:** real homes. These are recordings from the internet, plus those recordings played into a real browser as its microphone. A full night on a real phone is next.

**What fools it:**

- **False drip alarms.** When it calls a 2-second clip a drip, it's right 79% of the time. That's why the page waits for two answers in a row and shows how sure it is.
- **Frying food and fans** can sound like running water. In our live test on 329 recordings with no leak, these caused 8 of the 13 worst mistakes.
- **Some ticking clocks.** A clock keeps time too, and 3 of them were called drips.
- **Rain.** We played it 53 rain recordings. It called 37 of them "no leak", 8 running water, 5 a drip and 3 a flush.
- **Silent leaks.** If you can't hear it, neither can Drip. For a toilet, use the EPA's food coloring test.
- **Very slow drips.** It can't find a beat slower than one drip every 6 seconds.

## Run it

```bash
npm run dev            # the app, at http://localhost:4310
npm install && npm test   # tests, some of them on real recordings
```

To train it again you need [uv](https://docs.astral.sh/uv/) and ffmpeg:

```bash
npm run setup:net      # PyTorch and the pre-trained network
npm run sounds         # downloads the 2,293 recordings (2 GB)
npm run train          # about 13 minutes on an M-series Mac
npm run test:net       # the sealed test
npm run test:counts    # drip counts on real recordings
npm run export         # writes web/model/drip.onnx
```

| Where | What |
|---|---|
| `web/js/detector.js` | sound in, answers out |
| `web/js/rhythm.js` | finds the beat and counts drips |
| `web/js/brain-worker.js` | runs it all off the main thread, so no sound is missed |
| `web/js/events.js` | night mode and the toilet alert |
| `train/` | picks, downloads, trains, tests, exports |
| `data/sounds.csv` | every recording, with its creator and license |

The first version, a tiny network that only saw 38 hand-picked numbers for each clip, is at the git tag `first-version`.

## Built with

- **[FSD50K](https://zenodo.org/records/4060432)** (Fonseca et al.) and **[Freesound](https://freesound.org)**: the recordings. Only CC0 and CC BY clips. All 1,324 creators are credited in [`data/sounds.csv`](data/sounds.csv).
- **[EfficientAT](https://github.com/fschmid56/EfficientAT)** (Schmid et al., MIT): the pre-trained network, trained on AudioSet.
- **PyTorch** for training, **[ONNX Runtime Web](https://onnxruntime.ai)** (MIT) to run it in the browser, **[Meyda](https://meyda.js.org)** (MIT) for the drip counter's spectrum.
- **Vercel** for hosting. **Remotion** and the **Kokoro** voice (an AI voice) for the demo video.
- **Claude Code** (AI coding assistant), which wrote the code, found the recordings, and made the video.

## Sources

- EPA WaterSense, [Fix a Leak Week](https://www.epa.gov/watersense/fix-leak-week)
- USGS, [drips and gallons](https://water.usgs.gov/edu/activity-drip.html): about 1/4 mL a drip. At that size, one drip a second is about 2,080 gallons a year. The EPA's 3,000 means bigger drips, so Drip lets you measure your own.

MIT license for the code. Recordings keep their own licenses.
