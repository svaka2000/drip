// Real recordings people can try. All are CC0 (free to use), from Freesound,
// and all come from the half that Drip was tested on, never trained on.
// `sound` is what each one really is. The clock is no longer on Freesound, so
// its link goes to our own list.

export const SAMPLES = [
  { id: 'saucer-drip', name: 'A drip into a saucer', sound: 'drip', by: 'Dalibor', freesound: 34267 },
  { id: 'slow-drip', name: 'A slow faucet', sound: 'drip', by: 'odilonmarcenaro', freesound: 121546 },
  { id: 'tap', name: 'A tap left on', sound: 'running', by: 'tomattka', freesound: 401729 },
  { id: 'toilet', name: 'A toilet flushing', sound: 'flush', by: 'alienistcog', freesound: 125299 },
  { id: 'clock', name: 'A ticking clock', sound: 'quiet', by: 'higginsdj', freesound: 94209, url: 'https://github.com/svaka2000/drip/blob/main/data/sounds.csv' },
].map((s) => ({ url: `https://freesound.org/s/${s.freesound}/`, ...s, file: `samples/${s.id}.wav` }));
