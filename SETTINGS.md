# Theater Lighting 0.1.8 settings

Changes take effect after Save settings. Connect saves and approves that light address separately. Existing values survive an addon update when you keep saved data.

Start with Playback brightness 0.25, Dark-scene minimum 0.02 and Color strength 1.2. Normal smoothing 0.35 seconds and cut smoothing 0.15 seconds are useful starting points. These are suggestions, not a reset of your saved values.

Brightness 1 does not force every scene or LED channel to maximum: scene luminance, per-light balance and firmware calibration still apply. Light balance is a linear output ratio, not a perceived brightness percentage. Firmware white sharing is adjusted in the controller calibration page, not in this addon.

Advanced is collapsed initially; open its arrow to see the remaining four controls. All settings are described below.

## Connection

### Light 1 address

Enter hyperk1.local or this controller's IP address, then click Connect once to approve both light control and color streaming. Changing the address selects a different controller and requires Connect again. Leave empty and save to disable this light.

Default: ""

### Light 2 address

Enter this controller's hostname, such as hyperk2.local, or its IP address, then click Connect once to approve both light control and color streaming. Changing the address selects a different controller and requires Connect again. Leave empty and save to disable this light.

Default: ""

### Send colors to the lights

Off: calculate and preview colors without automatically contacting the lights. On: send colors to connected lights while following playback or running a test. Save settings to apply. This does not turn off video analysis; Stop sending also releases analysis.

Default: false

## Brightness and color

### Playback brightness

The everyday level for both lights: 0 = dark, 0.25 = 25% linear output, 1 = no overall reduction. Raising it makes all scenes brighter; scene brightness still follows the video. Light balance and firmware channel calibration still apply. The addon maintains the firmware's live brightness at full while streaming.

Default: 0.25 · Range: 0 to 1

### Dark-scene minimum

Raise this to keep dark scenes lit; lower it for deeper blacks. 0 allows darkness; 0.02 sets a floor at 2% of Playback brightness before each light's balance. Dim scenes keep their hue; true black fades toward neutral. A high floor reduces the contrast between light and dark scenes.

Default: 0 · Range: 0 to 1

### Color strength

0 removes color, 1 keeps the estimated scene hue and strength, and values above 1 make colors richer. Try 1.2-1.5 for more visible lighting hues. Lower values look more neutral. At the RGB output limit, stronger color may become darker. Neutral scenes remain neutral; this does not control firmware white-channel mixing.

Default: 1 · Range: 0 to 2

### Light 1 brightness balance

Use this once to match Light 1 to Light 2. 1 = no reduction, 0.5 = half its linear output, 0 = dark. Raising it makes only Light 1 brighter; lowering it makes only Light 1 dimmer. It scales playback, the dark-scene minimum and test colors. The starting value is 0.5; adjust it to suit your room.

Default: 0.5 · Range: 0 to 1

### Light 2 brightness balance

Use this once to match Light 2 to Light 1. 1 = no reduction, 0.5 = half its linear output, 0 = dark. Raising it makes only Light 2 brighter; lowering it makes only Light 2 dimmer. It scales playback, the dark-scene minimum and test colors. The starting value is 1.

Default: 1 · Range: 0 to 1

## Transitions

### Normal transition smoothing (seconds)

Controls ordinary color changes. Lower values follow faster but reveal more small fluctuations; higher values smooth changes but feel slower. Default 0.35. This is a time constant: a steady target is about 95% reached after 3 times this value, not after a fixed delay. Fades update about 30 times per second.

Default: 0.35 · Range: 0.05 to 3

### Scene-cut smoothing (seconds)

Controls the faster fade after a large scene change is confirmed. Lower values make cuts more immediate; higher values soften them. Default 0.15. Like normal smoothing, about 95% of a steady change takes 3 times this value. The effective value cannot exceed Normal transition smoothing. Flash suppression can add one analysis sample before a cut is accepted.

Default: 0.15 · Range: 0.05 to 1

### Suppress brief flashes

On: wait for a second similar analysis sample before accepting a large color change. This rejects isolated flashes but adds about one sample of delay (roughly 0.08 seconds at 12 samples/s). Off: accept the first large change, which follows cuts sooner but can make the lights flash. This is independent of RIFE.

Default: true

## Background detection

### Where to take scene colors

background: exclude characters using a GPU mask, so scenery and room lighting drive the lights. Requires NVIDIA, the TensorRT playback backend, matching runtime/builder components and the approved masking model. whole-frame: include the entire video, including characters, using supported frame sampling without character inference. Changing this restarts the video subscription.

Default: "background" · Choices: background, whole-frame

### Close-up color hold (seconds)

When too little usable background remains, keep the last trusted background color for this long, then gradually fade toward neutral instead of taking character colors. Higher values hold the earlier mood longer; lower values neutralize sooner. 0 starts that fade immediately. Only affects background mode; it does not freeze playback or lock brightness.

Default: 1.5 · Range: 0 to 5

### Required background fraction

The minimum visible background needed to trust a new color. 0.08 means 8% of the usable image. Raising this makes close-ups hold or neutralize more often, reducing character-color leaks. Lowering it follows smaller background patches but trusts less evidence. Only affects background mode.

Default: 0.08 · Range: 0.01 to 0.5

## Advanced

### Player to follow

Choose the player's position in AJN's attached-player list, starting at 1. Leave at 1 when using one player. With multiple players, changing this selects that numbered entry when the subscription restarts. Use whole numbers; fractions are rounded.

Default: 1 · Range: 1 to 4

### Analysis samples per second

Maximum new analyses per second. If mask processing falls behind for several seconds, the addon reduces its live rate using measured sample age and producer drops. The saved limit is unchanged; status reports both requested and effective rates. Saving settings or restarting the addon retries the saved limit. Dropped analysis samples are not dropped video frames. Default 12; fractions are rounded. Light fades still update about 30 times/s. This does not change video FPS, RIFE or display refresh rate.

Default: 12 · Range: 5 to 30

### Shadow brightness response

Leave at 1 for the normal scene-brightness relationship. Below 1 lifts darker scenes more than bright scenes; above 1 darkens them and increases contrast. Use Playback brightness for the overall level and Dark-scene minimum for black scenes. This changes brightness response, not transition speed.

Default: 1 · Range: 0.6 to 1.5

### Firmware gamma matching

Leave at 2.2 for the guided Hyperk calibration engine. With legacy firmware, match its analogGamma value. This encodes linear color for the controller. Raising it without changing the firmware makes mid-level output brighter; lowering it makes it darker and mismatches calibration. Use Playback brightness for normal adjustment.

Default: 2.2 · Range: 1 to 3

## Action buttons

### Follow playback

Resume scene analysis and automatic color tracking after Stop sending or a test. Physical output also requires Send colors to the lights to be enabled. Re-subscribes to the selected player, which also retries character-mask setup.

### Stop sending and analysis

Stop color output, device checks and video analysis immediately. The lights return to their firmware standby behavior when streaming times out. Use Follow playback to resume; this does not change your saved brightness settings.

### Test neutral white for 5 seconds

Send a full-white reference scaled by Playback brightness and each light's balance, then return to the prior playback mode. Useful for matching light levels; video scenes are usually dimmer. Requires Send colors to the lights.

### Test warm color for 5 seconds

Send a fixed warm orange at your Playback brightness and per-light balance, then return to the prior playback mode. Use it to compare warm output between the lights. Requires Send colors to the lights.

### Test cool color for 5 seconds

Send a fixed cool blue at your Playback brightness and per-light balance, then return to the prior playback mode. Use it to compare cool output between the lights. Requires Send colors to the lights.

### Show color and light status

Display the current color, usable background coverage, analysis readiness and connection status for each light. This reports the addon's calculation, not measured LED or wall brightness. It does not change output.

### Check light firmware

Read the connected controllers' firmware status and LED count. This sends a read-only request even if automatic light output is off; it does not power a light on or save its configuration. Keep the addon running, then use Show color and light status for the result.

### Show approved light connections

List the HTTP control and UDP streaming destinations approved for this addon. Each light needs both, created together by its Connect button. This is a diagnostic view and does not contact the lights.
