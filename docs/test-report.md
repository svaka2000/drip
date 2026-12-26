# How good is Drip's network?

Trained on 1,572 recordings from 859 people. Tested on 721 recordings from
465 other people, which it had never heard. 1,529 two-second clips.

## As a phone might hear it: 92.7% right (95% range 90.8% to 94.4%)

| Sound | Precision | Recall | F1 | Clips |
|---|---:|---:|---:|---:|
| drip | 0.79 | 0.87 | 0.83 | 106 |
| running | 0.90 | 0.91 | 0.91 | 349 |
| flush | 0.90 | 0.87 | 0.89 | 150 |
| quiet | 0.96 | 0.95 | 0.95 | 924 |

Rows are the real sound, columns are what Drip said.

| | drip | running | flush | quiet |
|---|---:|---:|---:|---:|
| **drip** | 92 | 6 | 0 | 8 |
| **running** | 2 | 318 | 11 | 18 |
| **flush** | 0 | 8 | 131 | 11 |
| **quiet** | 23 | 21 | 4 | 876 |

## As recorded: 92.0% right

| Sound | Precision | Recall | F1 | Clips |
|---|---:|---:|---:|---:|
| drip | 0.84 | 0.89 | 0.86 | 106 |
| running | 0.85 | 0.91 | 0.88 | 349 |
| flush | 0.89 | 0.87 | 0.88 | 150 |
| quiet | 0.96 | 0.94 | 0.95 | 924 |

Rows are the real sound, columns are what Drip said.

| | drip | running | flush | quiet |
|---|---:|---:|---:|---:|
| **drip** | 94 | 7 | 0 | 5 |
| **running** | 3 | 317 | 11 | 18 |
| **flush** | 0 | 9 | 131 | 10 |
| **quiet** | 15 | 40 | 5 | 864 |

Precision: when Drip says this sound, how often it's right. Recall: how many of the real ones it found.
These are recordings from the internet, not a test in a home.

## The same exam in a browser

[The exam page](https://drip-lilac-seven.vercel.app/exam) runs the same 1,529 clips in your own browser. Those copies are compressed to MP3 so they download faster, which changes some close calls.

| Browser engine, on a Mac | Right | Time |
|---|---:|---:|
| Chromium | 1,415 of 1,529 (92.5%) | 7 to 9 seconds |
| WebKit, the engine Safari uses | 1,415 of 1,529 (92.5%) | 7 to 9 seconds |

The short exam, a fixed sample of 200 clips with the same mix of sounds, gets 187 of 200 (93.5%).
`train/pack_exam.py` makes the files, and `web/js/exam.js` runs them.
