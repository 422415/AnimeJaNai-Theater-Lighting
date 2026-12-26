/* Shared by the Wasm addon, offline workbench and tests. No host or device I/O. */
var TheaterColor = (() => {
    "use strict";
    const clamp = (x, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x));
    const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
    const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    const distanceSquared = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
    const luminance = c => .2126 * c[0] + .7152 * c[1] + .0722 * c[2];
    const srgbDecode = c => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4;
    const srgbEncode = c => c <= .0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - .055;
    const defaults = { saturation: 1, brightness: .25, minimumLightLevel: 0, response: 1, settling: .35,
        cutTime: .15, flashGuard: true, minCoverage: .08, closeupHold: 1.5 };

    function toLab(c) {
        const l = Math.cbrt(.4122214708 * c[0] + .5363325363 * c[1] + .0514459929 * c[2]);
        const m = Math.cbrt(.2119034982 * c[0] + .6806995451 * c[1] + .1073969566 * c[2]);
        const s = Math.cbrt(.0883024619 * c[0] + .2817188376 * c[1] + .6299787005 * c[2]);
        return [.2104542553 * l + .793617785 * m - .0040720468 * s,
            1.9779984951 * l - 2.428592205 * m + .4505937099 * s,
            .0259040371 * l + .7827717662 * m - .808675766 * s];
    }
    function fromLab(c) {
        const l = (c[0] + .3963377774 * c[1] + .2158037573 * c[2]) ** 3;
        const m = (c[0] - .1055613458 * c[1] - .0638541728 * c[2]) ** 3;
        const s = (c[0] - .0894841775 * c[1] - 1.291485548 * c[2]) ** 3;
        return [4.0767416621 * l - 3.3077115913 * m + .2309699292 * s,
            -1.2684380046 * l + 2.6097574011 * m - .3413193965 * s,
            -.0041960863 * l - .7034186147 * m + 1.707614701 * s];
    }
    function gamut(lab) {
        // At the bright boundary, lower the level instead of washing out color.
        // Only negative channels require reducing chroma at this hue/lightness.
        const good = rgb => rgb.every(v => v >= -1e-7);
        let rgb = fromLab(lab);
        if (!good(rgb)) {
            let low = 0, high = 1;
            for (let i = 0; i < 12; i++) {
                const mid = (low + high) / 2;
                if (good(fromLab([lab[0], lab[1] * mid, lab[2] * mid]))) low = mid;
                else high = mid;
            }
            rgb = fromLab([lab[0], lab[1] * low, lab[2] * low]);
        }
        const peak = Math.max(1, ...rgb);
        return rgb.map(v => clamp(v / peak));
    }
    function raiseFloor(linear, floor) {
        const y = luminance(linear);
        if (y >= floor) return linear;
        // Lift the existing light color first. Add neutral only for actual
        // black or a requested floor that exceeds this hue's output limit.
        if (y > 1e-12) {
            const scale = Math.min(floor / y, 1 / Math.max(...linear));
            linear = linear.map(v => v * scale);
        }
        const liftedY = luminance(linear);
        return liftedY < floor ? mix(linear, [1, 1, 1], (floor - liftedY) / (1 - liftedY)) : linear;
    }
    function decodeTransfer(value, transfer) {
        if (transfer === "srgb") return srgbDecode(value);
        if (transfer === "bt.1886" || transfer === "gamma2.4") return value ** 2.4;
        if (transfer === "gamma2.2") return value ** 2.2;
        if (transfer === "gamma2.8") return value ** 2.8;
        throw new Error("Unsupported transfer: " + transfer + ". Supply normalized SDR pixels.");
    }
    let lastTransfer, transferTable;
    function to709Matrix(primaries) {
        if (primaries === "bt.709" || primaries === "bt709") return null;
        // D65 SMPTE-C / EBU primaries -> linear Rec.709. Never relabel HDR as SDR.
        const m = primaries === "bt.601-525" ?
            [[.939542, .050181, .010277], [.017772, .965793, .016435], [-.001622, -.004371, 1.005993]] :
            primaries === "bt.601-625" ?
            [[1.044043, -.044043, 0], [0, 1, 0], [0, .011793, .988207]] : null;
        if (!m) throw new Error("Unsupported primaries: " + primaries);
        return m;
    }
    function validate(frame, mask) {
        const { width: w, height: h } = frame;
        if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1 || w * h > 320 * 180 ||
            !["bgra8", "rgba8"].includes(frame.format) || frame.pixels.length !== w * h * 4 ||
            (frame.stride !== undefined && frame.stride !== w * 4)) throw new Error("Invalid color sample.");
        if (!frame.color || frame.color.range !== "full") throw new Error("A declared full-range SDR color sample is required.");
        if (mask && (mask.frameId !== frame.frameId || mask.epoch !== frame.epoch ||
            mask.width !== w || mask.height !== h || mask.values.length !== w * h)) {
            throw new Error("The foreground mask does not match this frame and epoch.");
        }
    }
    function estimate(frame, mask = null, options = {}, crop = null, now = 0) {
        validate(frame, mask);
        const cfg = Object.assign({}, defaults, options), w = frame.width, h = frame.height;
        const rgb = [], pixels = frame.pixels, swap = frame.format === "bgra8";
        const matrix = to709Matrix(frame.color.primaries);
        if (!transferTable || lastTransfer !== frame.color.transfer) {
            transferTable = Array.from({ length: 256 }, (_, i) => decodeTransfer(i / 255, frame.color.transfer));
            lastTransfer = frame.color.transfer;
        }
        const table = transferTable;
        let totalY = 0;
        for (let i = 0; i < w * h; i++) {
            const r = table[pixels[4 * i + (swap ? 2 : 0)]], g = table[pixels[4 * i + 1]],
                b = table[pixels[4 * i + (swap ? 0 : 2)]];
            const color = matrix ? matrix.map(row => Math.max(0, row[0]*r + row[1]*g + row[2]*b)) : [r, g, b];
            rgb.push(color); totalY += luminance(color);
        }
        // Only paired near-black borders are cropped; an all-black image remains measurable.
        const darkRow = y => {
            let dark = 0;
            for (let x = 0; x < w; x++) if (Math.max(...rgb[y * w + x]) < .0005) dark++;
            return dark / w >= .95;
        };
        const darkCol = x => {
            let dark = 0;
            for (let y = 0; y < h; y++) if (Math.max(...rgb[y * w + x]) < .0005) dark++;
            return dark / h >= .95;
        };
        let top = 0, left = 0;
        while (top < Math.floor(h * .24) && darkRow(top) && darkRow(h - 1 - top)) top++;
        while (left < Math.floor(w * .24) && darkCol(left) && darkCol(w - 1 - left)) left++;
        if (top < 2) top = 0;
        if (left < 2) left = 0;
        // Four dark edges can be a fade or a title. Keep confirmed bars where
        // they still fit, without learning a new crop from this frame.
        if (crop && (crop.width !== w || crop.height !== h))
            Object.assign(crop, { width: w, height: h, top: 0, left: 0, initialized: false });
        if (top && left) {
            top = crop ? Math.min(top, crop.top) : 0;
            left = crop ? Math.min(left, crop.left) : 0;
        } else if (crop && !crop.initialized) {
            // Start at the first clear picture's aspect ratio.
            crop.initialized = true;
            crop.growAt = now + .25;
        } else if (crop) {
            const grow = now >= crop.growAt ? 1 : 0;
            top = Math.min(top, crop.top + grow);
            left = Math.min(left, crop.left + grow);
            if (grow) crop.growAt = now + .25;
        }
        if (crop) { crop.top = top; crop.left = left; }
        const activeArea = (w - 2 * left) * (h - 2 * top);
        let areaWeight = 0, weightedY = 0, sumY = 0;
        const points = [], bins = new Array(4096), occupied = [];
        for (let y = top; y < h - top; y++) for (let x = left; x < w - left; x++) {
            const i = y * w + x, lum = luminance(rgb[i]);
            let foreground = 0;
            if (mask) {
                // A one-pixel conservative guard avoids borrowing bright hair/outline edges.
                for (let yy = Math.max(0, y - 1); yy <= Math.min(h - 1, y + 1); yy++)
                    for (let xx = Math.max(0, x - 1); xx <= Math.min(w - 1, x + 1); xx++) {
                        const v = mask.values[yy * w + xx];
                        if (!Number.isFinite(v) || v < 0 || v > 1) throw new Error("Invalid foreground confidence.");
                        foreground = Math.max(foreground, v);
                    }
            }
            const weight = (1 - foreground) ** 2;
            areaWeight += weight; weightedY += weight * lum; sumY += lum;
            if (weight > 0) {
                // Merge nearby encoded colors before clustering. Keep each bin's true
                // linear mean and area, so this does not brighten dark pixels or give
                // bright pinpoints extra votes. At most 4096 representatives.
                const key = (pixels[4 * i] >> 4) * 256 + (pixels[4 * i + 1] >> 4) * 16 + (pixels[4 * i + 2] >> 4);
                if (!bins[key]) { bins[key] = [0, 0, 0, 0]; occupied.push(key); }
                const bin = bins[key]; bin[3] += weight;
                for (let c = 0; c < 3; c++) bin[c] += rgb[i][c] * weight;
            }
        }
        const coverage = areaWeight / activeArea, fullY = sumY / activeArea;
        if (totalY === 0) return { linear: [0, 0, 0], coverage, confidence: 1, black: true,
            luminance: 0, palette: [], source: mask ? "background" : "whole frame" };
        if (coverage < cfg.minCoverage || !occupied.length) return { linear: null, coverage,
            confidence: 0, black: false, luminance: fullY, palette: [], source: "background unavailable" };
        // Fix tie breaking independently of the order in which colors appear.
        occupied.sort((a, b) => a - b);
        for (const key of occupied) {
            const bin = bins[key];
            points.push({ lab: toLab([bin[0] / bin[3], bin[1] / bin[3], bin[2] / bin[3]]), weight: bin[3] });
        }

        // Area-weighted perceptual palette. Bright pinpoints do not get extra votes.
        const mean = [0, 0, 0];
        for (const p of points) for (let j = 0; j < 3; j++) mean[j] += p.lab[j] * p.weight / areaWeight;
        // An invented center at the global mean can remain empty and collapse
        // two distinct colors into one cluster when a single pixel changes.
        const centers = [points.reduce((a, b) => b.weight > a.weight ? b : a).lab];
        for (let k = 1; k < Math.min(3, points.length); k++) {
            let winner = points[0], best = -1;
            for (const p of points) {
                let nearest = Infinity;
                for (const c of centers) nearest = Math.min(nearest, distanceSquared(c, p.lab));
                const score = nearest * p.weight;
                if (score > best) { best = score; winner = p; }
            }
            centers.push(winner.lab.slice());
        }
        let counts, sums;
        for (let pass = 0; pass < 5; pass++) {
            counts = [0, 0, 0]; sums = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
            for (const p of points) {
                let at = 0, nearest = Infinity;
                for (let k = 0; k < centers.length; k++) {
                    const d = distanceSquared(p.lab, centers[k]);
                    if (d < nearest) { nearest = d; at = k; }
                }
                counts[at] += p.weight;
                for (let j = 0; j < 3; j++) sums[at][j] += p.lab[j] * p.weight;
            }
            for (let k = 0; k < centers.length; k++) if (counts[k]) centers[k] = sums[k].map(v => v / counts[k]);
        }
        const palette = centers.map((lab, i) => ({ lab, share: counts[i] / areaWeight }))
            .filter(p => p.share > .001).sort((a, b) => b.share - a.share);
        // Favor prominent colored regions over clouds/gray without selecting a
        // hard winner. Area still dominates: the color preference is capped at 4x,
        // so tiny colorful accents cannot take over a mostly neutral scene.
        // Relative chroma keeps this preference independent of scene brightness.
        const weights = palette.map(p => p.share ** 3 *
            (1 + 3 * clamp(Math.hypot(p.lab[1], p.lab[2]) / Math.max(1e-6, .2 * p.lab[0]))));
        const total = weights.reduce((a, b) => a + b, 0);
        const dominant = [0, 1, 2].map(j => palette.reduce((sum, p, i) => sum + p.lab[j] * weights[i], 0) / total);
        let chosen = mix(mean, dominant, .8);
        // Small absolute chroma can still be a meaningful lighting tint in a
        // dim scene. Do not erase it with a fixed near-neutral threshold.
        chosen = [chosen[0], chosen[1] * cfg.saturation, chosen[2] * cfg.saturation];
        let linear = gamut(chosen);
        const targetY = weightedY / areaWeight, currentY = luminance(linear);
        if (currentY > 1e-9) linear = linear.map(v => v * targetY / currentY);
        const peak = Math.max(1, ...linear);
        linear = linear.map(v => v / peak);
        // Suppress chroma noise gradually before the floor lifts it into view.
        const u = clamp(targetY / .001);
        if (u < 1) linear = mix([targetY, targetY, targetY], linear, u * u * (3 - 2 * u));
        return { linear, coverage, confidence: clamp(coverage / .3), black: false,
            luminance: targetY, palette, source: mask ? "background" : "whole frame" };
    }

    class Pipeline {
        constructor(options = {}) { this.options = Object.assign({}, defaults, options); this.reset(); }
        reset() { this.state = null; this.lastTime = null; this.epoch = null; this.pending = null;
            this.reference = null; this.lastTrusted = null; this.lastId = null; this.lastResult = null; this.fastUntil = -1;
            this.target = null; this.raw = null; this.crop = {}; }
        update(frame, mask = null, now = 0, retune = false) {
            if (!Number.isFinite(now)) throw new Error("A finite observation time is required.");
            if (this.lastTime !== null && now < this.lastTime) this.reset();
            if (frame.epoch !== this.epoch && this.state) {
                // A seek invalidates the scene history, but not the displayed color
                // or the bars. Visible picture immediately shrinks a stale crop.
                const displayed = this.state, crop = this.crop;
                this.reset();
                this.crop = crop;
                this.state = this.target = this.reference = displayed;
                this.lastTime = this.lastTrusted = now;
                this.fastUntil = now + 3 * this.options.cutTime;
            }
            if (!retune && frame.frameId !== undefined && frame.frameId === this.lastId && this.lastResult) return this.lastResult;
            // Integrate the previous target up to this observation's arrival.
            // New targets then start from the current output, without a sample-rate step.
            this.advance(now);
            this.epoch = frame.epoch; this.lastId = frame.frameId;
            const cfg = this.options, raw = estimate(frame, mask, cfg, this.crop, now);
            // Include the floor in the fade target: colored shadows then fade
            // smoothly toward the neutral black-scene floor instead of holding
            // their hue until an abrupt near-zero cutoff. Undo response here;
            // it and playback brightness are applied after temporal smoothing.
            const sourceFloor = Math.pow(cfg.minimumLightLevel, 1 / cfg.response);
            let target = raw.linear ? toLab(raiseFloor(raw.linear, sourceFloor)) : null, state = "following", cut = false;
            if (!target) {
                const held = this.lastTrusted === null ? Infinity : now - this.lastTrusted;
                const neutral = [Math.cbrt(raw.luminance), 0, 0];
                target = this.state ? mix(this.state, neutral, clamp((held - cfg.closeupHold) / 4)) : neutral;
                state = held <= cfg.closeupHold ? "holding background" : "fading to neutral";
                this.pending = null;
            } else {
                // A long close-up may have faded well away from the last trusted hue.
                const baseline = this.pending ? this.pending.baseline :
                    this.raw && !this.raw.linear ? this.state : this.reference;
                if (!retune && baseline && distance(target, baseline) > .10) {
                    // A similar pair confirms a cut. Three consecutive departures
                    // also count, even when a new scene keeps changing.
                    if (cfg.flashGuard && (!this.pending ||
                        (this.pending.count < 2 && distance(target, this.pending.color) >= .08))) {
                        this.pending = { color: target, baseline, since: now, count: this.pending ? this.pending.count + 1 : 1 };
                        target = this.target || baseline;
                        state = "checking scene change";
                    } else cut = true;
                }
                if (state !== "checking scene change") {
                    this.lastTrusted = now; this.reference = target.slice(); this.pending = null;
                }
            }
            if (retune) this.state = target.slice();
            if (cut) this.fastUntil = now + 3 * cfg.cutTime;
            this.target = target; this.raw = Object.assign({}, raw, { state, cut });
            return this.advance(now);
        }
        advance(now) {
            if (!Number.isFinite(now)) throw new Error("A finite observation time is required.");
            if (!this.target) return null;
            // A pause may leave no second frame to confirm the cut.
            if (this.pending && now - this.pending.since >= .5) {
                const acceptedAt = this.pending.since + .5;
                this.target = this.reference = this.pending.color;
                this.lastTime = Math.max(this.lastTime, acceptedAt);
                this.lastTrusted = acceptedAt;
                this.fastUntil = acceptedAt + 3 * this.options.cutTime;
                this.raw.state = "following";
                this.raw.cut = true;
                this.pending = null;
            }
            const cfg = this.options, dt = this.lastTime === null ? 0 : clamp(now - this.lastTime, 0, .25);
            const fast = clamp(this.fastUntil - (now - dt), 0, dt);
            const decay = fast / Math.max(.01, Math.min(cfg.cutTime, cfg.settling)) + (dt - fast) / Math.max(.01, cfg.settling);
            this.state = this.state === null ? this.target.slice() : mix(this.state, this.target, 1 - Math.exp(-decay));
            this.lastTime = now;
            let linear = gamut(this.state);
            const y = luminance(linear), response = y > 0 ? Math.pow(y, cfg.response) / y : 0;
            const scale = Math.min(response * cfg.brightness, 1 / Math.max(1e-9, ...linear));
            linear = linear.map(v => clamp(v * scale));
            // Perceptual interpolation can dip below the floor between targets.
            // Keep the transition's hue when correcting that small level dip.
            linear = raiseFloor(linear, cfg.minimumLightLevel * cfg.brightness);
            this.lastResult = Object.assign({}, this.raw, { linear });
            return this.lastResult;
        }
    }
    function encode(linear, gain = 1, gamma = 2.2, depth = 16) {
        if (!linear || linear.length !== 3 || !linear.every(Number.isFinite) || gain < 0 || gain > 1 ||
            gamma < 1 || gamma > 3 || ![8, 16].includes(depth)) throw new Error("Invalid light encoding parameters.");
        const max = depth === 16 ? 65535 : 255;
        return linear.map(v => Math.round(max * clamp(v * gain) ** (1 / gamma)));
    }
    function packets(rgb, sequence = 1, ledCount = 1, depth = 16) {
        if (!Number.isInteger(ledCount) || ledCount < 1 || ledCount > 480 || ![8, 16].includes(depth) ||
            rgb.length !== 3 || !rgb.every(v => Number.isInteger(v) && v >= 0 && v <= (depth === 16 ? 65535 : 255))) {
            throw new Error("Invalid DDP payload.");
        }
        const bpp = depth === 16 ? 6 : 3, payload = new Uint8Array(ledCount * bpp);
        for (let i = 0; i < ledCount; i++) for (let c = 0; c < 3; c++) {
            if (depth === 16) { payload[i * bpp + c * 2] = rgb[c] >> 8; payload[i * bpp + c * 2 + 1] = rgb[c] & 255; }
            else payload[i * bpp + c] = rgb[c];
        }
        const result = [];
        for (let offset = 0; offset < payload.length; offset += 1440) {
            const length = Math.min(1440, payload.length - offset), bytes = new Uint8Array(10 + length);
            const header = new DataView(bytes.buffer);
            bytes[0] = offset + length === payload.length ? 0x41 : 0x40;
            bytes[1] = sequence; bytes[2] = depth === 16 ? 0x0c : 0x0b; bytes[3] = 1;
            header.setUint32(4, offset); header.setUint16(8, length);
            bytes.set(payload.subarray(offset, offset + length), 10); result.push(bytes);
        }
        return result;
    }
    function hex(linear, gain = 1) {
        return "#" + linear.map(v => Math.round(clamp(srgbEncode(clamp(v * gain))) * 255).toString(16).padStart(2, "0")).join("");
    }
    return { defaults, toLab, fromLab, gamut, decodeTransfer, luminance, estimate, Pipeline, encode, packets, hex };
})();
if (typeof module !== "undefined") module.exports = TheaterColor;
