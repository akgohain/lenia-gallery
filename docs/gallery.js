"use strict";

(() => {
  const get = id => document.getElementById(id);
  const board = get("board");
  const context = board.getContext("2d", { alpha: false });
  const presetList = window.LENIA_PRESETS;
  const presets = new Map(presetList.map(record => [record.key, record]));
  const replay = window.SPLITPEA_REPLAY;
  const liveSize = 128;
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const colors = {
    gray: ["#000000", "#ffffff"],
    green: ["#ffffff", "#91b578", "#1e4710"],
    viridis: ["#440154", "#472d7b", "#3b528b", "#2c728e", "#21918c", "#28ae80", "#5cc863", "#addc30", "#fde725"],
    classic: ["#000000", "#0000ff", "#0080ff", "#00ffff", "#80ff80", "#ffff00", "#ff8000", "#ff0000", "#800000"],
    ember: ["#000004", "#1f0c48", "#550f6d", "#88226a", "#a83655", "#e45a31", "#f97d1f", "#fcbf49", "#fcffa4"]
  };
  const specs = [
    ["radius", "Kernel radius R", 3, 32, 1],
    ["mu", "Growth peak μ", .02, .55, .0005],
    ["sigma", "Growth width σ", .003, .15, .0005],
    ["dt", "Time step Δt", .01, .25, .005]
  ];

  let active, world, rule, pixels, palette, replayBytes;
  let replayIndex = 0, speed = 24, cursor = [64, 64], keyboardCursor = false;
  let running = false, frameId = 0, last = 0;
  const sliderFields = new Map();

  function option(group, name, value) {
    const item = document.createElement("option");
    item.value = value;
    item.textContent = name;
    group.append(item);
  }

  function group(label) {
    const result = document.createElement("optgroup");
    result.label = label;
    get("preset").append(result);
    return result;
  }

  const main = group("Poster species");
  for (const record of presetList.slice(0, 3)) option(main, record.name, record.key);
  option(main, "Splitpea · replay", "splitpea");
  const gallery = group("Catalogue");
  const comparison = group("Same seed, one change");
  for (const record of presetList.slice(3)) {
    option(record.key.startsWith("mu-") ? comparison : gallery, record.name, record.key);
  }

  function slider(key, name, min, max, increment, onInput) {
    const label = document.createElement("label");
    label.className = "slider";
    const header = document.createElement("span");
    const output = document.createElement("output");
    const input = document.createElement("input");
    input.id = "slider-" + key;
    input.type = "range";
    input.min = min;
    input.max = max;
    input.step = increment;
    output.htmlFor = input.id;
    header.append(name, output);
    label.append(header, input);
    input.addEventListener("input", () => onInput(input.valueAsNumber));
    return { label, input, output };
  }

  const format = value => Number(value.toFixed(7)).toString();
  for (const [key, name, min, max, increment] of specs) {
    const field = slider(key, name, min, max, increment, value => {
      rule[key] = value;
      field.output.textContent = format(value);
      world.configure(rule);
    });
    sliderFields.set(key, field);
    get("rule-sliders").append(field.label);
  }

  function syncWeights() {
    get("weights").replaceChildren();
    rule.peaks.forEach((weight, index) => {
      const field = slider("ring-" + index, "Ring " + (index + 1), index === 0 ? .05 : 0, 2, .05, value => {
        rule.peaks[index] = value;
        field.output.textContent = format(value);
        world.configure(rule);
      });
      field.input.value = weight;
      field.output.textContent = format(weight);
      get("weights").append(field.label);
    });
  }

  function isReplay() { return active === "splitpea"; }

  function cloneRule() {
    const original = presets.get(active).rule;
    return { ...original, peaks: [...original.peaks] };
  }

  function syncRule() {
    for (const [key, field] of sliderFields) {
      field.input.value = rule[key];
      field.output.textContent = format(rule[key]);
    }
    get("growth").value = rule.growth;
    get("kernel").value = rule.kernel;
    get("rings").value = rule.peaks.length;
    syncWeights();
  }

  function retune() {
    rule = cloneRule();
    world.configure(rule);
    syncRule();
  }

  function setSize(size) {
    board.width = size;
    board.height = size;
    pixels = context.createImageData(size, size);
    cursor = [Math.floor(size / 2), Math.floor(size / 2)];
  }

  function rgb(hex) {
    const code = parseInt(hex.slice(1), 16);
    return [code >> 16, (code >> 8) & 255, code & 255];
  }

  function setPalette() {
    const mode = get("colormap").value;
    const stops = mode === "custom"
      ? [get("low-color").value, get("high-color").value]
      : colors[mode];
    get("custom-colors").hidden = mode !== "custom";
    get("color-scale").style.background = `linear-gradient(to right,${stops.join(",")})`;
    const rgbStops = stops.map(rgb);
    palette = new Uint8Array(256 * 3);
    for (let value = 0; value < 256; value++) {
      const position = value / 255 * (rgbStops.length - 1);
      const left = Math.min(Math.floor(position), rgbStops.length - 2);
      const fraction = position - left;
      for (let channel = 0; channel < 3; channel++) {
        palette[value * 3 + channel] = Math.round(rgbStops[left][channel] * (1 - fraction) + rgbStops[left + 1][channel] * fraction);
      }
    }
    if (active) draw();
  }

  function draw() {
    const recorded = isReplay();
    const area = board.width ** 2;
    const offset = replayIndex * area;
    for (let i = 0; i < area; i++) {
      const activation = recorded ? replayBytes[offset + i] : Math.round(255 * world.state[i]);
      const channel = activation * 3;
      const pixel = i * 4;
      pixels.data[pixel] = palette[channel];
      pixels.data[pixel + 1] = palette[channel + 1];
      pixels.data[pixel + 2] = palette[channel + 2];
      pixels.data[pixel + 3] = 255;
    }
    context.putImageData(pixels, 0, 0);
    if (!recorded && keyboardCursor) {
      context.strokeStyle = "#ffbe55";
      context.lineWidth = 1;
      context.strokeRect(cursor[1] - 2.5, cursor[0] - 2.5, 6, 6);
    }
    get("updates").textContent = (recorded ? replay.updates[replayIndex] : world.updates).toLocaleString();
    get("step").disabled = recorded && replayIndex >= replay.updates.length - 1;
    if (recorded) get("frame").value = replayIndex;
  }

  function advance() {
    if (isReplay()) {
      if (replayIndex < replay.updates.length - 1) replayIndex++;
      if (replayIndex === replay.updates.length - 1) setRunning(false);
    } else world.step();
    draw();
  }

  function loop(time) {
    frameId = 0;
    if (!running) return;
    const interval = 1000 / (isReplay() ? speed / 5 : speed);
    if (!last) last = time;
    if (time - last >= interval) {
      last = time - (time - last) % interval;
      advance();
    }
    if (running) frameId = requestAnimationFrame(loop);
  }

  function setRunning(value) {
    running = value;
    last = 0;
    cancelAnimationFrame(frameId);
    frameId = value ? requestAnimationFrame(loop) : 0;
    get("play").textContent = value ? "Pause" : "Play";
  }

  function plant(row, col) {
    world.plant(row, col, presets.get(active));
    draw();
  }

  function restart() {
    if (isReplay()) {
      replayIndex = 0;
      draw();
    } else {
      world.clear();
      plant(Math.floor(board.width / 2), Math.floor(board.width / 2));
    }
  }

  function choose(key) {
    const keepPlaying = running;
    setRunning(false);
    active = key;
    const recorded = isReplay();
    get("rule").hidden = recorded;
    get("replay-note").hidden = !recorded;
    get("clear").hidden = recorded;
    get("seed-help").hidden = recorded;
    get("scrubber").hidden = !recorded;
    board.dataset.replay = recorded;
    board.setAttribute("aria-label", recorded
      ? "Splitpea recorded simulation. Use the replay slider to select a frame."
      : "Periodic Lenia board. Click to plant the preset, or use arrow keys and Enter.");
    keyboardCursor = false;
    if (recorded) {
      setSize(replay.side);
      replayBytes ||= Uint8Array.from(atob(replay.frames), character => character.charCodeAt(0));
      get("frame").max = replay.updates.length - 1;
      get("case-name").textContent = "Splitpea";
      get("case-note").textContent = "Recorded run · 192 × 192";
    } else {
      setSize(liveSize);
      rule = cloneRule();
      world = new LeniaWorld(liveSize, rule);
      syncRule();
      const preset = presets.get(key);
      get("case-name").textContent = preset.name;
      get("case-note").textContent = preset.note;
    }
    restart();
    setRunning(keepPlaying);
  }

  for (const name of ["growth", "kernel"]) {
    get(name).addEventListener("change", event => {
      if (isReplay()) return;
      rule[name] = event.target.value;
      world.configure(rule);
    });
  }

  get("rings").addEventListener("change", event => {
    const count = Number(event.target.value);
    rule.peaks = Array.from({ length: count }, (_, i) => rule.peaks[i] ?? .5);
    world.configure(rule);
    syncWeights();
  });
  get("reset-rule").addEventListener("click", retune);
  get("preset").addEventListener("change", event => choose(event.target.value));
  get("colormap").addEventListener("change", setPalette);
  for (const id of ["low-color", "high-color"]) get(id).addEventListener("input", setPalette);
  get("rate").addEventListener("input", event => {
    speed = event.target.valueAsNumber;
    get("rate-value").textContent = isReplay() ? (speed / 5).toFixed(1) + " frames/s" : speed + " updates/s";
  });
  get("preset").addEventListener("change", () => {
    get("rate-value").textContent = isReplay() ? (speed / 5).toFixed(1) + " frames/s" : speed + " updates/s";
  });
  get("restart").addEventListener("click", restart);
  get("clear").addEventListener("click", () => { world.clear(); draw(); });
  get("step").addEventListener("click", () => { setRunning(false); advance(); });
  get("play").addEventListener("click", () => {
    if (isReplay() && replayIndex === replay.updates.length - 1) restart();
    setRunning(!running);
  });
  get("frame").addEventListener("input", event => {
    setRunning(false);
    replayIndex = event.target.valueAsNumber;
    draw();
  });
  board.addEventListener("click", event => {
    if (isReplay()) return;
    const rect = board.getBoundingClientRect();
    const cell = fraction => Math.max(0, Math.min(board.width - 1, Math.floor(fraction * board.width)));
    cursor = [cell((event.clientY - rect.top) / rect.height), cell((event.clientX - rect.left) / rect.width)];
    keyboardCursor = false;
    plant(...cursor);
  });
  board.addEventListener("keydown", event => {
    if (isReplay()) return;
    const delta = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[event.key];
    if (delta) {
      event.preventDefault();
      cursor = cursor.map((coordinate, i) => (coordinate + delta[i] + board.width) % board.width);
      keyboardCursor = true;
      draw();
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      plant(...cursor);
    }
  });
  board.addEventListener("blur", () => {
    if (keyboardCursor) {
      keyboardCursor = false;
      draw();
    }
  });

  const requested = new URLSearchParams(location.search).get("preset");
  const initial = requested === "splitpea" || presets.has(requested) ? requested : "orbium";
  setPalette();
  get("preset").value = initial;
  choose(initial);
  get("rate-value").textContent = initial === "splitpea" ? "4.8 frames/s" : "24 updates/s";
  setRunning(!reduceMotion.matches);
})();
