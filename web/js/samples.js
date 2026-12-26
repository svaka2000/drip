// Real recordings people can try. All are CC0 (free to use), from Freesound,
// and all come from the half that Drip was tested on, never trained on.

export const SAMPLES = [
  { id: 'slow-drip', name: 'A slow faucet', by: 'odilonmarcenaro', freesound: 121546 },
  { id: 'saucer-drip', name: 'A drip into a saucer', by: 'Dalibor', freesound: 34267 },
  { id: 'tap', name: 'A tap left on', by: 'tomattka', freesound: 401729 },
  { id: 'toilet', name: 'A toilet flushing and refilling', by: 'alienistcog', freesound: 125299 },
  { id: 'clock', name: 'A ticking clock (not a leak)', by: 'higginsdj', freesound: 94209 },
].map((s) => ({ ...s, file: `samples/${s.id}.wav`, url: `https://freesound.org/s/${s.freesound}/` }));
