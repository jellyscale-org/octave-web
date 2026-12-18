import sys
from PIL import Image
import numpy as np
# Crop the cue region of each browser's shot, enlarged 3x, side by side; print the brightest text pixel in the cue.
name = sys.argv[1]
boxes = {}
for browser in ("chromium", "firefox"):
    cue = np.asarray(Image.open(f"shots/{browser}/{name}-cue.png").convert("RGB")).astype(int)
    nocue = np.asarray(Image.open(f"shots/{browser}/{name}-nocue.png").convert("RGB")).astype(int)
    diff = np.abs(cue - nocue).max(axis=2) > 6
    ys, xs = np.nonzero(diff)
    boxes[browser] = (xs.min() - 6, ys.min() - 6, xs.max() + 6, ys.max() + 6)
    text = cue[ys.min():ys.max() + 1, xs.min():xs.max() + 1].reshape(-1, 3)
    bright = text[text.sum(axis=1).argsort()[-20:]].mean(axis=0)
    print(browser, "brightest cue pixels avg RGB", bright.round(0))
images = []
for browser in ("chromium", "firefox"):
    x0, y0, x1, y1 = boxes[browser]
    crop = Image.open(f"shots/{browser}/{name}-cue.png").convert("RGB").crop((x0, y0, x1, y1))
    images.append(crop.resize((crop.width * 3, crop.height * 3), Image.NEAREST))
width = max(image.width for image in images)
sheet = Image.new("RGB", (width, sum(image.height for image in images) + 10), (40, 40, 40))
sheet.paste(images[0], (0, 0))
sheet.paste(images[1], (0, images[0].height + 10))
sheet.save(f"look-{name}.png")
