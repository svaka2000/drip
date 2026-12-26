#!/bin/sh
# Python for training, plus the pre-trained network Drip starts from.
set -e
uv venv --python 3.12 .venv
uv pip install --python .venv/bin/python -r requirements.txt
[ -d .efficientat ] || git clone https://github.com/fschmid56/EfficientAT.git .efficientat
git -C .efficientat checkout -q a425fdce92572e602a1d5634799bd9f1f2efa806
