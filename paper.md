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
date: 19 December 2026
bibliography: paper.bib
---

# Summary

**LLM-Surgeon** is a zero-dependency, offline-first Node.js command-line tool for diagnosing whether state-of-the-art (SOTA) open-weight large language models (LLMs) fit and run smoothly on a specific laptop, desktop, or workstation. Rather than relying solely on nominal parameter counts and theoretical GPU VRAM, `LLM-Surgeon` probes real hardware state—available VRAM after operating-system and WDDM/background overhead, SMBIOS/CIM dual-channel memory topology, integrated GPU unified memory reservations, and PCIe link characteristics—and combines those measurements with analytical **Grouped-Query Attention (GQA) KV-cache physics** [@ainslie2023gqa] and quantization-aware weight modeling [@dettmers2023qlora; @frantar2023gptq]. The package is published on npm (`npx llm-surgeon`), licensed under MIT, requires zero runtime dependencies, emits zero external telemetry, and passes an automated Zero-Trust security test suite (`CWE-78` command-injection protections and automatic PII redaction).

# Statement of Need

Researchers, students, and software engineers increasingly deploy local LLMs through runtimes such as Ollama, LM Studio, or `llama.cpp` for privacy, reproducibility, and cost control. In practice, users frequently download 7B–35B models that nominally "fit" inside their GPU's advertised memory only to encounter out-of-memory failures, severe PCIe offloading slowdowns, or single-digit token generation rates. Three blind spots cause most mispredictions:

1. **Web-based calculators cannot inspect live hardware:** Browser sandboxes cannot measure free VRAM currently consumed by desktop compositors or background applications, nor detect single- vs. dual-channel DDR4/DDR5 system RAM bandwidth.
2. **Nominal file size ignores context-window memory growth:** Long-context inference expands the KV cache linearly with context length (`4K` to `32K+` tokens), which can push an otherwise fitting model across the VRAM cliff unless FlashAttention [@dao2022flashattention] and KV-cache quantization (`Q8_0`) are accounted for.
3. **Uncurated model lists obscure practical choices:** Tools that dump hundreds of legacy models make it difficult for practitioners to identify current open-weight leaders across coding, reasoning, general, vision, and media categories.

`LLM-Surgeon` fills this gap by uniting native, read-only OS hardware probing with curated, section-based SOTA model catalogs and transparent physics calculations inside a single self-contained CLI.

# Software Architecture and Physics Engine

`LLM-Surgeon` is implemented in pure ES-module Node.js (`>= 18.0.0`) with strict separation across `src/catalog/` (curated multi-scale SOTA model architectures), `src/engine/` (inference physics and bandwidth modeling), `src/telemetry/` (read-only platform probes), `src/security/` (command validation and PII redaction), and `src/ui/` (terminal rendering and interactive token-cadence simulator).

![System architecture of LLM-Surgeon from read-only hardware probes to GQA KV-cache physics, curated SOTA catalog, Zero-Trust security layer, and actionable diagnostics.](docs/architecture-llm-surgeon.svg)

For each model $m$ and quantization profile $q$ (supporting `Q8_0`, `Q6_K`, `Q5_K_M`, `Q4_K_M`, `IQ4_XS`, and `Q3_K_M`), the physics engine computes:

- **Effective weight footprint:**
  $$W(m, q) = \frac{P_{\text{total}}(m) \cdot 10^9 \cdot (\text{bpw}_q / 8)}{1024^3} + O_{\text{emb}} + O_{\text{vis}}$$
  accounting for GGUF metadata, unquantized embedding/output-head overhead ($O_{\text{emb}}$), and optional vision projectors ($O_{\text{vis}}$).
- **GQA KV-cache memory:**
  $$\text{KV}(m, C, b) = \frac{2 \cdot L \cdot H_{kv} \cdot D_h \cdot C \cdot b}{1024^3}$$
  where $L$ is the layer count, $H_{kv}$ the number of key-value heads, $D_h$ the head dimension, $C$ the context length in tokens, and $b$ the bytes per element (`2` for FP16 or `1.05` for quantized `Q8_0` KV cache).
- **Hardware-aware fit and throughput estimation:** Layer splitting (`n_gpu_layers`) between dedicated VRAM and system RAM, PCIe transfer penalties, memory-bandwidth-bound decode estimates, and optional live benchmarking against local Ollama or LM Studio servers to capture real time-to-first-token (TTFT) and peak VRAM usage.

# Security and Verification

Because hardware diagnostic CLIs execute system inspection utilities, `LLM-Surgeon` adopts a Zero-Trust, read-only design: zero third-party npm dependencies (eliminating transitive supply-chain risk), zero outbound network calls, strict shell-argument hygiene mitigating `CWE-78`, and automatic redaction of hostnames and user paths in exported reports. Continuous integration runs automated security tests (`test/security.test.js`) and analytical unit tests covering quantization monotonicity, exact GQA KV-cache scaling, vision-projector overhead, and end-to-end hardware evaluation (`test/physics.test.js`).

# Availability

- **Source repository:** https://github.com/Leonel59/LLM-SURGEON
- **Package registry:** https://www.npmjs.com/package/llm-surgeon (`npx llm-surgeon`)
- **Documentation & interactive page:** https://leonel59.github.io/LLM-SURGEON/
- **License:** MIT

# Acknowledgements

The author acknowledges the open-source local AI community and public model-benchmark references (including Artificial Analysis) that inform the curated catalog. In the interest of transparency, AI writing and coding assistants (Google Antigravity / Gemini) assisted in drafting portions of this manuscript and unit test scaffolding; all code, tests, and scientific claims were reviewed and verified by the author.

# References
