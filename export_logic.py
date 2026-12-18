"""Build numerical replays for the collision gates documented in the research repo."""
from concurrent.futures import ProcessPoolExecutor
from dataclasses import replace
from itertools import product
import json
from pathlib import Path
import sys

import numpy as np
from PIL import Image
from scipy.fft import next_fast_len

SITE = Path(__file__).resolve().parent
SRC = SITE.parent / "github-final"
RUNS = SRC / "runs"
OUT = SITE / "dist" / "data" / "logic"
sys.path.insert(0, str(SRC / "code"))
from automata import Lenia, catalogue_pattern, centered, load_patterns
from orbit_collision import place

GATES = {
    "xor": ("XOR", ["A", "B"], "A ⊕ B", "One glider survives when exactly one input is present. Two inputs collide and extinguish. Read the whole board."),
    "inhibit": ("INHIBIT", ["Signal", "Control"], "S ∧ ¬C", "The signal reaches the detector only when the control is absent. A head-on collision cancels both."),
    "not": ("NOT", ["A"], "¬A", "An always-present signal reaches the detector unless input A cancels it."),
    "or": ("OR", ["A", "B"], "A ∨ B", "An always-present signal collides with the first available input. Either input lets the final probe survive to the detector."),
    "and": ("AND", ["A", "B"], "A ∧ B", "Only the collision of both inputs sends a glider through the detector. A lone input travels on a different track."),
    "majority": ("Majority", ["A", "B", "C"], "A + B + C ≥ 2", "Two fixed carriers intercept incoming gliders. The downstream probe reaches the detector when at least two inputs are present."),
}


def setup(gate, bits):
    baseline = RUNS / "wave-verify/m0.1503333_s0.0170000.npz"
    with np.load(baseline) as data:
        phases = data["frames"]
    catalogue = load_patterns(SRC / "code/catalogue.json")
    _, rule = catalogue_pattern(catalogue["orbium"], mu=.1503333)
    certificate = json.loads((RUNS / "orbit-collision-wide/chain.json").read_text())
    if gate == "xor":
        spec = json.loads((RUNS / "orbit-collision/proof.json").read_text())
        side = spec["world_size"]
        first, second = place(phases, *spec["input_phases_updates"], spec["separation_units"],
                              spec["lateral_column_offset"], board=side)
        return Lenia(side, rule), bits[0]*first + bits[1]*second, 48, None, bits[0] ^ bits[1]

    if gate == "and":
        stable = RUNS / "stable-five-verify/orbium_m0.1580000_p5_y5_x2.npz"
        with np.load(stable) as data:
            frame = centered(data["frames"][0], 320)
        first = np.roll(frame, (-40, -16), (0, 1))
        second = np.roll(np.rot90(frame, 1), (4, -52), (0, 1))
        settings = replace(rule, mu=.158, sigma=.015, time_scale=5)
        return Lenia(320, settings), bits[0]*first + bits[1]*second, 125, (179, 196, 31, 49), all(bits)

    dy, dx = certificate["start_control_spacing_yx"]
    interval = certificate["time_between_encounters_updates"]
    readout = certificate["readout_updates_after_last_encounter"]
    if gate == "majority":
        grid = certificate["threshold_array"]
        guard = 284
        side = next_fast_len(854)
        offset = 80 + guard - side // 2
        signal, controls = 1, (*bits, 1)
        start_copies, expected = 2, sum(bits) >= 2
        end = 4 * interval + readout
        lo, hi = grid["probe_detector_rows"]
        left, right = grid["probe_detector_columns"]
        detector = (lo + dy + guard, hi + dy + guard + 1, left + dx + guard, right + dx + guard + 1)
    else:
        signal, controls = {"inhibit": (bits[0], bits[1:]), "not": (1, bits),
                            "or": (1, (*bits, 1))}[gate]
        n = len(controls)
        side = next_fast_len(352 + (n - 1) * dy)
        offset = 208 - side // 2
        end = (n - 1) * interval + readout
        start_copies = signal
        backward = gate == "or"
        expected = any(bits) if backward else signal and not any(controls)
        key = "last_control_detector_rows_relative_to_last_encounter_chart" if backward else "detector_rows_relative_to_last_encounter_chart"
        lo, hi = certificate[key]
        offset_y = 128 + (n - 1) * dy // 2
        detector = (lo + offset_y, hi + offset_y + 1, 0, side)

    first, second = place(phases, certificate["phase_signal"], certificate["phase_control"],
                          certificate["pair_start_separation_units"],
                          certificate["pair_lateral_column_offset"], board=side)
    state = np.zeros_like(first)
    for i in range(start_copies):
        state += np.roll(first, (offset - i*dy, offset - i*dx), (0, 1))
    for i, bit in enumerate(controls):
        if bit:
            state += np.roll(second, (offset + i*dy, offset + i*dx), (0, 1))
    assert state.max() <= 1
    return Lenia(side, rule), state, end, detector, expected


def simulate(task):
    gate, bits = task
    world, state, end, detector, expected = setup(gate, bits)
    updates = np.unique(np.rint(np.linspace(0, end, 49)).astype(int)).tolist()
    sampled = set(updates)
    frames = []
    bounds = None
    for update in range(end + 1):
        if update in sampled:
            view = np.rint(state * 255).astype(np.uint8)
            frames.append(view)
            occupied = np.argwhere(view > 1)
            if occupied.size:
                y0, x0 = occupied.min(axis=0)
                y1, x1 = occupied.max(axis=0) + 1
                current = (y0, y1, x0, x1)
                bounds = current if bounds is None else union(bounds, current)
        if update < end:
            state = world.step(state)
    output = state if detector is None else state[detector[0]:detector[1], detector[2]:detector[3]]
    mass = float(output.sum())
    assert (mass > 1e-6) == bool(expected), (gate, bits, mass, expected)
    return gate, bits, updates, detector, int(bool(expected)), bounds, frames


def union(a, b):
    return min(a[0], b[0]), max(a[1], b[1]), min(a[2], b[2]), max(a[3], b[3])


def pack(gate, cases):
    _, _, updates, detector, _, _, frames = cases[0]
    side = frames[0].shape[0]
    crops = [case[5] for case in cases if case[5] is not None]
    crop = crops[0]
    for entry in crops[1:]:
        crop = union(crop, entry)
    y0, y1, x0, x1 = crop
    if detector:
        y0, y1 = min(y0, detector[0]), max(y1, detector[1])
        if detector[3] < side:
            x0, x1 = min(x0, detector[2]), max(x1, detector[3])
    y0, y1 = max(0, y0-9), min(side, y1+9)
    x0, x1 = max(0, x0-9), min(side, x1+9)
    scale = min(1, 380 / max(y1-y0, x1-x0))
    width, height = round((x1-x0)*scale), round((y1-y0)*scale)
    mapped = None
    if detector:
        lo, hi, left, right = detector
        mapped = [(max(left, x0)-x0)/(x1-x0), (lo-y0)/(y1-y0),
                  (min(right, x1)-max(left, x0))/(x1-x0), (hi-lo)/(y1-y0)]
    images = {}
    for _, bits, _, _, output, _, snapshots in cases:
        code = "".join(map(str,bits))
        sheet = Image.new("L", (width*7, height*((len(updates)+6)//7)))
        for i, frame in enumerate(snapshots):
            tile = Image.fromarray(frame[y0:y1,x0:x1]).resize((width,height), Image.Resampling.BILINEAR)
            sheet.paste(tile, ((i%7)*width, (i//7)*height))
        filename = f"{gate}-{code}.png"
        sheet.save(OUT / filename, optimize=True)
        images[code] = {"image":filename, "output":output}
    name, inputs, expression, explanation = GATES[gate]
    return {"name":name,"inputs":inputs,"expression":expression,"explanation":explanation,
            "updates":updates,"detector":mapped,"width":width,"height":height,"cases":images}


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    index = {}
    with ProcessPoolExecutor(max_workers=6) as pool:
        for key, description in GATES.items():
            tasks = [(key, bits) for bits in product((0,1), repeat=len(description[1]))]
            index[key] = pack(key, list(pool.map(simulate, tasks)))
            print(key, "verified", len(tasks), "input rows", flush=True)
    (OUT / "index.js").write_text("window.LENIA_LOGIC = " + json.dumps(index,separators=(",",":")) + ";\n")


if __name__ == "__main__":
    main()
