# Theater Lighting 0.2.5-hyperk.1 prerelease

Tested `theater-lighting-0.2.5-hyperk.1.ajnaddon` with SHA-256 `8b8d0e4ddcad9961d07003761506a0fc7ea312adf61a0dece0f416418fec740f` using the AnimeJaNai 3.13.0 Windows add-on host.

- All 67 JavaScript tests passed, including the Hyperk brightness and standby checks.
- After three simulated read failures, the host received a masked sample 1.336 seconds after the replacement player registered. Stop survived a Wasm restart and Follow resumed output. Zero brightness, black floor and fade checks passed.
- Physical output was disabled. This run used simulated sources and did not measure either lamp.

# Theater Lighting 0.2.4 release

Tested `theater-lighting-0.2.4.ajnaddon` with SHA-256 `4b7a78b9a600dc97820629d2743c858bd7bdd667565c9de669bf97da396831ab` using the AnimeJaNai 3.13.0 Windows addon host.

- All 63 JavaScript tests passed. Three failed whole-frame reads suspended the affected player. Changing a different player or leaving the selected slot empty did not start new subscriptions. Replacing the selected player restored color and the normal output timer.
- A sandboxed host test used the real scheduler and a simulated background analysis source. After three failures, the same worker stayed active while the old player was removed. It opened exactly one subscription and received a masked sample 1.37 seconds after a replacement was registered. The Stop and Follow checks also passed.
- Physical output was disabled. This build was tested with simulated sources. The real video playback results below apply to 0.2.3.

# Theater Lighting 0.2.3 release

Tested `theater-lighting-0.2.3.ajnaddon` with SHA-256 `474bf35f9d51179eb45102a25e80676e747f628b9030b61e15dad0f67b9aed19`. Built with the official AnimeJaNai 3.13.0 Windows host and Javy 9.1.0.

- All 62 JavaScript checks passed. Coverage includes black bars through seeks and black frames, setup retry limits, the pause message, short and extended sampler closure and high-rate whole-frame reads.
- The 96×54 synthetic seek reproduction used either 12 dark columns per side or seven dark rows above and below a steady gray picture. The maximum drop in linear output after the seek fell from 23% in 0.2.2 to 0% in both 0.2.3 cases, rounded to the nearest percent.
- WebAssembly matched Node on 14 inputs. The sandboxed API 1.12 probe passed mask transport, fade, floor, brightness, unsubscribe and worker restart checks.
- All six mpv.net playback windows kept 3840×2160 upscaling active at a requested sampling rate of 30. With the [paired CUDA observers](https://github.com/the-database/animejanai-inference/commit/5bd9ff3bb7bc4952a428f6bfa18d7f43ae9277ec), the first three windows used background masking on NV12, P010 and NV12. The fourth used whole-frame P010. Each window returned 16 distinct sample IDs in 16 status polls. On stock DirectML with whole-frame sampling, NV12 returned 16 distinct IDs and P010 returned 14. Status polling verifies continued updates, not capture throughput.

## Whole-frame timing at high settings

Three trials per build and setting used the same Windows host, changing synthetic source and one Hyperk receiver on loopback. Each trial measured about 4.5 seconds. Each packet represents one output update. Ranges show the lowest and highest trial results.

| Version | Target samples/s | Reads per trial | Packets per trial | Median packet gap | 95th percentile gap |
| --- | ---: | ---: | ---: | ---: | ---: |
| 0.2.2 | 23 | 96–98 | 96–97 | 46.4–46.6 ms | 47.8–48.0 ms |
| 0.2.3 | 23 | 103–104 | 144–145 | 31.1 ms | 43.0–43.5 ms |
| 0.2.2 | 30 | 96–97 | 96–97 | 46.4–46.7 ms | 48.0–48.3 ms |
| 0.2.3 | 30 | 133–135 | 144 | 31.0–31.1 ms | 41.3–42.7 ms |

At the 30 target, 0.2.3 averaged 29.7 reads and 31.9 output packets per second. The faster timer applies to whole-frame capture. Masked sampling retains the host's 30-sample maximum and its previous timer behavior. Physical output was disabled during player tests. Controller relay behavior, Wi-Fi reliability and visible wall brightness still require a hardware test.

# Theater Lighting 0.2.2 release

The tested `theater-lighting-0.2.2.ajnaddon` has SHA-256 `3f5742ae9435b5361317874c3e27a87b47e5ec8f9fbce720039a3e0fc2032042`. Built with the official AnimeJaNai 3.13.0 Windows host and Javy 9.1.0.

- All 57 JavaScript checks passed. They cover HTTP failures and recovery, brightness refresh, changing approvals, source retries, video replacement, dark borders, paused cuts, the idle timeout and rate changes.
- WebAssembly matched Node on 14 inputs. A sandboxed API 1.12 host probe with a deterministic producer verified mask transport, the fade to black after an epoch change, brightness adjustments, independent fade ticks, Stop persistence and Follow after restart.
- On an unmodified 3.13.0 player with DirectML and the new whole-frame default, mpv.net returned 16 distinct frame IDs on NV12 and 15 on P010 after replacing the video. No mask model or extra lighting DLLs were installed.
- With the paired [native observers](https://github.com/the-database/animejanai-inference/commit/5bd9ff3bb7bc4952a428f6bfa18d7f43ae9277ec) and approved model, CUDA returned 16 distinct frame IDs in each of four observation windows. One mpv.net window played NV12, P010 and NV12 with background masking, then P010 in whole-frame mode. The player loaded `aji_cuda.dll` and `aji_analysis.dll` during masked playback.
- Upscaling stayed active at 3840×2160 in all six playback windows. Physical output was disabled for the video tests.

## Output timing

One simulated Hyperk receiver on loopback, the Windows 3.13.0 host and a changing whole-frame test source ran for about 4.5 seconds per setting. Each packet carried one output update. Host reads count observations returned by the synthetic producer. The limits below are requested maxima.

| Version | Sample limit per second | Reads | UDP packets | Median packet gap | 95th percentile | Longest gap |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 0.2.1 | 12 | 48 | 96 | 52.1 ms | 59.2 ms | 78.2 ms |
| 0.2.2 | 12 | 49 | 144 | 31.2 ms | 43.1 ms | 61.4 ms |
| 0.2.1 | 30 | 95 | 97 | 46.6 ms | 48.3 ms | 64.0 ms |
| 0.2.2 | 30 | 94 | 94 | 46.5 ms | 58.2 ms | 109.7 ms |

A fixed 28 ms timer at the 30-sample limit returned just 72 reads because the host throttles early reads. The addon uses 28 ms at the default limit and allows at least one full sample period from 23 through 30. At the 30 setting, the host delivered about 21 reads per second and the longest gap increased in this short run. These numbers do not establish physical light latency, Wi-Fi reliability or relay behavior. The live-brightness firmware fix still needs a controller bench test.

# Theater Lighting 0.2.1 release

Tested the published package with SHA-256 `b6d9a00343b225d362c2fc07f99396f4cf73e16897ae05e6f90fa212707026cb`. The build used the official Windows 3.13.0 addon host and Javy 9.1.0.

- All 50 JavaScript checks passed. The Wasm worker matched Node on 14 inputs. The host probe passed color and mask transport, playback controls, a worker restart and recovery.
- An isolated Windows x64 3.13.0 install used both observer DLLs from [upstream inference build 5bd9ff3](https://github.com/the-database/animejanai-inference/commit/5bd9ff3bb7bc4952a428f6bfa18d7f43ae9277ec) and the approved IS-Net model. **The stock 3.13.0 download omits these DLLs.**
- On an RTX 5090, mpv.net produced 16 distinct samples in each of four playback checks. The first three used background masking with NV12, P010 and NV12 video. The last used whole-frame P010. All four upscaled 1920×1080 to 3840×2160 with native CUDA. The module list during masked playback showed no TensorRT runtime.
- Physical output stayed disabled. These checks cover sample generation and playback, with no measurement of physical light behavior.

## Earlier 0.2.1 test with the single-DLL prototype

The Windows x64 3.13.0 portable release on an RTX 5090 ran the local single-DLL sampler built from AJI v0.35.1 with the native IS-Net changes. The player had the approved ONNX file, zero TensorRT component packs and no analysis engine. The mpv.net log selected `aji_cuda` for every playback. The loaded module list during masked playback included `aji_cuda.dll` and `aji_analysis.dll` with no TensorRT or ONNX parser DLLs.

- Both 0.2.0 and 0.2.1 worked. The 0.2.1 run observed 15, 16 and 16 distinct frame IDs in three masked phases (NV12 → P010 → NV12), followed by 15 IDs for whole-frame P010. Each window lasted about four seconds. Every phase upscaled 1920×1080 to 3840×2160. The addon passed 50 JavaScript checks.
- The native and TensorRT observers saw the same twelve source frames at 96×54, six each from two SDR videos. Color bytes matched exactly. Mean absolute soft mask difference was 0.000154 on a 0–1 scale. Pooled intersection over union at a threshold of 0.5 was 99.95%. Median observed GPU time for masked samples was 7.38 ms native and 7.46 ms with TensorRT. These short measurements do not establish a speed advantage or sustained playback performance.
- Hardware output was disabled. Other GPUs and the physical controllers remain untested with this build. The older TensorRT package is a separate variant.

SHA-256 for the local files

- `theater-lighting-0.2.1.ajnaddon` — `fa1be92041678a5780b20a3b77387ce44561900339a2808be5aebb9821032076`
- `aji_analysis.dll` — `26ab525a68c9048d61c41ec23b85910957e8576af40febbb705079fc687d8664`

# Theater Lighting 0.2.0 on AnimeJaNai 3.13.0 with the earlier TensorRT sampler

Tested December 12, 2026 on an RTX 5090 with the [Windows 3.13.0 portable release](https://github.com/the-database/mpv-AnimeJaNai/releases/tag/3.13.0). The clean package failed to produce CUDA samples in either mode with 0.1.8. Its inference archive lacks the two observer libraries. The same player resumed masking and whole-frame color after adding only `aji_analysis.dll` and `aji_analysis_trt.dll` compiled from [the pinned inference source](https://github.com/the-database/animejanai-inference/tree/db68893e0ef5d3a42aa722ae584cd314d506f85a). The stock upscaler, addon host and mpv.net binaries were unchanged. TensorRT runtime and builder packs and the host-approved model were available locally.

| 0.2.0 check | Result |
| --- | --- |
| JavaScript behavior | 50 passed, including palette stability, flash handling, per-light failures and paused test restoration |
| Wasm comparison | All 14 inputs matched Node, including both one-pixel palette regression inputs |
| Real host, synthetic producer | Two consecutive runs passed with the same parent data directory. Each invocation isolates its two workers |
| CUDA background playback | 8-bit to 10-bit and back in one mpv.net window. All three phases returned fresh masked samples and upscaled 1920×1080 to 3840×2160 |
| CUDA whole-frame playback | Replacing the video again produced fresh samples at 3840×2160 output |
| Stock DirectML whole-frame playback | An unmodified 3.13.0 player produced 16, 13 and 14 distinct sample IDs across three observation windows with two video replacements. Output stayed at 3840×2160 |
| Paused adjustment | Changing brightness from 0.25 to 0.46 kept frame 17 for 5.4 seconds. Light 1 preview changed from `#53585a` to `#707678`. Playback resumed with new samples |
| Loopback controller | Invalid firmware stopped packets, a null response left the worker running, a stopped retry performed a new GET, and the warm test restored the original paused color |
| Workbench with simulated DOM and clock | Pausing and resuming preserved the sequence position. The latest image selection won when two loads completed in reverse order |

In a single 4.518-second synthetic whole-frame run with a changing source and one logical pixel, the worker made 43 reads and sent 101 datagrams. Median packet spacing was 41.9 ms, the 95th percentile was 55.8 ms and the maximum was 66.8 ms. In the earlier 0.1.8 run those gaps were 46.2, 65.1 and 70.8 ms. Both runs delivered about 22 packets per second. The 33 ms timer and requested 12 samples per second are scheduling targets. These short runs do not measure physical light response.

The 3.13.0 portable SHA-256 was `0bb6d838d6800c76972315797fb4527a8cf59985f1325ba0ee1141a0127635be`. The local 0.2.0 package SHA-256 was `6e43846a816d0c0fc1e192f49bb0822ff9e9bc058bc96c4ac637a7c89445cfb3`.

Native playback used empty controller addresses and physical sending disabled. Loopback tests used a simulator. Actual light matching, relay behavior, calibration recovery in the room and long playback sessions still need physical verification.

# Historical 0.1.8 results on official AnimeJaNai 3.10.0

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

Use the build, Node, Wasm and compiled-host commands in [README.md](README.md). The compiled-host check creates a fresh directory under the supplied parent. The default Wasm check uses 12 inputs. The two extra palette inputs were supplied using `--frames` during review. Native playback additionally needs supported media, the analysis libraries, a working CUDA and TensorRT setup, and AJN’s approved model.
