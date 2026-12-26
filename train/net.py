"""Drip's network: a small pre-trained sound network with a new 4-sound ending.

The start is EfficientAT's MobileNet (Schmid et al., 2023, MIT license), which
already learned from AudioSet's 2 million clips. We replace its last layer and
fine-tune the whole thing on real water recordings.

FrontEnd turns raw samples into the picture-like input the network reads (a mel
spectrogram). It's built from plain convolutions so it exports with the network.
The phone only has to hand over samples, and can't compute this step differently.
"""

import sys
from pathlib import Path

import torch
import torchaudio
from torch import nn
from torch.nn import functional as F

EFFICIENTAT = Path(__file__).resolve().parents[1] / ".efficientat"
SOUNDS = ("drip", "running", "flush", "quiet")


class FrontEnd(nn.Module):
    def __init__(self, rate=32000, n_fft=1024, window=800, hop=320, mels=128, fmax=15000):
        super().__init__()
        self.hop, self.pad = hop, n_fft // 2
        w = torch.zeros(n_fft)
        left = (n_fft - window) // 2
        w[left : left + window] = torch.hann_window(window, periodic=False)
        t = torch.arange(n_fft).float()
        k = torch.arange(n_fft // 2 + 1).float()[:, None]
        angle = 2 * torch.pi * k * t / n_fft
        self.register_buffer("cos", (torch.cos(angle) * w)[:, None])
        self.register_buffer("sin", (torch.sin(angle) * w)[:, None])
        self.register_buffer("pre", torch.tensor([[[-0.97, 1.0]]]))
        bank, _ = torchaudio.compliance.kaldi.get_mel_banks(mels, n_fft, rate, 0.0, fmax, 100.0, -500.0, 1.0)
        self.register_buffer("bank", F.pad(bank, (0, 1))[:, :, None])

    def forward(self, x):  # (batch, samples) -> (batch, 1, mels, frames)
        x = F.conv1d(x[:, None], self.pre)
        x = F.pad(x, (self.pad, self.pad), mode="reflect")
        power = F.conv1d(x, self.cos, stride=self.hop) ** 2 + F.conv1d(x, self.sin, stride=self.hop) ** 2
        mel = F.conv1d(power, self.bank)
        return (((mel + 1e-5).log() + 4.5) / 5)[:, None]


class DripNet(nn.Module):
    def __init__(self, name="mn04_as", width=0.4, dropout=0.3):
        super().__init__()
        sys.path.insert(0, str(EFFICIENTAT))
        from models.mn.model import get_model  # EfficientAT

        self.front = FrontEnd()
        self.body = get_model(width_mult=width, pretrained_name=name, num_classes=527)
        old = self.body.classifier[-1]
        self.body.classifier[-2].p = dropout
        self.body.classifier[-1] = nn.Linear(old.in_features, len(SOUNDS))

    def spectrogram(self, x):
        return self.front(x)

    def from_spectrogram(self, m):
        out = self.body(m)
        return out[0] if isinstance(out, tuple) else out

    def forward(self, x):
        return self.from_spectrogram(self.front(x))
