# GenHacks plan: Drip

**Deadline:** Dec 26, 12:00 AM Eastern. For you that's **Friday Dec 25 (Christmas) at 9:00 PM Pacific.**
**Your target:** submit a first version by **Sun Dec 13**. Submit the final version by **Sun Dec 20**. Devpost lets you edit your entry until the deadline, so submitting early is free insurance.
**Time budget:** about 28 hours total, spread across 5 weeks.

## What the rules say

Source: [GenHacks rules](https://genhacks-open.devpost.com/rules).
- The project must be started after Nov 1. Your first commit will be after today, so you're fine.
- AI tools are allowed, but you have to **list them in the project description.** List Claude Code there.
- Judges score each project within its track first. Then they compare the top projects for overall 1st to 3rd place. So winning your track comes first.
- **Track: Healthcare & Environmental.** A water-saving project fits it, and it's likely less crowded than the AI track.
- **Judging criteria:** Impact, Technical execution ("does it work, and how much did the team build"), Creativity, and Presentation (the video and the project page).
- **What to submit:** a project page, a demo video of 3 minutes or less on YouTube or Vimeo (embedding on), a public GitHub repo, your track, and every team member.
- **Competition:** 518 people registered as of Nov 18. Most people who register never submit.

**Judging is online,** so the 3-minute video *is* your demo. Every phase below works toward clips that look good on video.

## What Drip is

A web app that runs on a phone. It listens for leaks, counts drips, and estimates gallons wasted per year. All the listening happens on the phone, and no audio is ever uploaded.

- **Sound classes:** `drip`, `running` (a faucet or a toilet refilling), `flush`, and `quiet` (anything else).
- **Stack:** one static website (HTML and JavaScript) hosted on Vercel. The phone's mic needs HTTPS, and Vercel gives you that.
  - Meyda turns sound into numbers (features).
  - A Python script trains the model with scikit-learn.
  - The trained model is saved as a JSON file that the website runs.
- **Why train in Python but run in JavaScript:** the website computes the features both times, when recording training data and when detecting. That keeps the training numbers and the live numbers identical. Python is only used to fit the weights.

---

## Phase 0: tools you're allowed to use (checked Nov 18)

Use only these APIs. Don't make up methods that "should" exist.

| What | Use | Source |
|---|---|---|
| Mic input | `navigator.mediaDevices.getUserMedia({audio: true})`, then `audioContext.createMediaStreamSource(stream)` | MDN Web Audio |
| Sound features | `Meyda.createMeydaAnalyzer({audioContext, source, bufferSize, featureExtractors, callback})`, then `.start()` | [meyda.js.org guide](https://meyda.js.org/guides/online-web-audio) |
| Feature names | `mfcc` (13 values by default), `rms`, `zcr`, `spectralCentroid`, `spectralFlatness`, `amplitudeSpectrum`. **Don't use Meyda's `spectralFlux`:** in 5.6.3 it writes to an undeclared variable and reads negative indexes. Drip computes flux itself in `web/js/features.js`. | [Meyda audio features](https://meyda.js.org/audio-features), Meyda source |
| Meyda version | `meyda@5.6.3`, the latest on npm. Pin it: `https://unpkg.com/meyda@5.6.3/dist/web/meyda.min.js` | npm |
| Model | `sklearn.neural_network.MLPClassifier`. Export `coefs_`, `intercepts_`, `classes_` and `out_activation_` to JSON. The default activation is `relu`. | [scikit-learn docs](https://scikit-learn.org/stable/modules/generated/sklearn.neural_network.MLPClassifier.html) |
| Scaling | `sklearn.preprocessing.StandardScaler`. Export `mean_` and `scale_`. | scikit-learn docs |
| Keep the screen on | `navigator.wakeLock.request("screen")`. It needs HTTPS and is released when the tab is hidden, so request it again on `visibilitychange`. Check `"wakeLock" in navigator` first. | [MDN Wake Lock](https://developer.mozilla.org/en-US/docs/Web/API/Screen_Wake_Lock_API) |

**Mistakes to avoid**
- Don't compute features in Python (librosa) for training and in JavaScript (Meyda) for detection. The numbers won't match, and the model will fail.
- Don't load Meyda without a version number.
- Don't upload audio anywhere. That breaks the privacy promise in your pitch.
- Phones can record at different sample rates. Save `audioContext.sampleRate` with every recording, and record your training data on the same phone you'll demo with.

---

## Phase 1: Recorder page (Week 1, Nov 18–22, about 3 hours) — BUILT Nov 18

**Built Nov 18:** the live page is https://drip-lilac-seven.vercel.app and the private repo is github.com/svaka2000/drip. Each clip is 38 features, not 34: flux and the max `rms`/flux were added so drips stand out. What's left for you is recording the clips.

**First:** click "Join hackathon" on [the GenHacks page](https://genhacks-open.devpost.com/). Make the GitHub repo `drip` with a first commit, which timestamps your start.

**Build:** a page with four buttons, one per class. Pressing one records 2 seconds. For each clip, average Meyda's frame features into one row: the mean and standard deviation of 13 MFCCs, `rms`, `zcr`, `spectralCentroid` and `spectralFlatness`. That's 34 numbers. Add the label and sample rate, then download all rows as a CSV.

**Record** at home with your phone:
- `drip`: a faucet barely open, at a few different speeds.
- `running`: faucets fully on, and a toilet refilling.
- `flush`: toilet flushes.
- `quiet`: talking, TV, a fan, silence.

**Done when:** the CSV has 40+ rows per class from at least **2 different rooms.**

## Phase 2: Train the model (Week 2, Thanksgiving week, about 3 hours) — BUILT Nov 18

**Built Nov 18:** `npm run train` does all of this. It tests leave-one-room-out on every room (not just one), writes `train/out/report.md`, and writes `web/model.json` with a built-in self-check. Tested on fake data only. What's left: run it on your real CSVs.

**Build:** `train/train.py`. It reads the CSV, scales the features with StandardScaler, and trains an MLPClassifier with one small hidden layer (for example, 32 neurons). Then it writes `web/model.json` with the scaler values, weights, biases and class names.
- **Test fairly.** Hold out one whole room as the test set. Never test on clips from the room you trained on. Print a confusion matrix (a table of which classes it mixes up) and the score for each class.

**Done when:** the held-out room scores at least 85% on `drip` and `running`. If it doesn't, record more clips, especially `quiet` noise, before going on.

## Phase 3: Live detection, drip counting, gallons (Week 2, about 5 hours) — BUILT Dec 21

**Built Dec 21:** `web/listen.html`, linked from the recorder. It has the live label, the drip count, gallons per year, "measure my drip" and a 60-second check. **Tested on made-up sounds only.** What's left for you:
1. Train the model on your real clips (`npm run train`). The page won't listen without `web/model.json`.
2. Run the 60-second check at 3 drip speeds and count by hand. Those are the numbers for the video.
3. Measure your own drip: catch 100 drips in a measuring cup. This matters for the video, because 60 drips a minute at 0.25 mL is about 2,080 gallons a year, while the EPA line says more than 3,000 for a drip a second. That works out to at least 0.36 mL a drip.

**Build:**
- **Live labels.** Every second, compute the same 38 features, scale them, and run the model in JavaScript. That's about 20 lines: matrix multiply, `relu`, then softmax. Show the label and confidence in big text.
- **Drip counter.** While the label is `drip`, count spikes in flux (our own `spectralFlux()` in `features.js`) or `rms` above a threshold. Ignore any spike within 150 ms of the last one so one drip isn't counted twice.
- **Gallons per year.** Use drips per minute × 525,600 × drip size in mL ÷ 3,785.41. The default drip size is 0.25 mL, from the USGS. Add a "measure my drip" button: count 100 drips into a measuring cup and type in the mL.

**Done when:** at 3 different drip speeds, the app's count over 60 seconds is within 10% of a count you do by hand. Write these numbers down, because they go in the video.

## Phase 4: Phone app and night mode (Week 3, Nov 30–Dec 6, about 5 hours) — SIMPLE VERSION BUILT Dec 21

**Built Dec 21:** night mode, the morning summary and the phantom-flush alert, all on the detector page. **Not yet run on a phone, and not deployed.** What's left for you:
1. Deploy once the model is trained.
2. Run one night in a bathroom, plugged in, with the screen facing up. Check in the morning that the summary covers the whole night.
3. Flush once with night mode on. The refill should *not* set off the alert.

**Build:**
- Deploy the site to Vercel and open it on your phone.
- Add the wake lock so the phone stays awake while plugged in overnight.
- **Night mode** logs every event with a timestamp in `localStorage` and shows a summary in the morning.
- **Phantom-flush alert:** a `running` sound that lasts 10 seconds or more with no `flush` in the 2 minutes before it means the toilet is refilling on its own.

**Done when:** the phone runs a full night in a bathroom and shows the morning summary.

## Phase 5: Real-world test, then submit v1 (Week 4, Dec 7–13, about 5 hours)

**Do:**
- Do the dye test on your toilets: a few drops of food coloring in the tank, then wait 15–20 minutes without flushing. If the color shows up in the bowl, the toilet is leaking. If none of them leak, you can make a slow leak on purpose for the demo (for example, by adjusting the flapper chain). In the video, say that you did this.
- Test in a room or house the model has never heard. Write down the real accuracy.
- Fix the worst mistake you find. Usually that means recording more `quiet` clips.

**Submit v1 by Sun Dec 13:** a rough video and a short page. Then keep improving it.

## Phase 6: Video and Devpost page (Week 5, Dec 14–20, about 6 hours)

**Video, 3:00 maximum:**
- **0:00–0:15:** a real dripping faucet in your house. On screen: "A faucet dripping once a second wastes more than 3,000 gallons a year (EPA)."
- **0:15–0:40:** the problem, using EPA numbers: the average home's leaks waste more than 9,300 gallons a year, and 9% of homes leak 50+ gallons a day.
- **0:40–1:50:** the phone demo.
  1. A faucet drip. Show the count and gallons per year.
  2. The tap off. It goes back to quiet.
  3. Talking. It stays quiet.
  4. The toilet leak and the phantom-flush alert.
  5. A screenshot of the overnight summary.
- **1:50–2:30:** how it works. Show a simple diagram, your **real** test-room accuracy table, and say "audio never leaves the phone."
- **2:30–3:00:** SDG 6, then what's next (more homes, utilities giving it out).

**Page:** Inspiration, What it does, How we built it, Challenges, Accomplishments, What we learned, What's next.
- Every fact gets a source link.
- In "Built with," list Meyda, scikit-learn, Vercel and Claude Code. The rules require listing AI tools.
- Use only real facts and real experiences. If you don't have a personal leak story, open with the EPA numbers.

**Final submit: Sun Dec 20.** Keep Dec 21–25 free as a buffer.

## If you fall behind, cut in this order
1. Night mode polish. A simple event list is enough.
2. The phantom-flush alert.
3. The phone version. Run it on your laptop and record that instead.
4. **Never cut:** the live drip count with gallons per year, the real accuracy numbers, and the video.

## How the plan hits each judging criterion
- **Impact:** EPA numbers, plus results from a real overnight test in your own home.
- **Technical execution:** a model that runs on the phone, tested in a room it never trained on, at a live public link.
- **Creativity:** using sound for leaks, and the phantom-flush idea.
- **Presentation:** a 3-minute video built around real water, and a clean page with sources.
