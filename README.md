# Drip

![Drip: your phone can hear a leak](https://drip-lilac-seven.vercel.app/cover.png)

Drip is a web page that listens for water leaks. You hold your phone near a dripping faucet and it tells you what it's hearing, counts the drips and figures out about how many gallons you're losing in a year. There's nothing to install and no sound leaves your phone.

You can try it at https://drip-lilac-seven.vercel.app. You don't need a leak, since the first button plays a real one.

I made it for [GenHacks 2026](https://genhacks-open.devpost.com/) in the Healthcare & Environmental track. There's also [a video (2:55)](https://youtu.be/rYolIEhv6Ug).

![A year of one leak in 15 seconds. The drips speed up, the water rises, and Drip's answer changes from drip to running water](https://drip-lilac-seven.vercel.app/a-year.gif)

## Things to try

1. Press "Hear a leak", wait for five drips, then press "Hear a year of it" and tap the handle. It takes the drips you just heard and speeds them up until a whole year has gone by. They turn into a stream, and the network stops saying "drip" and starts saying "running water".
2. Tap along with 10 seconds of a real leak and see if you get the same count as Drip.
3. Write the repair tag. Each hole in it is one drip, and the holes are spaced the same way the drips were. The QR code on the tag holds the whole leak, so after the repair anyone can scan it and Drip listens to that faucet again.
4. [Run the whole test](https://drip-lilac-seven.vercel.app/exam). It's all 1,529 test clips in your own browser, and you can play every one it got wrong.
5. [Turn your laptop into a leaky faucet](https://drip-lilac-seven.vercel.app/tap) that drips at a secret speed and see if Drip can figure it out.

![Four iPhone screens: the start, nine drips counted at 42 a minute, the year running with the water rising, and the repair tag](https://drip-lilac-seven.vercel.app/on-an-iphone.png)

These are from Safari in Apple's iPhone simulator.

## Why

[The EPA says](https://www.epa.gov/watersense/fix-leak-week) leaks in US homes can waste almost 1 trillion gallons of water a year, and that dripping faucets and worn toilet flappers are common causes. Some people can't hear a leak though. [More than half of Americans 75 and older](https://www.nidcd.nih.gov/health/statistics/quick-statistics-hearing) have disabling hearing loss.

So Drip shows you every drip it hears. A drop falls on the screen and a big number counts them. Nobody who's deaf or hard of hearing has tried it yet.

## How it works

```
microphone ──► 2 seconds of sound ──► neural network ──► "drip"
          └──► the last 22 seconds ──► find the beat  ──► 15 drips, one every 1.4 s
```

The network is the part that names the sound. It started as a small network called [EfficientAT](https://github.com/fschmid56/EfficientAT) that already knew everyday sounds, since it was trained on a huge set of clips called AudioSet. It got a new last layer with four answers, and then more training on 1,572 real recordings from 859 people. During training every recording gets changed to sound more like what a phone would hear, so it can be quieter, echoey, over a fan or through a cheap microphone.

Counting the drips was the hard part. Drips bounce, so one drip can make a tick, a hit and a splash. The first version passed all its tests on made-up drips, and then it counted 121 drips in real recordings that only had 66. What fixed it is that a leaky faucet keeps time, kind of like a slow clock. Drip splits the sound into 24 bands of pitch and slides it over itself to find the shortest gap where it matches well. That gap is the beat. It counts one drip for each beat, so the splashes in between don't get counted. The code for that is in [`web/js/rhythm.js`](web/js/rhythm.js).

![One real drip from a recording, slowed down. There's a tick, a hit and a splash, and then the next drip](https://drip-lilac-seven.vercel.app/one-drip.png)

## How well it works

Everything here was tested on recordings from people Drip had never heard before. Those recordings were kept aside until the end.

| | |
|---|---:|
| Names the sound correctly (1,529 clips from 465 people, and always guessing "no leak" would get 60%) | **93%** (95% range 91% to 94%) |
| The same exam in a browser, on compressed copies you can run yourself | 1,415 of 1,529 (92.5%), in Chromium and in WebKit, the engine Safari uses |
| Gets drip / running water / flush / no-leak clips right | 87% / 91% / 87% / 95% |
| Counts drips (the counter alone, first 10 seconds of 9 recordings) | **66 of 66** |
| The first version, given the same training recordings and the same test | 79%, and 121 drips counted instead of 66 |
| Figures out the leaking laptop's secret speed within 30 seconds (simulated speaker and room, not a real phone) | 24 of 24 with quiet noise, 17 of 24 with louder noise. In the other 7 it had no answer yet |

The full tables are in [`docs/test-report.md`](docs/test-report.md) and [`docs/tap-test.md`](docs/tap-test.md).

The real drip counts were read off pictures of the sound before the counter ran, and they're in [`data/drip-counts.json`](data/drip-counts.json). They use the first 10 seconds of each recording. Later one of the nine got played for its full 28 seconds, and the counter got lost when the faucet slowed down. That's fixed now, so that recording isn't a fair test anymore. It still gets 66 of 66 on all nine. With the whole app running, network included, it gets 65.

The recordings you can play on the main page are also from the test half, but they're clear ones, so the exam is the harder test.

It hasn't been tested in a real home, for a whole night, or on a real phone hearing a leak through the air. The tests used recordings from the internet, and also those recordings played into a real browser as its microphone.

## What fools it

- When it calls one 2-second clip a drip, it's right 79% of the time. That's why the page waits until its answers agree, and it shows you how sure it is.
- Frying food and fans can sound like running water. In the live test on 329 recordings with no leak, they caused 8 of the 13 worst mistakes.
- A ticking clock keeps time too, and it called 3 of them drips.
- Rain fools it sometimes. Out of 53 rain recordings it called 37 "no leak", 8 running water, 5 a drip and 3 a flush. That was a separate check, and those recordings aren't in this repo.
- It can't hear a leak that doesn't make any sound. For a toilet you can use the EPA's food coloring test.
- It can't find a beat slower than one drip every 6 seconds.
- The repair check never says "fixed". It says "Still dripping", "No drip heard in 60 seconds" (up to 180 for a slow drip), or that it isn't sure and you should listen again.

## What's already out there

Drip isn't the first thing to listen for leaks. These prices are from December 2026.

| | What it does | What it costs |
|---|---|---|
| [Sound Recognition](https://www.macrumors.com/how-to/enable-sound-recognition-apple-watch-listen/) on iPhone, [Sound Notifications](https://support.google.com/accessibility/android/answer/10092548) on Android | Tells you when water is running. No dripping sound on the list, and no count | Free |
| [Flume](https://flumewater.com/) | Straps onto the water meter and watches the whole house | About $269 |
| [Droplet](https://hydrificwater.com/) | Clamps onto the main pipe | About $214 to $249 |
| [DripTech](https://devpost.com/software/driptech), LA Hacks 2023 | An Arduino with a microphone that checks for evenly spaced drips and estimates the water wasted | A hackathon project |

Drip only needs your phone, and you can listen to a whole year of the leak. It's also tested on hundreds of recordings that you can check yourself.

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
npm run test:live -- -v   # whole recordings through the whole app, with the worst mistakes listed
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

There's no build step and no framework, so the whole site is just the `web/` folder. The first version was a tiny network that only saw 38 hand-picked numbers for each clip. It's still there at the git tag `first-version`.

## What it's made with

- The recordings are from [FSD50K](https://zenodo.org/records/4060432) (Fonseca et al.) and [Freesound](https://freesound.org). I only used CC0 and CC BY ones, and all 1,324 people who made them are credited in [`data/sounds.csv`](data/sounds.csv).
- The network started from [EfficientAT](https://github.com/fschmid56/EfficientAT) (Schmid et al., MIT).
- PyTorch did the training, and [ONNX Runtime Web](https://onnxruntime.ai) (MIT) runs the network in the browser.
- [Meyda](https://meyda.js.org) (MIT) measures the pitches for the drip counter, and [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) (MIT) makes the QR code on the tag. The font is [Overpass](https://overpassfont.org) (Open Font License).
- Vercel hosts it. The demo video was made with Remotion, and the voice in it is a computer voice called Kokoro.
- Claude Code, which is an AI coding assistant, wrote the code, found the recordings, ran the training and the tests, made the video and drafted this README.

## Sources

- EPA WaterSense, [Fix a Leak Week](https://www.epa.gov/watersense/fix-leak-week) and [bathroom faucets](https://www.epa.gov/watersense/bathroom-faucets) (2.2 gallons a minute for a standard one)
- NIDCD, [Quick Statistics About Hearing](https://www.nidcd.nih.gov/health/statistics/quick-statistics-hearing)
- USGS, [drips and gallons](https://water.usgs.gov/edu/activity-drip.html): about 1/4 mL a drip. At that size, one drip a second is about 2,080 gallons a year. The EPA says more than 3,000, which means bigger drips, so Drip lets you measure your own.

The code is under the MIT license. The recordings keep their own licenses.
