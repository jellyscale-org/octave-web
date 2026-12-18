import sys
import numpy as np
from PIL import Image

for name in ["1280x720-shown", "844x390-shown", "390x844-shown", "1280x720-hidden", "844x390-hidden"]:
    row = [name]
    for browser in ["chromium", "firefox"]:
        cue = np.asarray(Image.open(f"shots/{browser}/{name}-cue.png").convert("RGB")).astype(int)
        nocue = np.asarray(Image.open(f"shots/{browser}/{name}-nocue.png").convert("RGB")).astype(int)
        mask = np.abs(cue - nocue).max(axis=2) > 6
        pixels = cue[mask]
        top = pixels[np.argsort(pixels.sum(axis=1))[-20:]].mean(axis=0).round().astype(int)
        row.append(f"{browser} {tuple(top)}")
    print(" | ".join(row))
