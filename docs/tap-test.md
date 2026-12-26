# The leaking laptop, tested

This is a simulation, not a real phone. `node train/test_tap.js` makes the same drips the page plays (`web/js/leaker.js`) at 8 speeds, 3 times each, and gives 30 seconds of each to the same detector and network the phone runs. First the sound goes straight in, which is what the "No phone here?" button does. Then it goes through a made-up laptop speaker (nothing much below 250 Hz), a made-up small room (an echo as strong as the drip itself that takes 0.35 seconds to fade by 60 dB) and room noise that is 20 dB, then 10 dB, quieter than the drips. Real speakers, rooms and phones will be different. Played through the air on a real phone: not measured yet.

The page picks its secret between 24 and 150 drips a minute. "Right" means within 1 drip a minute of the truth. The last column is how many drips Drip counted in 30 seconds of the ticking clock. The right number there is 0.

| How it was heard | Right after 15 s | Right after 30 s | Furthest off after 30 s | Drips counted in the clock |
| --- | --- | --- | --- | --- |
| Straight in | 24 of 24 | 24 of 24 | 0.1 | 0 |
| Room, noise 20 dB below the drips | 15 of 24 | 24 of 24 | 0.3 | 0 |
| Room, noise 10 dB below the drips | 4 of 24 | 17 of 24 | no answer | 0 |

## Every miss

Drip never said a wrong speed here. Every miss is a time it had no speed to show yet.

- 24 a minute, round 1, room, noise 20 dB below the drips: Drip said nothing after 15 seconds and 24.0 after 30.
- 24 a minute, round 1, room, noise 10 dB below the drips: Drip said nothing after 15 seconds and 24.1 after 30.
- 24 a minute, round 2, room, noise 20 dB below the drips: Drip said nothing after 15 seconds and 24.1 after 30.
- 24 a minute, round 2, room, noise 10 dB below the drips: Drip said nothing after 15 seconds and 24.0 after 30.
- 24 a minute, round 3, room, noise 10 dB below the drips: Drip said nothing after 15 seconds and 24.1 after 30.
- 33 a minute, round 3, room, noise 10 dB below the drips: Drip said nothing after 15 seconds and 33.1 after 30.
- 46 a minute, round 1, room, noise 10 dB below the drips: Drip said nothing after 15 seconds and 46.0 after 30.
- 46 a minute, round 2, room, noise 10 dB below the drips: Drip said nothing after 15 seconds and 45.9 after 30.
- 60 a minute, round 1, room, noise 20 dB below the drips: Drip said nothing after 15 seconds and 60.0 after 30.
- 60 a minute, round 1, room, noise 10 dB below the drips: Drip said nothing after 15 seconds and nothing after 30.
- 60 a minute, round 2, room, noise 20 dB below the drips: Drip said nothing after 15 seconds and 60.0 after 30.
- 60 a minute, round 2, room, noise 10 dB below the drips: Drip said nothing after 15 seconds and 59.9 after 30.
- 60 a minute, round 3, room, noise 20 dB below the drips: Drip said nothing after 15 seconds and 60.0 after 30.
- 60 a minute, round 3, room, noise 10 dB below the drips: Drip said nothing after 15 seconds and 60.0 after 30.
- 78 a minute, round 1, room, noise 10 dB below the drips: Drip said nothing after 15 seconds and nothing after 30.
- 78 a minute, round 2, room, noise 10 dB below the drips: Drip said nothing after 15 seconds and 78.1 after 30.
- 78 a minute, round 3, room, noise 10 dB below the drips: Drip said nothing after 15 seconds and nothing after 30.
- 97 a minute, round 1, room, noise 10 dB below the drips: Drip said nothing after 15 seconds and nothing after 30.
- 97 a minute, round 2, room, noise 10 dB below the drips: Drip said nothing after 15 seconds and nothing after 30.
- 97 a minute, round 3, room, noise 20 dB below the drips: Drip said nothing after 15 seconds and 96.9 after 30.
- 97 a minute, round 3, room, noise 10 dB below the drips: Drip said nothing after 15 seconds and nothing after 30.
- 122 a minute, round 1, room, noise 20 dB below the drips: Drip said nothing after 15 seconds and 122.1 after 30.
- 122 a minute, round 1, room, noise 10 dB below the drips: Drip said nothing after 15 seconds and 122.0 after 30.
- 122 a minute, round 2, room, noise 10 dB below the drips: Drip said nothing after 15 seconds and 121.8 after 30.
- 122 a minute, round 3, room, noise 20 dB below the drips: Drip said nothing after 15 seconds and 121.8 after 30.
- 122 a minute, round 3, room, noise 10 dB below the drips: Drip said nothing after 15 seconds and 122.2 after 30.
- 150 a minute, round 1, room, noise 20 dB below the drips: Drip said nothing after 15 seconds and 150.1 after 30.
- 150 a minute, round 2, room, noise 10 dB below the drips: Drip said nothing after 15 seconds and nothing after 30.
- 150 a minute, round 3, room, noise 10 dB below the drips: Drip said nothing after 15 seconds and 150.3 after 30.

## Every run

Each cell is what Drip said after 15 seconds / after 30 seconds, in drips a minute, then how many drips it counted in 30 seconds. Misses are in bold.

| True speed | Round | Drips played | Straight in | Counted | Noise 20 dB below | Counted | Noise 10 dB below | Counted |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 24 | 1 | 12 | 24.1 / 24.0 | 12 | **nothing** / 24.0 | 9 | **nothing** / 24.1 | 4 |
| 24 | 2 | 12 | 24.0 / 24.0 | 12 | **nothing** / 24.1 | 8 | **nothing** / 24.0 | 4 |
| 24 | 3 | 12 | 24.1 / 23.9 | 12 | 24.1 / 24.0 | 9 | **nothing** / 24.1 | 4 |
| 33 | 1 | 17 | 33.0 / 33.0 | 17 | 33.0 / 33.0 | 17 | 32.9 / 33.1 | 11 |
| 33 | 2 | 17 | 33.0 / 33.0 | 17 | 33.0 / 33.0 | 17 | 33.0 / 33.0 | 13 |
| 33 | 3 | 17 | 33.0 / 33.0 | 17 | 32.9 / 33.1 | 15 | **nothing** / 33.1 | 5 |
| 46 | 1 | 23 | 46.0 / 46.0 | 23 | 46.0 / 46.0 | 21 | **nothing** / 46.0 | 18 |
| 46 | 2 | 23 | 45.9 / 46.0 | 23 | 45.9 / 46.2 | 21 | **nothing** / 45.9 | 15 |
| 46 | 3 | 23 | 46.0 / 46.0 | 23 | 46.0 / 46.0 | 23 | 46.0 / 46.0 | 18 |
| 60 | 1 | 30 | 59.9 / 60.0 | 30 | **nothing** / 60.0 | 15 | **nothing** / **nothing** | 0 |
| 60 | 2 | 30 | 60.0 / 60.0 | 30 | **nothing** / 60.0 | 24 | **nothing** / 59.9 | 16 |
| 60 | 3 | 30 | 59.9 / 60.0 | 30 | **nothing** / 60.0 | 24 | **nothing** / 60.0 | 7 |
| 78 | 1 | 39 | 78.0 / 78.0 | 39 | 78.0 / 77.9 | 34 | **nothing** / **nothing** | 0 |
| 78 | 2 | 39 | 78.0 / 78.0 | 39 | 78.1 / 78.0 | 30 | **nothing** / 78.1 | 11 |
| 78 | 3 | 39 | 78.1 / 78.0 | 39 | 78.1 / 78.0 | 34 | **nothing** / **nothing** | 0 |
| 97 | 1 | 48 | 97.1 / 97.0 | 48 | 97.1 / 97.1 | 38 | **nothing** / **nothing** | 0 |
| 97 | 2 | 48 | 97.1 / 97.1 | 48 | 97.1 / 97.1 | 38 | **nothing** / **nothing** | 0 |
| 97 | 3 | 48 | 97.1 / 97.1 | 48 | **nothing** / 96.9 | 32 | **nothing** / **nothing** | 0 |
| 122 | 1 | 60 | 122.0 / 122.1 | 60 | **nothing** / 122.1 | 54 | **nothing** / 122.0 | 18 |
| 122 | 2 | 60 | 122.0 / 122.0 | 60 | 122.0 / 122.0 | 60 | **nothing** / 121.8 | 12 |
| 122 | 3 | 60 | 122.0 / 122.1 | 60 | **nothing** / 121.8 | 46 | **nothing** / 122.2 | 14 |
| 150 | 1 | 74 | 150.0 / 150.1 | 74 | **nothing** / 150.1 | 67 | 150.0 / 150.1 | 61 |
| 150 | 2 | 74 | 150.1 / 150.1 | 74 | 150.1 / 150.0 | 74 | **nothing** / **nothing** | 0 |
| 150 | 3 | 74 | 150.1 / 150.0 | 74 | 150.1 / 150.3 | 62 | **nothing** / 150.3 | 18 |
