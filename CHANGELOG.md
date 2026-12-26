# Changelog

## 0.2.5-hyperk.1

- Respect the playback brightness mode on Hyperk alpha2 and preserve live dimming and mute. Alpha1 keeps its startup mode. Older controllers receive at most one correction per confirmed stream.
- Add optional standby signaling for compatible firmware. Disabling the addon stays silent, including during a light test.
- Allow a brief zero LED count during a controller restart and show the brightness owner in light status.

## 0.2.4

- Resume lighting automatically when the selected player restarts after three setup failures. Check for a replacement every two seconds without retrying the failed player. **Follow playback** still retries in the same player, and **Stop** prevents automatic recovery.

## 0.2.3

- Keep the brightness of letterboxed and 4:3 video stable after seeks and black frames.
- Stop automatic setup retries after three consecutive failures, include the host detail and let **Follow playback** restart setup.
- Keep the pause timeout message visible. Positive holds below two seconds use two seconds. New installs default to a 60-second hold. Existing saved values, including 0 for unlimited pause, still apply.
- End the lighting stream after 15 seconds of continuous background sampler closure. Short gaps between videos still preserve the color.
- Pace whole-frame reads at the selected 23–30 sample rate while continuing fades on the faster timer. Preserve the host's mask rate limit.

## 0.2.2

- Keep confirmed lights streaming through two missed HTTP checks. Resend static pixels while applying live brightness and for half a second afterward.
- Default to whole-frame on new installs. Explain masking setup and stock DirectML support, retry stalled setup with increasing delays and recover from unexpected host errors.
- Hold color across sampler restarts and sample-rate edits. Smooth transitions after seeks and file changes, settle a cut during pause and stabilize black-bar detection on dark scenes.
- Shorten the default output timer interval. Use a full sample period at higher limits to avoid skipping alternate reads.
- Add an optional pause timeout. Preserve an explicit Stop when approvals change and resume interrupted playback on the next activation.

## 0.2.1

- Explain native CUDA lighting in Manager and the settings guides. Clarify the playback choices available on stock Windows 3.13.0.
- Verify native color sampling and IS-Net masking with AnimeJaNai's upstream observer DLLs. The player supplies those components separately. Existing 0.2.0 installations also support the native sampler.

## 0.2.0

- Isolate controller and approval failures. Recheck pixel count and 16-bit support during playback. Report inactive streams separately from confirmed ones.
- Wake supported Hyperk controllers with DDP. Set the temporary brightness multiplier only after live confirmation and preserve calibration control.
- Keep paused colors during tuning. Time tests from each light’s first packet and return to the current video afterward.
- Stabilize palette selection and near-black hue. Confirm a changing cut within three samples. Prevent single flashes from reviving a stale close-up color.
- Restore sampling speed after overload, keep recoverable subscriptions and handle player closure during rate changes.
- Update all Manager descriptions, settings guides, workbench timing and preview behavior. Keep existing settings keys, defaults and addon ID.
- Target Windows 3.13.0 with separate CUDA analysis libraries. Stock DirectML can use whole-frame color.

## 0.1.8

- First standalone public release for official AnimeJaNai 3.10.0.
- Built using the official release's addon host and SDK. No player patch is required.
- Standalone installation, settings and build documentation; generic controller examples.
- Preserves 0.1.7's color processing, settings defaults and saved-data identity.

## Earlier development versions

- **0.1.7:** kept retry, keepalive and fade deadlines continuous across Stop and Follow; recovered lights can reconnect without restarting the addon.
- **0.1.6:** persistent Stop state, HTTP health checks, adaptive background analysis rate and BT.470BG SDR support.
- **0.1.5:** grouped settings with descriptions and collapsed Advanced controls; one Connect action per light; richer scene hues, dark-scene floor and separate normal/cut smoothing.
