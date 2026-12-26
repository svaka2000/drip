# Drip

![Drip: your phone can hear a leak](https://drip-lilac-seven.vercel.app/cover.png)

**Your phone can hear a leak.** Hold it near a dripping tap. Drip names the sound, counts the drips, and works out how many gallons a year you're losing. It's a web page, so there's nothing to install, and no sound leaves your phone.

**Try it: https://drip-lilac-seven.vercel.app** (no leak needed: the first button plays a real one)

[Watch the video (2:44)](https://youtu.be/bG2fLxX-vQo). Built for [GenHacks 2026](https://genhacks-open.devpost.com/), Healthcare & Environmental track.

![A year of one leak in 15 seconds: the drips speed up, the water rises, and the network changes its answer from drip to running water](https://drip-lilac-seven.vercel.app/a-year.gif)

## Four things to try

1. **Hear a year of it.** Press "Hear a leak", wait for five drips, then press "Hear a year of it" and tap the handle. The drips you just heard speed up until a whole year has gone by. They turn into a stream, and the network hears it too: it stops saying "drip" and starts saying "running water".
2. **Count it yourself.** Tap along with ten seconds of a real leak, then see your taps next to Drip's.
3. **Write the repair tag.** The tap writes its own repair tag. Each hole is one drip, spaced the way it fell. The code on the tag holds the whole leak, so after the repair anyone can scan it, and Drip listens to the tap again.
4. **Check my numbers.** [Run the exam](https://drip-lilac-seven.vercel.app/exam): all 1,529 test clips, in your own browser, and you can play every mistake. Or [turn a laptop into a leaking tap](https://drip-lilac-seven.vercel.app/tap) that drips at a secret speed and see if Drip can work out the number.

![Four iPhone screens: the start, nine drips counted at 42 a minute, the year running with the water rising, and the repair tag](https://drip-lilac-seven.vercel.app/on-an-iphone.png)

In Safari, in Apple's iPhone simulator.

## Why

The [EPA](https://www.epa.gov/watersense/fix-leak-week) says leaks in US homes can waste nearly 1 trillion gallons of water a year, and that dripping faucets and worn toilet flappers are common causes. Someone has to notice a leak before anyone fixes it.

Some people can't hear one. [More than half of Americans aged 75 and older](https://www.nidcd.nih.gov/health/statistics/quick-statistics-hearing) have disabling hearing loss. So Drip shows every drip it hears: a drop, a ripple and a big number. Nobody who is deaf or hard of hearing has tried it yet.

## How it works

```
microphone ──► 2 seconds of sound ──► neural network ──► "drip"
          └──► the last 22 seconds ──► find the beat  ──► 11 drips, one every 2.5 s
```

**The network** starts from [EfficientAT](https://github.com/fschmid56/EfficientAT), a small network that already knew everyday sounds from AudioSet. It got a new last layer with four answers and more training on 1,572 real recordings from 859 people. During training, each recording is replayed the way a phone might hear it: quieter, echoey, over a fan, through a cheap microphone.

**The counting** was the hard part. Drips bounce: one drip can make a tick, a hit and then a splash. The first version of Drip counted many splashes as drips. It passed all its tests on made-up drips, then counted 121 drips in real recordings that had 66. But a leaking tap keeps time, like a slow clock. So Drip splits the sound into 24 bands of pitch, slides it over itself to find the shortest gap where it matches well, and counts beats. The splashes fall between beats and drop out. See [`web/js/rhythm.js`](web/js/rhythm.js).

## How good is it?

Everything here was tested on recordings by people Drip had never heard. The test recordings were kept aside until the end.

| | |
|---|---:|
| Names the sound correctly (1,529 clips from 465 people; always guessing "no leak" would get 60%) | **93%** (95% range 91% to 94%) |
| The same exam in a browser, on compressed copies you can run yourself | 1,415 of 1,529 (92.5%), in Chromium and in WebKit, the engine Safari uses |
| Gets drip / running water / flush / no-leak clips right | 87% / 91% / 87% / 95% |
| Counts drips (the counter alone, first 10 seconds of 9 recordings) | **66 of 66** |
| The first version, trained and tested on the same recordings | 79%, and 121 drips counted instead of 66 |
| Works out the leaking laptop's secret speed within 30 seconds (simulated speaker and room, not a real phone) | 24 of 24 with quiet noise, 17 of 24 with louder noise. Every miss was "no answer yet", never a wrong speed |

The full tables are in [`docs/test-report.md`](docs/test-report.md) and [`docs/tap-test.md`](docs/tap-test.md). The true drip counts were read off pictures of the sound before the counter ran ([`data/drip-counts.json`](data/drip-counts.json)). Those counts use the first 10 seconds of each recording. Afterwards one of the nine was played for its full 28 seconds, and the counter got lost when the tap slowed down. That's fixed, so that one recording is no longer a surprise to it. The count on all nine stayed 66 of 66. Played through the whole app, network included, it's 65 of 66.

The recordings you can play on the main page come from the test half too, but they are clear ones. The exam is the harder test.

**Not tested yet:** a real home, a real phone hearing a leak through the air, or a whole night. The tests used recordings from the internet, plus those recordings played into a real browser as its microphone.

**What fools it:**

- **False drip alarms.** When it calls a single 2-second clip a drip, it's right 79% of the time. That's why the page waits until its answers agree and shows how sure it is.
- **Frying food and fans** can sound like running water. In the live test on 329 recordings with no leak, these caused 8 of the 13 worst mistakes.
- **Some ticking clocks.** A clock keeps time too, and 3 of them were called drips.
- **Rain.** Of 53 rain recordings, it called 37 "no leak", 8 running water, 5 a drip and 3 a flush.
- **Silent leaks.** If a leak makes no sound, Drip can't hear it. For a toilet, use the EPA's food coloring test.
- **Very slow drips.** It can't find a beat slower than one drip every 6 seconds.
- **The repair check** only ever says "No drip heard in 60 seconds" or "Still dripping". A slow drip can be missed, so it also says to listen again the next day.

## What already exists

Drip isn't the first thing to listen for leaks. Prices are from December 2026.

| | What it does | What it costs |
|---|---|---|
| [Sound Recognition](https://www.macrumors.com/how-to/enable-sound-recognition-apple-watch-listen/) on iPhone, [Sound Notifications](https://support.google.com/accessibility/android/answer/10092548) on Android | Tells you when water is running. No dripping sound on the list, and no count | Free |
| [Flume](https://flumewater.com/) | Straps onto the water meter and watches the whole house | About $269 |
| [Droplet](https://hydrificwater.com/) | Clamps onto the main pipe | About $214 to $249 |
| [DripTech](https://devpost.com/software/driptech), LA Hacks 2023 | An Arduino with a microphone that checks for evenly spaced drips and estimates the water wasted | A hackathon project |

What Drip adds: it runs on the phone you have, it's tested on hundreds of recordings you can check yourself, and it turns a leak you can't picture into one you can hear, print and check again.

## Run it

```bash
npm run dev               # the app, at http://localhost:4310
npm install && npm test   # 114 tests, some of them on real recordings
npm run test:tap          # the leaking laptop, simulated (about 4 minutes)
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
| `web/js/brain-worker.js` | runs both off the main thread, so no sound is missed |
| `web/js/year.js` | hear a year: speeds up the drips you just heard |
| `web/js/tag.js`, `leak-link.js`, `fix.js` | the repair tag, the link inside its code, and the repair check |
| `web/js/duel.js` | count it yourself |
| `web/js/leaker.js`, `tap.js` | the leaking laptop |
| `web/js/exam.js`, `web/exam/` | the exam that runs in your browser |
| `web/js/water.js` | the water that rises up the page |
| `web/js/events.js` | night mode and the toilet alert |
| `train/` | picks, downloads, trains, tests, exports |
| `data/sounds.csv` | every recording, with its creator and license |

There is no build step and no framework: the site is the `web/` folder. The first version, a tiny network that only saw 38 hand-picked numbers for each clip, is at the git tag `first-version`.

## Built with

- **[FSD50K](https://zenodo.org/records/4060432)** (Fonseca et al.) and **[Freesound](https://freesound.org)**: the recordings. Only CC0 and CC BY clips. All 1,324 creators are credited in [`data/sounds.csv`](data/sounds.csv).
- **[EfficientAT](https://github.com/fschmid56/EfficientAT)** (Schmid et al., MIT): the pre-trained network, trained on AudioSet.
- **PyTorch** for training, **[ONNX Runtime Web](https://onnxruntime.ai)** (MIT) to run it in the browser, **[Meyda](https://meyda.js.org)** (MIT) for the drip counter's spectrum, **[qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator)** (MIT) for the code on the tag, and the **[Overpass](https://overpassfont.org)** typeface (Open Font License).
- **Vercel** for hosting. **Remotion** and the **Kokoro** voice (a computer voice) for the demo video.
- **Claude Code** (AI coding assistant), which wrote the code, found the recordings, and made the video.

## Sources

- EPA WaterSense, [Fix a Leak Week](https://www.epa.gov/watersense/fix-leak-week) and [bathroom faucets](https://www.epa.gov/watersense/bathroom-faucets) (2.2 gallons a minute for a standard one)
- NIDCD, [Quick Statistics About Hearing](https://www.nidcd.nih.gov/health/statistics/quick-statistics-hearing)
- USGS, [drips and gallons](https://water.usgs.gov/edu/activity-drip.html): about 1/4 mL a drip. At that size, one drip a second is about 2,080 gallons a year. The EPA says more than 3,000, which means bigger drips, so Drip lets you measure your own.

MIT license for the code. Recordings keep their own licenses.
