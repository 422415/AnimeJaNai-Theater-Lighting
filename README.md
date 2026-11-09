# AnimeJaNai Theater Lighting

Scene-driven bias lighting for two Hyperk controllers, using AnimeJaNai's addon system. Both lights follow the same background color, with separate brightness balance. Character masking keeps foreground characters from dominating the lighting; whole-frame sampling is also available.

**Version 0.1.8 targets the official Windows [AnimeJaNai 3.10.0 release](https://github.com/the-database/mpv-AnimeJaNai/releases/tag/3.10.0).** Install the single `.ajnaddon` file. A custom player patch is no longer required.

[Download the addon](https://github.com/422415/AnimeJaNai-Theater-Lighting/releases/latest) · [Every setting explained](SETTINGS.md) · [Compatibility checks](VALIDATION.md)

## Requirements

- Official AnimeJaNai 3.10.0 for Windows, including its Addons Manager. Older stock 3.9.0 does not provide the required capabilities.
- One or two Hyperk controllers exposing HTTP control on port 80 and 16-bit RGB DDP on UDP port 4048. Firmware must report `info.h16 = true`. This addon was developed for QuinLED An-Penta-Plus controllers driving analog RGB+CCT lights with custom Hyperk firmware; ordinary WLED compatibility is not assumed.
- For **background masking**: an NVIDIA GPU, TensorRT playback backend, the matching runtime and GPU builder components installed through Manager, and AJN's approved character-masking model. AJN provisions the model on first use and builds a local engine. Allow time for that first build and an internet connection if the model is not cached. Do not copy TensorRT engines between PCs.
- Supported progressive, mono SDR video. Character masking uses CUDA-decoded source frames. Whole-frame mode avoids character inference and can use AJN's supported CUDA or D3D11 sampling paths. HDR, software-decoded source frames, interlaced and stereoscopic analysis are unsupported.

The addon contains no player DLLs, CUDA runtime, model weights or prebuilt TensorRT engines. Those components belong to AnimeJaNai and are managed separately.

## Install and connect

1. Download `theater-lighting-0.1.8.ajnaddon` from Releases. In AnimeJaNai Manager, open **Addons > Install addon...** and select it. When updating, keep saved data to retain settings.
2. Review and grant the requested permissions. Player observation, analysis and frame reading provide the scene samples; network access reaches only approved light destinations; local storage remembers whether you stopped following playback.
3. In **Connection**, enter one hostname or IP address for each light, without `http://` or a port. Use the actual hostname shown by each controller. Leave an address empty to disable that light. Click **Connect** for each configured light to approve HTTP control and UDP streaming together. Reapprove connections after installing an updated package.
4. Start the addon and play supported video. Initially **Send colors to the lights** is off. Use **Show color and light status** to check that samples arrive; first-time mask setup can take a while.
5. Enable **Send colors to the lights**, save settings and choose **Follow playback**. Use the neutral, warm and cool five-second tests to match the two lights with their brightness-balance controls.

**Stop sending and analysis** releases video analysis, stops device checks and stays stopped across episodes and worker restarts. The lights return to their firmware's standby behavior when streaming times out. **Follow playback**, or manually starting a stopped addon, resumes tracking.

## Brightness, color and transitions

**Playback brightness** is the everyday overall level. A value of 1 removes the addon's overall reduction; scene luminance, each light's balance and firmware channel calibration still determine actual light output. Light 1 starts at 0.5 balance and Light 2 at 1 for continuity with earlier versions. Adjust both for your room; identical lights can start at 1/1.

While streaming, the addon maintains the firmware's live brightness multiplier at 255 and recovers if calibration resets it. Firmware still owns channel calibration, white mixing and PWM dithering. The addon does not save firmware configuration or take over an inactive firmware calibration preview.

Try **Dark-scene minimum = 0.02**, **Color strength = 1.2**, **Normal transition smoothing = 0.35**, and **Scene-cut smoothing = 0.15**. Raise Color strength toward 1.5 for richer lighting. The minimum is relative to Playback brightness; dim scenes retain their hue, while true black fades toward a neutral floor. Transition values are time constants: a steady target is about 95% reached after three times the setting. Fades update around 30 times a second, independently of analysis sampling.

All 18 settings and eight actions have descriptions in Manager and in the [settings guide](SETTINGS.md). Advanced controls start collapsed. Saving settings applies them. Existing saved tuning is retained when updating with saved data kept.

## How it works

AJN supplies paired source-frame color and soft character-mask samples, before upscaling, subtitles and OSD. The addon estimates a background palette in linear light, retains prominent lighting hues, suppresses isolated flashes and smooths transitions. Close-ups briefly hold the last trusted background and then fade toward neutral. Slow masking reduces the optional analysis rate; it does not change video FPS, RIFE or display refresh rate.

The addon uses API 1.12, `settings` 1.2 and `playerFrames` 1.1. It uses AJN's approved `skytnt.anime-seg.isnetis.v1` analysis model through the host, with no second decoder or screen capture. Network output is off by default. Each controller is checked before streaming; failed HTTP health checks pause that light until it reconnects. UDP transmission alone cannot confirm physical delivery.

## Build and test

Source files are at the repository root. No npm dependencies are required. Use Node.js, the official 3.10.0 `addon-host/ajn-addon.exe`, and the Javy compiler specified by the included AnimeJaNai addon developer guide.

```powershell
node tests/run.cjs
node tools/build.mjs --host 'PATH/ajn-addon.exe' --compiler 'PATH/javy.exe'
node tests/wasm.mjs --host 'PATH/ajn-addon.exe' --compiler 'PATH/javy.exe' --runtime 'PATH/wasmtime.exe'
```

The build uses AJN's embedded SDK and writes `dist/theater-lighting-0.1.8.ajnaddon`. It refuses to overwrite existing output; use `--output another-name.ajnaddon` for another build. Temporary files stay under `.work/`.

AJN embeds a temporary compilation filename, so rebuild checksums can differ. Published checksums identify the tested release files. The builder also copies the runtime notices alongside the package.

With .NET 10, test the compiled addon through the real host and a deterministic frame producer:

```powershell
dotnet run --project tests/host-probe -c Release '-p:AjnHostAssembly=ABSOLUTE/PATH/ajn-addon.dll' -- 'dist/theater-lighting-0.1.8.ajnaddon' 'PATH/wasmtime.exe' '.work/host-probe-data' 'PATH/ajn-addon.exe'
```

This test contacts no lights and does not exercise GPU inference. See [VALIDATION.md](VALIDATION.md) for native playback results and remaining physical testing limits.

For offline visual tuning, run `node tools/serve.mjs` and open the printed loopback URL. The workbench uses synthetic scenes, sends no light commands and shares `core.js` with the addon.

## License

The addon uses [CC BY-NC-SA 4.0](LICENSE), matching the AnimeJaNai addon SDK included in the compiled package. The embedded JavaScript runtime has separate notices in [THIRD-PARTY-NOTICES.txt](THIRD-PARTY-NOTICES.txt), also supplied with release downloads. Hyperk firmware, the masking model and GPU runtimes are separate projects with their own licenses and are not included here.
