import json, sys
import numpy as np
from PIL import Image

browser = sys.argv[1]
geometry = json.load(open(f"shots/{browser}/geometry.json"))
for entry in geometry:
    name = entry["name"]
    cue = np.asarray(Image.open(f"shots/{browser}/{name}-cue.png").convert("RGB")).astype(int)
    nocue = np.asarray(Image.open(f"shots/{browser}/{name}-nocue.png").convert("RGB")).astype(int)
    diff = np.abs(cue - nocue).max(axis=2) > 6
    ys, xs = np.nonzero(diff)
    video = entry["video"]
    # Picture box: the video's content, contained in the element.
    ratio = entry["videoWidth"] / entry["videoHeight"]
    width = min(video["width"], video["height"] * ratio)
    height = width / ratio
    left = video["x"] + (video["width"] - width) / 2
    top = video["y"] + (video["height"] - height) / 2
    bottom = top + height
    panel = entry["panel"]
    line = [entry["cue"]["line"], entry["cue"]["snapToLines"], entry["cue"].get("lineAlign")]
    if len(ys) == 0:
        print(f"{name}: band={entry['band']} NO CUE PIXELS")
        continue
    text_bottom = ys.max() + 1
    text_top = ys.min()
    print(
        f"{name}: band={entry['band']} picture=({left:.0f},{top:.0f}) {width:.0f}x{height:.0f} "
        f"foot-expected-bottom={bottom - 0.08 * height:.1f} cue-pixels y={text_top}..{text_bottom} x={xs.min()}..{xs.max()} "
        f"gap-to-picture-foot={bottom - text_bottom:.1f}px ({(bottom - text_bottom) / height * 100:.1f}% of picture) "
        f"panel-top={panel['y']:.0f} panel-h={panel['height']:.0f} cue-above-panel={panel['y'] - text_bottom:.1f} "
        f"cue-line={line} --foot={entry['foot']} --lift={entry['lift']}"
    )
