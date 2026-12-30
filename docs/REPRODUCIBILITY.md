# Reproducibility & Experimental Validation Protocol (`LLM-Surgeon`)

This document describes the exact, reproducible protocol to verify the analytical models of **`LLM-Surgeon`** and compare its predictions against real local inference runs on Ollama, LM Studio, or `llama.cpp`. No synthetic or unverified experimental results are included here.

---

## 1. Environment Requirements

- **Node.js `>= 18.0.0`** (CI runs on Node.js 22)
- **Zero external npm packages** (`npm install` is not required)
- Optional local runtime for empirical measurements:
  - **Ollama** (`http://127.0.0.1:11434`)
  - **LM Studio** (`http://127.0.0.1:1234`)
  - **`llama.cpp`** (`llama-cli` / `llama-bench`)
- Optional GPU telemetry: `nvidia-smi` (NVIDIA GPUs)

---

## 2. Reproducing Unit, Physics & Security Verification

```bash
# 1. Run all analytical physics, catalog integrity, and Zero-Trust security tests
npm test

# 2. Generate the SHA-256 integrity manifest of src/
npm run security:audit

# 3. Run a non-interactive, offline diagnostic without writing files
node src/index.js --fast --offline --no-export --no-prompt

# 4. Check CLI version (read dynamically from package.json)
node src/index.js --version
```

---

## 3. Comparing Analytical Predictions vs. Live Measurements

To calibrate or evaluate prediction error across hardware configurations:

1. **Record predicted baseline (before downloading or loading the model):**
   ```bash
   node src/index.js --fast --offline --export
   ```
   Extract for each target model $m$ and quantization $q$:
   - Predicted weights (GiB), `KV(8K, FP16)` (GiB), `KV(8K, Q8_0)` (GiB)
   - Predicted `n_gpu_layers` and `gpuLayerPct`
   - Predicted decode speed (`tok/s`), prefill speed (`tok/s`), and `TTFT` (`s`)

2. **Measure real execution on the same hardware:**
   - **Via LLM-Surgeon loopback benchmark:** Start Ollama (`ollama serve`) or LM Studio Local Server (`127.0.0.1:1234`), run `llm-surgeon`, and press `[r]` in the Interactive Laboratory to record real `TTFT (ms)`, `Prefill (tok/s)`, `Decode (tok/s)`, and `Peak VRAM delta (MiB)`.
   - **Via `llama-bench` (optional):** Run with identical context (`-c 8192`), layer count (`-ngl`), FlashAttention (`-fa`), and KV quantization (`-ctk q8_0 -ctv q8_0`).

3. **Compute error metrics per run:**
   - Relative error in decode throughput: `|(measured - predicted) / measured|`
   - Absolute error in peak VRAM (GiB): `|measured_vram - predicted_total|`
   - Note OS state (live background GPU processes vs. clean desktop), ambient power mode (AC vs. battery), and thermal throttling.

4. **Reporting Template (empty — fill with measured data only):**

| Hardware (GPU / RAM / CPU) | Model & Quant | Context | Predicted `tok/s` | Measured `tok/s` | Predicted VRAM (GiB) | Measured Peak VRAM (GiB) | Runtime / Version |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| _TBD_ | _TBD_ | 8192 | _TBD_ | _TBD_ | _TBD_ | _TBD_ | _TBD_ |

---

## 4. Known Modeling Assumptions & Limitations

1. **GQA KV-Cache vs. MLA:** `calculateKvCacheGiB` applies $2 \cdot L \cdot H_{kv} \cdot D_h \cdot C \cdot b / 1024^3$. Models using Multi-Head Latent Attention (e.g., DeepSeek-V4.1 Flash) are approximated using standard GQA dimensions.
2. **`Q8_0` KV-Cache bytes per element:** Uses `b = 1.05` (close to the theoretical block-32 value with FP16 scale: `1 + 2/32 = 1.0625`).
3. **Embedding/metadata overhead:** Approximated via a step function (`0.22` GiB for `<= 9B`, `0.35` GiB otherwise) rather than vocabulary/hidden dimension formulas.
4. **PCIe split synchronization & swap penalty:** Uses empirical heuristic constants; severe memory overflow (`Tier D`) applies a simplified penalty multiplier (`0.12`).
5. **Media workloads (`FLUX.1`, `Whisper`):** Report fixed heuristic estimates rather than bandwidth-derived step models.
6. **Platform telemetry depth:** `Win32_PhysicalMemory` DIMM channel/speed probing runs only on Windows (`win32`), and dedicated GPU probing currently calls `nvidia-smi`.
