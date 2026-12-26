# AnimeJaNai Theater Lighting

Theater Lighting 0.2.1 uses the playing video to drive one or two Hyperk controllers. Both follow the same scene color. Each has a separate brightness balance.

[Download the 0.2.1 addon](https://github.com/422415/AnimeJaNai-Theater-Lighting/releases/download/v0.2.1/theater-lighting-0.2.1.ajnaddon) or [view release notes and checksums](https://github.com/422415/AnimeJaNai-Theater-Lighting/releases/tag/v0.2.1).

## Choose a playback mode

| Windows player | Manager backend | Where to take scene colors |
| --- | --- | --- |
| Stock [AnimeJaNai 3.13.0](https://github.com/the-database/mpv-AnimeJaNai/releases/tag/3.13.0) | DirectML | **whole-frame** includes characters |
| 3.13.0 with compatible native CUDA observers on RTX 30 series or newer | CUDA | **background** excludes characters or **whole-frame** includes them |

**On stock Windows 3.13.0, choose DirectML and change the default source from background to whole-frame.** Restart the player after changing the backend. The stock release lacks the CUDA sampler. Installing the addon alone does not add it.

AnimeJaNai merged [native sampling](https://github.com/the-database/animejanai-inference/pull/192) and [Windows packaging](https://github.com/the-database/mpv-AnimeJaNai/pull/337). The upstream build supplies `aji_analysis.dll` and `aji_analysis_trt.dll` together under `animejanai/inference`. Keep the pair from the same build. The [validation results](VALIDATION.md) identify the build tested with this addon.

Native lighting uses CUDA for both modes without a TensorRT runtime, builder or engine. The approved IS-Net model is needed for background masking. AJN downloads it on first use unless it is already in `animejanai/analysis`. Whole-frame needs no model. Your upscaling profile may have its own TensorRT requirements. Leave those components installed if you use them.

The older experimental TensorRT patch uses the same two filenames and needs TensorRT for both modes. The upstream native build uses the TensorRT companion for masks on older supported GPUs or with `AJI_NATIVE=off`. If Windows reports error 126, check the player build and its runtime components.

Use progressive, mono SDR video with GPU decoding. HDR, interlaced, stereo and software-decoded sources are unsupported. The addon uses API 1.12 with the host’s player observation and network services. It includes no player libraries, runtime or model.

## Install and connect

1. Start with one or two Hyperk controllers using HTTP port 80 and 16-bit RGB DDP on UDP port 4048. The firmware must report `info.h16 = true` and an integer `info.leds.count` from 1 to 480. The intended hardware is QuinLED An-Penta-Plus with analog RGB+CCT lighting and custom Hyperk firmware.
2. In Manager, open **Addons → Install addon** and select `theater-lighting-0.2.1.ajnaddon`. Keep saved data on upgrade. Grant observation, frame reading, character analysis, network and storage permissions. Storage lets the addon remember Stop across restarts.
3. Under **Connection**, enter one hostname or IP address per light without a protocol or port. Click **Connect** once for each light to approve both services. Leave unused addresses empty. AJN pins approved IPs, so reconnect after an IP change or addon update. Start the addon again after Connect.
4. Select the source from the table. Save settings and play supported video. **Show color and light status** should show a frame ID and a changing preview. **Send colors to the lights** starts off on new installs.
5. Check firmware, enable **Send colors to the lights**, save and choose **Follow playback**. Use the neutral test to compare both sides. Each test lasts five seconds from the first packet for that light. The addon continues following the video while testing and returns to the current scene afterward.

**Stop sending and analysis** releases the player and stops sending. The reviewed firmware restores standby around 6.5 seconds after the last packet. To end a test early and restore playback color, choose **Follow playback**.

## Tune the room

Start with **Playback brightness** at 0.25, **Dark-scene minimum** at 0.02, **Color strength** at 1.2, **Normal transition smoothing** at 0.35 and **Scene-cut smoothing** at 0.15. A steady fade covers about 95% of the perceived color distance in three time constants. The meter reading can change at a different rate.

The minimum is a fraction of Playback brightness. A level of 1 leaves the scene estimate at full scale. The stored defaults for Light 1 and Light 2 are 0.5 and 1. For identical lamps, compare both at 1 and reduce the brighter side. Saving an output adjustment preserves a paused frame.

The first DDP push starts the Hyperk standby timer. When the controller reports a live stream, the addon restores its temporary brightness multiplier to 255 if needed. Firmware retains white mixing, channel calibration, dithering and standby. Calibration previews can suppress incoming packets.

A transport failure or incompatible firmware pauses the affected light. A temporary HTTP status error during monitoring permits continued transmission with an unconfirmed status. A successful local UDP send alone cannot verify delivery. Use **Check light firmware** to retry while stopped.

[All 18 settings and eight actions](SETTINGS.md) are also explained in Manager. The [offline guide](SETTINGS.html) opens in a browser. Saved tuning is retained when updating with saved data kept.

## How it works

AJN supplies source-frame samples before upscaling, subtitles and OSD. In background mode, each color sample arrives with its matching soft character mask. The addon estimates prominent hues in OKLab, uses linear scene luminance for brightness, rejects isolated flashes and performs time-based fades between observations. Close-ups briefly hold the previous background and then fade toward neutral. Mask processing adapts to load without altering playback FPS or the saved sample limit. Network output is off by default.

## Build and test

Source files are at the repository root. No npm dependencies are required. Use Node.js, the official 3.13.0 `addon-host/ajn-addon.exe`, and the Javy compiler specified by the included AnimeJaNai addon developer guide.

```powershell
node tests/run.cjs
node tools/build.mjs --host 'PATH/ajn-addon.exe' --compiler 'PATH/javy.exe'
node tests/wasm.mjs --host 'PATH/ajn-addon.exe' --compiler 'PATH/javy.exe' --runtime 'PATH/wasmtime.exe'
```

The build uses AJN's embedded SDK and writes `dist/theater-lighting-0.2.1.ajnaddon`. It refuses to overwrite a package or unrelated notices. If `dist` contains an earlier release, use `--output dist/0.2.1/theater-lighting-0.2.1.ajnaddon` and give the host probe the same path. Temporary files stay under `.work/`.

Rebuild checksums can differ. Published checksums identify the tested release files. The builder also copies the runtime notices alongside the package.

With .NET 10, test the compiled addon through the real host and a deterministic frame producer:

```powershell
dotnet run --project tests/host-probe -c Release '-p:AjnHostAssembly=ABSOLUTE/PATH/ajn-addon.dll' -- 'dist/theater-lighting-0.2.1.ajnaddon' 'PATH/wasmtime.exe' '.work/host-probe-data' 'PATH/ajn-addon.exe'
```

This test contacts no lights and does not exercise GPU inference. See [VALIDATION.md](VALIDATION.md) for native playback results and remaining physical testing limits.

For offline visual tuning, run `node tools/serve.mjs` and open the printed loopback URL. The workbench uses synthetic scenes, sends no light commands and shares `core.js` with the addon.

## License

The addon uses [CC BY-NC-SA 4.0](LICENSE), matching the AnimeJaNai addon SDK included in the compiled package. The embedded JavaScript runtime has separate notices in [THIRD-PARTY-NOTICES.txt](THIRD-PARTY-NOTICES.txt), also supplied with release downloads. Hyperk firmware, the masking model and GPU runtimes are separate projects with their own licenses and are not included here.
