"use strict";

(() => {
  const get = id => document.getElementById(id);
  const gates = window.LENIA_LOGIC;
  const canvas = get("collision-board");
  const context = canvas.getContext("2d", {alpha:false});
  const cache = new Map();
  let gate, bits, sprite, frame = 0, animation = 0, generation = 0;
  let timer = null;

  for (const [key, record] of Object.entries(gates)) {
    const option = document.createElement("option");
    option.value = key;
    option.textContent = record.name;
    get("gate").append(option);
  }

  function stop() {
    if (timer !== null) clearInterval(timer);
    timer = null;
    get("logic-play").textContent = "Play";
  }

  function draw() {
    if (!sprite) return;
    const { width, height, detector, updates } = gate;
    context.drawImage(sprite, (frame % 7)*width, Math.floor(frame/7)*height, width,height,0,0,width,height);
    if (detector) {
      const [x,y,w,h] = detector;
      context.strokeStyle = "#ffc067";
      context.setLineDash([4,3]);
      context.lineWidth = Math.max(1, Math.max(width,height)/260);
      context.strokeRect(Math.max(1,x*width), y*height, Math.min(width-2,w*width), h*height);
      context.setLineDash([]);
    }
    get("logic-frame").value = frame;
    get("logic-update").textContent = updates[frame].toLocaleString();
    const readout = frame === updates.length - 1;
    get("logic-step").disabled = readout;
    const output = gate.cases[bits].output;
    get("logic-status").textContent = readout
      ? `Output ${output}. ${output ? "Activation detected." : "No activation at readout."}`
      : detector ? "Dashed outline marks the output detector." : "Output is read over the whole board.";
  }

  function step() {
    if (!sprite) return;
    frame = Math.min(frame+1, gate.updates.length-1);
    draw();
    if (frame === gate.updates.length-1) stop();
  }

  function start() {
    if (!sprite) return;
    if (frame === gate.updates.length-1) frame = 0;
    draw();
    timer = setInterval(step, 60);
    get("logic-play").textContent = "Pause";
  }

  function renderInputs() {
    get("inputs").replaceChildren();
    gate.inputs.forEach((label, i) => {
      const input = document.createElement("button");
      input.type = "button";
      input.setAttribute("aria-pressed", bits[i] === "1");
      input.textContent = label + " = " + bits[i];
      input.addEventListener("click", () => {
        selectBits(bits.slice(0,i) + (bits[i] === "0" ? "1" : "0") + bits.slice(i+1));
        get("inputs").children[i].focus();
      });
      get("inputs").append(input);
    });
  }

  function renderTable() {
    const table = get("truth-table");
    table.replaceChildren();
    const header = table.createTHead().insertRow();
    [...gate.inputs,"Output","Replay"].forEach(label => {
      const th = document.createElement("th");
      th.scope = "col";
      th.textContent = label;
      header.append(th);
    });
    const tbody = table.createTBody();
    for (const [input, record] of Object.entries(gate.cases).sort(([a],[b])=>a.localeCompare(b))) {
      const row = tbody.insertRow();
      [...input, record.output].forEach(value => row.insertCell().textContent = value);
      const play = document.createElement("button");
      play.type = "button";
      play.textContent = input;
      play.dataset.bits = input;
      play.setAttribute("aria-current", String(bits === input));
      play.setAttribute("aria-label", "Replay inputs " + [...input].join(", "));
      play.addEventListener("click", () => selectBits(input, true));
      row.insertCell().append(play);
    }
  }

  function loadImage(url) {
    if (!cache.has(url)) {
      const img = new Image();
      img.src = url;
      cache.set(url, img.decode().then(() => img).catch(error => {cache.delete(url); throw error;}));
    }
    return cache.get(url);
  }

  async function selectBits(input, autoplay = false) {
    stop();
    const request = ++generation;
    bits = input;
    frame = 0;
    sprite = null;
    renderInputs();
    for (const button of get("truth-table").querySelectorAll("button")) {
      button.setAttribute("aria-current", String(button.dataset.bits === bits));
    }
    get("logic-play").disabled = true;
    get("logic-step").disabled = true;
    get("logic-frame").disabled = true;
    get("logic-restart").disabled = true;
    get("logic-status").textContent = "Loading replay…";
    try {
      const image = await loadImage("data/logic/" + gate.cases[bits].image);
      if (request !== generation) return;
      sprite = image;
      get("logic-play").disabled = false;
      get("logic-restart").disabled = false;
      get("logic-frame").disabled = false;
      get("logic-frame").max = gate.updates.length-1;
      draw();
      if (autoplay && !matchMedia("(prefers-reduced-motion: reduce)").matches) start();
    } catch {
      if (request === generation) get("logic-status").textContent = "Could not load this replay. Select another input to retry.";
    }
  }

  function choose(key) {
    gate = gates[key];
    bits = "1".repeat(gate.inputs.length);
    canvas.width = gate.width;
    canvas.height = gate.height;
    canvas.style.width = Math.min(720, gate.width * 2.5) + "px";
    get("gate-name").textContent = gate.name;
    get("formula").textContent = gate.expression;
    get("gate-explanation").textContent = gate.explanation;
    renderTable();
    selectBits(bits);
  }

  get("logic-frame").addEventListener("input", event => {
    stop();
    frame = event.target.valueAsNumber;
    draw();
  });
  get("logic-play").addEventListener("click", () => timer === null ? start() : stop());
  get("logic-step").addEventListener("click", () => { stop(); step(); });
  get("logic-restart").addEventListener("click", () => { stop(); frame = 0; draw(); });
  get("gate").addEventListener("change", event => {
    choose(event.target.value);
    const url = new URL(location.href);
    url.searchParams.set("gate", event.target.value);
    history.replaceState(null, "", url);
  });
  const requested = new URLSearchParams(location.search).get("gate");
  const key = Object.hasOwn(gates,requested) ? requested : "xor";
  get("gate").value = key;
  choose(key);
})();
