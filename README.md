# Lenia Gallery

[Run the gallery](https://akgohain.github.io/lenia-gallery/) or open the [logic gate examples](https://akgohain.github.io/lenia-gallery/logic.html).

The gallery includes live Lenia simulations and recorded collision experiments. The live board uses FFT convolution on a periodic grid. Changing a rule slider applies it to the current state. Restart plants the current preset under that rule. Splitpea displays saved frames and maps the maximum of its three channels to the selected color scale.

The collision page includes XOR, INHIBIT, NOT, OR, a localized AND gate, and two-of-three majority. Each truth table was checked against a numerical simulation of every input combination. The readout is taken at a specified update, with a spatial detector where applicable. These examples use different arrangements or rules. The related literature on chaining Orbium collisions is described in [Collision-based logic in Lenia and its composition boundary](https://arxiv.org/abs/2609.01348).

GitHub Pages serves `docs/` as a static site. For a local preview, run `python3 -m http.server --directory docs` on Python 3.7 or later. The asset exporters use the project research checkout stored as a sibling directory called `github-final`. To regenerate the assets for this Pages checkout, set each exporter's output directory to the corresponding path under `docs/`. The site itself runs from the checked-in assets without that checkout.
