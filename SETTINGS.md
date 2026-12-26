# Theater Lighting 0.2.5-hyperk.1 settings

Changes take effect after Save settings. Connect approves one light at a time. Keep saved data when updating and reconnect both controllers. Start the addon after Connect to resume immediately. If it was following before the connection changed, it can also resume when the next player opens. An explicit Stop stays in effect until you choose Follow playback or Start.

On Windows 3.13.0 with the native CUDA lighting patch, RTX 30 and newer GPUs can use either mode without TensorRT. Background needs the approved ONNX model. Whole-frame needs no model. Stock 3.13.0 supports DirectML whole-frame.

Start with Playback brightness 0.25, Dark-scene minimum 0.02 and Color strength 1.2. For identical lights, compare both balances at 1 using the neutral test. Reduce the brighter side first.

Use the controller for channel calibration, white mixing and standby. New Hyperk firmware owns startup brightness and preserves live adjustments. The addon leaves the existing quinled.4-alpha1 startup setting alone too. Earlier versions receive at most one correction per confirmed stream. A zero multiplier stays muted. Signal standby when playback ends is optional and requires compatible firmware. It leaves saved firmware settings alone.

A five-second test starts separately on each light when the first color is sent. Follow playback ends a test early. A stopped light can keep its last test color for up to 6.5 more seconds until the firmware returns to standby.

## Connection

### Light 1 address

Enter the first controller’s hostname or IP address, such as hyperk1.local. Click Connect to approve both control and streaming. Reconnect if its IP changes or you update the addon. Clear the field and save to disable this light.

Default blank

### Light 2 address

Enter the second controller’s hostname or IP address, such as hyperl2.local, then click Connect. Reconnect after an IP change or addon update. Use a different controller from Light 1, or leave this blank for one light.

Default blank

### Send colors to the lights

Turn on to send colors to approved controllers during playback and tests. Turn off for preview only. Analysis continues until you choose Stop sending and analysis. A manual firmware check can still contact the lights.

Default off

### Signal standby when playback ends

Ask compatible Hyperk controllers to return to standby when playback ends or you choose Stop. Disabling the addon sends nothing. Leave this off if another player shares the computer.

Default off

## Brightness and color

### Playback brightness

Adjust both lights together. 0 turns the light output black, 0.25 delivers a quarter of the calculated linear output and 1 removes the overall reduction. Scene brightness, light balance and firmware calibration still apply.

Default 0.25 · Range 0 to 1

### Dark-scene minimum

Raise this to keep dark scenes lit. A value of 0 allows darkness. At 0.02, black fades to a neutral 2% of Playback brightness before each light’s balance. High values reduce contrast between bright and dark scenes.

Default 0 · Range 0 to 1

### Color strength

Set 0 for neutral light or 1 for the estimated scene color. Try 1.2 to 1.5 for richer hues. Strong colors can get darker at the RGB limit. Adjust white-channel mixing in the controller’s calibration page.

Default 1 · Range 0 to 2

### Light 1 brightness balance

Adjust only Light 1 to match Light 2. A value of 0.5 halves the linear output. Use 1 for full balance or 0 for darkness. This affects playback, the minimum and test colors. Identical lights can start at 1 on both sides.

Default 0.5 · Range 0 to 1

### Light 2 brightness balance

Adjust only Light 2 to match Light 1. Use 1 for full balance, 0.5 for half the linear output or 0 for darkness. This affects playback, the minimum and test colors.

Default 1 · Range 0 to 1

## Transitions

### Normal transition smoothing (seconds)

Lower values follow ordinary changes faster and can reveal small fluctuations. Higher values soften motion but add lag. A steady change covers about 95% of its perceptual color distance in three times this setting. Measured brightness can move at a different rate.

Default 0.35 · Range 0.05 to 3

### Scene-cut smoothing (seconds)

Lower values make confirmed cuts respond faster. Higher values soften abrupt changes. A cut covers about 95% of the perceptual color distance in three times this setting. The effective time is limited to Normal transition smoothing.

Default 0.15 · Range 0.05 to 1

### Suppress brief flashes

Turn on to ignore a single sudden flash. A similar second sample confirms a cut. A changing scene can take a third sample, adding up to two sample intervals. If playback pauses on a cut, the new color is accepted after half a second. Turn off for immediate cuts if brief flashes are acceptable.

Default on

## Background detection

### Where to take scene colors

Whole-frame includes characters and skips the model download. Choose background to exclude characters with the approved IS-Net model. On Windows 3.13.0, the native CUDA lighting patch runs both modes without TensorRT on RTX 30 and newer GPUs. The older CUDA patch needs TensorRT and a GPU builder for masking. Stock 3.13.0 supports DirectML whole-frame. Changing this restarts sampling.

Default whole-frame · Options background and whole-frame

### Close-up color hold (seconds)

When background coverage falls too low, hold the last background hue and brightness for this many seconds, then fade toward neutral. Raise it to preserve the previous mood longer. Set 0 to start fading immediately. Applies only to background mode.

Default 1.5 · Range 0 to 5

### Required background fraction

The usable background share needed for a new color. A value of 0.08 requires 8%. Increase it to exclude more character edges and hold more often. Decrease it to use smaller patches of background. Applies only to background mode.

Default 0.08 · Range 0.01 to 0.5

## Advanced

### Player to follow

Select the player to follow by its position in the attached-player list. Use 1 for a single player. Changing this restarts observation for the chosen entry. Fractions round to the nearest whole number.

Default 1 · Range 1 to 4

### Hold paused color (seconds)

Stop sending after this many seconds without a new frame. Use 0 to hold a paused picture indefinitely. Values between 0 and 2 use 2 seconds. In background mode, a closed video releases the lights after at most 15 seconds even at 0. Firmware standby follows the stream timeout. A new frame resumes lighting.

Default 60 · Range 0 to 3600

### Analysis samples per second

Raise the analysis limit for quicker reactions or lower it to reduce work. At 23–30 in whole-frame mode, the player can capture up to 40 frames per second so the addon can sample on time. Background masking slows down under load and recovers gradually. The active limit in Status is a target. Playback FPS, RIFE and refresh rate stay unchanged.

Default 12 · Range 5 to 30

### Shadow brightness response

Use 1 for normal scene brightness. Below 1 lifts shadows and reduces contrast. Above 1 deepens shadows and increases contrast. For an overall level change, use Playback brightness. For black scenes, use Dark-scene minimum.

Default 1 · Range 0.6 to 1.5

### Firmware gamma matching

Use 2.2 for guided Hyperk calibration. With older firmware, match its analogGamma setting. Raising this value alone makes midtones brighter, and lowering it makes them darker. A mismatch changes the calibrated response.

Default 2.2 · Range 1 to 3

## Action buttons

### Follow playback

Resume analysis, retry setup on the same player or end a light test early. After three setup failures, restarting the player also retries automatically. An explicit Stop stays in effect until you choose Follow playback or Start. Enable Send colors to the lights for physical output.

### Stop sending and analysis

Stop analysis, color transmission and controller checks. The reviewed Hyperk firmware restores standby about 6.5 seconds after the last packet. Follow playback resumes tracking. Storage access lets the addon remember Stop after a restart.

### Test neutral white for 5 seconds

Send neutral white to match light levels. Requires Send colors to the lights. Each light uses Playback brightness and its own balance for five seconds from its first color packet. The current scene then returns, or firmware standby follows if stopped.

### Test warm color for 5 seconds

Send warm orange to check warm tones. Requires Send colors to the lights. Each light uses Playback brightness and its own balance for five seconds from its first color packet. The current scene then returns, or firmware standby follows if stopped.

### Test cool color for 5 seconds

Send cool blue to check cool tones. Requires Send colors to the lights. Each light uses Playback brightness and its own balance for five seconds from its first color packet. The current scene then returns, or firmware standby follows if stopped.

### Show color and light status

Show the estimated scene, analysis state, sample limits, last controller report and preview for each light. Streaming means the controller reported a live stream. A preview cannot measure actual wall brightness.

### Check light firmware

Read each approved controller’s 16-bit support, pixel count and live status without powering it on. You can retry while stopped. Check Show color and light status for each result.

### Show approved light connections

List the approved control and streaming destinations. If the address changed, click Connect again in settings and restart the addon. This action does not contact a controller.
