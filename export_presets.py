"""Export the project's verified orbit starts and saved replay for the browser."""
import base64
import json
from pathlib import Path

import numpy as np

SITE = Path(__file__).resolve().parent
SOURCE = SITE.parent / "github-final"
DATA = SITE / "dist" / "data"


def exact_start(key, name, file, mu, sigma, period, shift):
    with np.load(SOURCE / "runs" / file) as data:
        frame = data["frames"][0]
    points = np.argwhere(frame > 0)
    top, left = points.min(axis=0)
    bottom, right = points.max(axis=0) + 1
    crop = frame[top:bottom, left:right]
    return dict(
        key=key, name=name, shape=crop.shape, cells=crop.ravel().tolist(),
        rule=dict(radius=13, dt=.1, mu=mu, sigma=sigma, peaks=[1],
                  kernel="polynomial", growth="polynomial"),
        note=f"Verified orbit · {period} updates · {shift}",
    )


def main():
    DATA.mkdir(parents=True, exist_ok=True)
    source = (SOURCE / "atlas/data/seeds.js").read_text()
    catalogue = json.loads(source.split(" = ", 1)[1].strip().rstrip(";"))
    for record in catalogue:
        record["rule"]["dt"] = 1 / record["rule"].pop("time_scale")
    orbium = catalogue[0]
    presets = [
        exact_start("orbium", "Orbium", "wave-verify/m0.1503333_s0.0170000.npz",
                    .1503333, .017, 8, "5 down, 2 right"),
        exact_start("scutium", "Scutium", "species-verify/valvatus_m0.2821600_p24_y9_x5.npz",
                    .28216, .0448, 24, "9 down, 5 right"),
        exact_start("pyroscutium", "Pyroscutium", "pyroscutium-verify/orbium_m0.3490000_p33_y-14_x3.npz",
                    .349, .0605, 33, "14 up, 3 right"),
    ]
    for record in catalogue[2:]:
        record["note"] = "Catalogue seed"
        presets.append(record)
    for suffix, name, mu in [
        ("spread", "Growth peak · Spread", .132), ("local", "Growth peak · Local", .135),
        ("glide", "Growth peak · Glide", .150), ("extinct", "Growth peak · Extinction", .168),
    ]:
        presets.append(dict(orbium, key=f"mu-{suffix}", name=name, note="Same Orbium seed · only μ changes",
                            rule=dict(orbium["rule"], mu=mu, sigma=.018)))
    (DATA / "presets.js").write_text(f"window.LENIA_PRESETS = {json.dumps(presets, separators=(',', ':'))};\n")
    with np.load(SOURCE / "runs/asal-fragment/105/original.npz") as replay:
        frames = np.rint(np.clip(replay["frames"].max(axis=-1), 0, 1) * 255).astype(np.uint8)
        payload = dict(side=frames.shape[1], updates=replay["times"].tolist(),
                       frames=base64.b64encode(frames.tobytes()).decode("ascii"))
    (DATA / "splitpea.js").write_text(f"window.SPLITPEA_REPLAY = {json.dumps(payload, separators=(',', ':'))};\n")


if __name__ == "__main__":
    main()
