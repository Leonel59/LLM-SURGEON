---
title: 'LLM-Surgeon: A Zero-Dependency CLI for Hardware-Aware Local LLM Diagnostics and GQA KV-Cache Physics'
tags:
  - Node.js
  - local LLM
  - hardware diagnostics
  - KV-cache
  - quantization
  - inference physics
  - zero-dependency
authors:
  - name: Luis Leonel Mejía Romero
    orcid: 0009-0002-4199-7460
    affiliation: 1
affiliations:
  - name: Independent Researcher, Tegucigalpa, Honduras
    index: 1
date: 30 December 2026
bibliography: paper.bib
---

# Summary

**LLM-Surgeon** is a zero-dependency, offline-first Node.js command-line tool for diagnosing whether open-weight large language models (LLMs) fit and run effectively on a specific laptop, desktop, or workstation. Rather than relying solely on nominal parameter counts and theoretical GPU VRAM, `LLM-Surgeon` inspects live hardware state—including available VRAM after operating-system and WDDM/background-process consumption, system RAM topology (via SMBIOS/CIM on Windows and OS memory APIs elsewhere), integrated GPU unified-memory reservations, and PCIe link characteristics—and combines those measurements with analytical **Grouped-Query Attention (GQA) KV-cache physics** [@ainslie2023gqa] and quantization-aware weight modeling [@dettmers2023qlora; @frantar2023gptq]. The package is published on npm (`npx llm-surgeon`), licensed under MIT, requires zero runtime or development dependencies, makes no outbound network requests, and ships with an automated unit and security test suite.

# Statement of Need

Researchers, students, educators, and software engineers increasingly deploy local LLMs for privacy-sensitive workflows, offline experimentation, reproducibility, and cost control. In practice, practitioners frequently select 7B–36B parameter models that nominally "fit" inside a GPU's advertised memory only to encounter out-of-memory failures, severe PCIe offloading slowdowns, or low token-generation throughput. Three recurring gaps drive these mispredictions:

1. **Nominal VRAM ignores live contention and memory topology:** Advertised GPU capacity does not reflect memory already occupied by desktop compositors, browsers, or background applications, nor does it account for single- versus dual-channel system RAM bandwidth during partial CPU/RAM offloading.
2. **File size ignores context-window KV-cache growth:** Autoregressive decoding expands the key-value (KV) cache linearly with context length (`4K` to `32K+` tokens). Without modeling KV-cache geometry, FlashAttention [@dao2022flashattention], and KV-cache quantization (`Q8_0`), users underestimate total memory pressure at long contexts.
3. **Uncurated catalogs obscure practical comparisons:** Broad lists containing hundreds of legacy models make it difficult for practitioners to compare current open-weight dense and Mixture-of-Experts (MoE) architectures across coding, reasoning, general, vision, and media tasks on their exact machine.

`LLM-Surgeon` targets independent researchers, academic labs without dedicated multi-GPU clusters, and engineers running reproducible local experiments. It unifies native, read-only hardware probing, a curated multi-scale catalog, transparent analytical estimates, and optional loopback benchmarking in a single auditable CLI.

# State of the Field

Several mature tools serve the local LLM ecosystem, each addressing a distinct part of the workflow:

- **Inference runtimes** such as `llama.cpp` [@gerganov2023llamacpp], Ollama [@ollama2023], and LM Studio [@lmstudio2023] focus on loading, serving, and executing quantized models. They provide strong execution backends and, in the case of LM Studio and Ollama, convenient model discovery and management, though they do not focus on pre-download cross-model diagnostics comparing live vs. clean VRAM states, dual-channel RAM bandwidth, and analytical 4K–32K context curves across an entire curated matrix before downloading multi-gigabyte checkpoints.
- **Web-based compatibility calculators** such as CanIRun.ai [@canirunai] offer accessible category-based model selection and rough memory estimates. However, browser sandboxes cannot directly probe live free VRAM, background GPU processes, PCIe link width/generation, or physical DIMM channel configuration.
- **Terminal-based fit estimators** such as `llmfit` [@llmfit] bring hardware inspection into the CLI and evaluate large model catalogs directly in the terminal. `LLM-Surgeon` builds on this idea while prioritizing a smaller, curated, section-based catalog linked to public multi-scale benchmark references [@artificialanalysis], explicit live-versus-clean WDDM VRAM deltas, interactive token-cadence simulation, and optional loopback benchmarking against local Ollama or LM Studio servers.

`LLM-Surgeon` does not replace inference engines; instead, it acts as a lightweight, zero-dependency **pre-flight diagnostic and experimental planning layer** that complements `llama.cpp`, Ollama, and LM Studio.

# Software Design

`LLM-Surgeon` is implemented in pure ES-module Node.js (`>= 18.0.0`) with zero external packages to minimize supply-chain risk and simplify installation across environments (`npx llm-surgeon` or `node src/index.js`). The codebase separates concerns into five modules under `src/`:

- **Hardware telemetry (`src/telemetry/hardware-probe.js`):** Executes read-only OS probes to collect CPU core/thread topology, SIMD hints (`AVX-512`/`AVX2`/`NEON`), physical RAM and OS-visible capacity (capturing iGPU UMA reservation deltas), optional `nvidia-smi` live vs. clean VRAM, PCIe link generation/width, and active compute processes. It also runs an in-memory typed-array micro-benchmark to observe single-thread V8 memory throughput and dot-product latency.
- **Runtime detection (`src/telemetry/runtime-detector.js`):** Inspects local disk manifests (`.gguf` files for LM Studio and manifests for Ollama without following symlinks) and, unless `--offline` is passed, queries strictly loopback endpoints (`127.0.0.1:11434` and `127.0.0.1:1234`) to detect installed models and run live TTFT/decode/VRAM-delta benchmarks.
- **Inference physics engine (`src/engine/inference-physics.js`):** Implements analytical weight-size, GQA KV-cache, layer-split (`n_gpu_layers`), MoE active-parameter, context-curve (`4K`–`32K`), and throughput models across six quantization profiles (`Q8_0`, `Q6_K`, `Q5_K_M`, `Q4_K_M`, `IQ4_XS`, `Q3_K_M`).
- **Curated catalog (`src/catalog/sota-models.js`):** Organizes 28 open-weight models across 7 functional and parameter-scale sections (frontier `<=4B`/`4B–40B`, coding, reasoning, general, vision, media, and heavy `40B–150B`/`>150B`), storing architecture metadata (`layers`, `kvHeads`, `headDim`, active vs. total parameters, optional `visionProjectorGiB`) alongside reference indices from Artificial Analysis [@artificialanalysis].
- **Security and terminal UI (`src/security/security-guard.js`, `src/ui/ascii-renderer.js`, `src/index.js`):** Enforces shell-free command execution, loopback-only URL validation, path/username redaction for exported Markdown reports, SHA-256 source-integrity reporting (`--security-audit`), and an interactive CLI laboratory supporting quantization deep-dives, head-to-head model simulation duels, and `--export` reporting.

![System architecture of LLM-Surgeon from read-only hardware probes to GQA KV-cache physics, curated catalog, Zero-Trust security layer, and actionable diagnostics.](docs/architecture-llm-surgeon.svg)

# Physics Model and Limitations

For each model $m$ and quantization profile $q \in \{\text{Q8\_0}, \text{Q6\_K}, \text{Q5\_K\_M}, \text{Q4\_K\_M}, \text{IQ4\_XS}, \text{Q3\_K\_M}\}$, the engine computes:

1. **Effective weight footprint (GiB):**
   $$W(m, q) = \frac{P_{\text{total}}(m) \cdot 10^9 \cdot (\text{bpw}_q / 8)}{1024^3} + O_{\text{emb}} + O_{\text{vis}}$$
   where $\text{bpw}_q$ is the effective bits-per-weight (`8.5` down to `3.91`), $O_{\text{emb}}$ approximates metadata and higher-precision embedding/output-head tensors, and $O_{\text{vis}}$ adds optional multimodal vision projectors.

2. **GQA KV-cache footprint (GiB):**
   $$\text{KV}(m, C, b) = \frac{2 \cdot L \cdot H_{kv} \cdot D_h \cdot C \cdot b}{1024^3}$$
   where $L$ is the layer count, $H_{kv}$ the number of key-value heads, $D_h$ the head dimension, $C$ the context length in tokens, and $b$ the bytes per element (`2` for FP16 or `1.05` for quantized `Q8_0` KV cache).

3. **Layer splitting and decode-throughput estimation:** Available VRAM after reserving KV cache and compute buffer determines `n_gpu_layers` and any spill to system RAM. For MoE models, only active parameters multiplied by a routing overhead factor (`1.18`) are treated as read per decode step. Total token latency sums GPU memory-bandwidth time, CPU/RAM memory-bandwidth time, and a PCIe synchronization term when layers are split across GPU and RAM.

**Key limitations (explicitly documented for reproducibility):**

- *Heuristic constants:* Embedding/output overhead uses a step function (`0.22` GiB for $\le 9$B, `0.35` GiB otherwise), PCIe split synchronization uses an empirical heuristic, and severe system-memory overflow (`Tier D`) applies a simplified penalty factor rather than simulating OS page-file I/O.
- *KV-cache approximations:* `Q8_0` KV cache uses `b = 1.05` bytes/element (close to the theoretical block-32 value of `1.0625`). Architectures using Multi-Head Latent Attention (e.g., DeepSeek-V4.1 Flash) are currently approximated with the standard GQA formula rather than latent-compressed KV dimensions.
- *Media workloads:* Image-diffusion (`FLUX.1`) and speech-recognition (`Whisper`) entries use fixed heuristic throughput estimates rather than bandwidth-derived step models.
- *Cross-platform telemetry depth:* Physical DIMM channel/speed probing via `Win32_PhysicalMemory` currently runs only on Windows (`win32`), and dedicated GPU telemetry currently queries `nvidia-smi`; Linux/macOS non-Apple-Silicon hosts fall back to conservative defaults unless extended.
- *Empirical calibration:* Automated tests verify analytical correctness and numerical invariants, while systematic multi-GPU empirical benchmarking against measured `llama.cpp`/Ollama runs remains future work. A reproducible validation protocol is documented in `docs/REPRODUCIBILITY.md`.

# Research Impact Statement

`LLM-Surgeon` is designed to support reproducible local-LLM research and computing education by making hardware constraints, memory budgets, and context-window trade-offs transparent and auditable before experiments are executed. Its primary *potential* research and instructional uses include: (a) hardware-aware model selection and experimental planning in resource-constrained academic settings, (b) quantization and KV-cache sensitivity exploration across dense and MoE architectures, (c) reproducible pre-flight reporting via PII-redacted Markdown exports, and (d) teaching memory-bandwidth-bound LLM inference concepts through an interactive, dependency-free CLI. No external adoption metrics or large-scale empirical benchmark claims are asserted in this submission.

# Security and Verification

Because diagnostic CLIs invoke OS inspection utilities, `LLM-Surgeon` enforces a strict read-only, Zero-Trust design:

- **Zero external packages:** `package.json` declares no `dependencies` or `devDependencies`.
- **Command-injection mitigation (`CWE-78`):** `safeExecFile()` uses `execFileSync` with `shell: false`, strict string-array validation, and an explicit binary allowlist; static tests forbid `execSync`, `eval()`, `new Function()`, and `shell: true` across `src/`.
- **Loopback-only HTTP firewall:** `assertLoopbackUrl()` permits only `http://127.0.0.1` / `localhost` / `[::1]` on ports `11434` (Ollama) and `1234` (LM Studio) with `redirect: 'error'`, and `--offline` disables loopback requests entirely.
- **Privacy:** The tool never collects hostnames, MAC addresses, or hardware serial numbers, and `redactPrivacyPath()` masks OS user paths and usernames in exported reports.

GitHub Actions (`.github/workflows/security-ci.yml`) runs `npm test` (analytical physics, catalog integrity, numerical finiteness, Tier D overflow, and static/runtime security assertions) and `npm run security:audit` (SHA-256 source manifest) on Node.js 22.

# Availability

- **Source repository:** https://github.com/Leonel59/LLM-SURGEON
- **Package registry:** https://www.npmjs.com/package/llm-surgeon (`npx llm-surgeon`)
- **Documentation & interactive page:** https://leonel59.github.io/LLM-SURGEON/
- **License:** MIT

# Acknowledgements

The author acknowledges the open-source local AI community and public benchmark resources (including Artificial Analysis) that inform the reference catalog.

# AI Usage Disclosure

During software development and manuscript preparation, AI coding and writing assistants (Google Antigravity / Gemini) were used to assist with code auditing, refactoring suggestions, unit-test scaffolding, and drafting/editing portions of this manuscript and documentation. All architectural decisions, source code, formulas, citations, tests, and scientific claims were reviewed, executed, and verified by the author, who retains full responsibility and authorship for the submitted work.

# References
