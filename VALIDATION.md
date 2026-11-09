# Official AnimeJaNai 3.10.0 compatibility

Validated **November 9, 2026**, using addon **0.1.8** and the official Windows portable 3.10.0 release, downloaded from [the upstream release](https://github.com/the-database/mpv-AnimeJaNai/releases/tag/3.10.0).

The player, Manager, addon host and native inference binaries came from that release. No custom preview DLLs or Lua scripts were substituted. TensorRT runtime and GPU builder packs were provisioned using the release's pinned runtime index in an isolated store. The host-approved masking model was verified by SHA-256 and provisioned locally; engines were generated for the test machine.

## Results

| Check | Result |
| --- | --- |
| Package build with official host/SDK and pinned Javy compiler | Passed |
| Package install and activation in the official host | Passed |
| Color, transitions, dark-scene minimum, controller recovery, persistent Stop, adaptive sampling and lifecycle tests | 38 passed, 0 failed |
| Actual Wasm worker compared with Node color calculations and DDP bytes | 12 comparisons passed, including BT.470BG SDR |
| Compiled addon with real binary color/mask transport and synthetic producer | Passed: matching mask, foreground exclusion, epoch reset, floor, brightness zero, independent fade ticks, unsubscribe and Stop across worker restart |
| Native mpv.net playback on RTX 5090, NVIDIA decoding, TensorRT upscaling and Vulkan output | All four phases below passed |

Native playback sequence in one player window:

| Phase | Source | Addon mode | Upscaled output | Distinct observed samples over four seconds |
| --- | --- | --- | --- | --- |
| Initial video | 1920×1080, 8-bit NV12 SDR | Background masking | 3840×2160 | 16 |
| Replace video | 1920×1080, 10-bit P010 SDR | Background masking | 3840×2160 | 16 |
| Replace with first video | 1920×1080, 8-bit NV12 SDR | Background masking | 3840×2160 | 16 |
| Replace video and select whole-frame | 1920×1080, 10-bit P010 SDR | Whole-frame sampling | 3840×2160 | 16 |

Each phase delivered a new sample epoch. Masking reached ready state in all three background phases, and upscaling remained active throughout. These are observed sample counts from a four-Hz status poll, not a measurement of the full analysis throughput. No CUDA-context creation failure or AJI filter-disable error appeared in the playback log.

Physical light output was disabled and controller addresses were empty during native playback and compiled-host checks. Network behavior is covered by deterministic controller responses in the behavior tests. This run does not establish physical light delivery, a long playback soak, an 8K workload, projector refresh switching, or compatibility with every GPU/firmware combination. D3D11 whole-frame sampling is supported by the host but was not exercised in this qualification.

## Artifact identity

- Addon ID: `org.animejanai.theater-lighting`
- Addon version: `0.1.8`
- Addon package SHA-256: `8b5314bd468cb07427e459dd7e46bf193923ebf1c2f8431e5de9206d47570587`
- Official portable archive SHA-256: `8c0fb84b467375f282e7d4ee3070681c073ae41f73c25c27ad80b3391c950b12`
- Approved masking model SHA-256: `f15622d853e8260172812b657053460e20806f04b9e05147d49af7bed31a6e99`

## Reproducing the local checks

Use the build, Node, Wasm and compiled-host commands in [README.md](README.md). Use a fresh isolated data directory for the compiled-host probe. Those tests do not require physical lights. Native playback also needs supported media, a working NVIDIA/TensorRT setup and AJN's approved model; it is a separate integration check, not implied by passing the synthetic tests.
