/* Host lifecycle and Hyperk output. Color estimation is shared with the workbench. */
class TheaterAddon {
    constructor(ajn) {
        this.ajn = ajn; this.requests = []; this.subscription = null; this.playerId = null;
        this.following = ajn.storage.get("following") !== false;
        this.testUntil = 0; this.color = null; this.lastSend = -10;
        this.message = this.following ? "Starting" : "Sending remains stopped. Choose Follow playback to resume.";
        this.now = 0; this.nextDiscover = 0; this.timerOrigin = 0; this.timerRunning = false;
        this.configure();
    }
    startTimer() {
        if (this.timerRunning) return;
        // elapsedMs belongs to this timer, not the worker. Keep retry, keepalive,
        // fade and test deadlines on the same clock after Stop -> Follow.
        this.timerOrigin = this.now;
        this.ajn.timers.set("lighting", 33); this.timerRunning = true;
    }
    stopTimer() {
        this.ajn.timers.clear("lighting"); this.timerRunning = false;
    }
    release() {
        if (this.subscription) {
            try { this.sourceApi.unsubscribe(this.subscription); }
            catch (error) { if (!["player_closed", "subscription_not_found"].includes(error.code)) throw error; }
        }
        this.subscription = null; this.playerId = null;
        this.color = null; this.sample = null; this.nativeStatus = null;
        if (this.pipeline) this.pipeline.reset();
    }
    cancelRequests() {
        for (const r of this.requests) if (!r.cancelled) {
            this.ajn.network.cancel(r.id); r.cancelled = true;
        }
    }
    configure() {
        this.release(); this.cancelRequests();
        this.settings = this.ajn.settings.get();
        this.settings.playerNumber = Math.round(this.settings.playerNumber);
        this.settings.frameRate = Math.round(this.settings.frameRate);
        this.effectiveRate = this.settings.frameRate; this.rateWindow = null;
        this.hostInfo = this.ajn.info();
        this.sourceApi = this.settings.colorSource === "background" ? this.ajn.playerAnalysis : this.ajn.playerFrames;
        this.pipeline = new TheaterColor.Pipeline(this.settings);
        this.color = null; this.sample = null; this.testUntil = 0; this.nextDiscover = 0;
        this.lights = [1, 2].map(i => ({ number: i, name: this.settings["light" + i + "Address"].trim().toLowerCase(),
            udpName: "hyperk" + i + "-ddp", httpName: "hyperk" + i + "-http", gain: this.settings["gain" + i],
            sequence: 0, state: "not connected", retryAt: 0, nextCheck: 0, ready: false, pending: false }));
        // Analysis stays at its subscribed rate; inexpensive color fades run at 30 Hz.
        if (this.following) this.startTimer();
        else this.stopTimer();
        this.lastSend = -10;
    }
    status() {
        return { message: this.message, sendingEnabled: this.settings.sendToLights,
            source: this.settings.colorSource, following: this.following,
            requestedSampleRate: this.settings.frameRate, effectiveSampleRate: this.effectiveRate,
            sample: this.sample, analysis: this.nativeStatus, lights: this.lights.map(l => ({ name: l.name, state: l.state,
                gain: l.gain, leds: l.leds, preview: this.color ? TheaterColor.hex(this.color, l.gain) : "#000000" })) };
    }
    destinations() {
        const available = this.ajn.network.selections().destinations;
        for (const l of this.lights) {
            if (!l.name) continue;
            const find = (name, protocol, port) => {
                const authority = l.name.includes(":") ? "[" + l.name.replace(/^\[|\]$/g, "") + "]" : l.name;
                const found = available.filter(d => d.name === name && d.protocol === protocol && d.origin === protocol + "://" + authority + ":" + port);
                if (found.length !== 1) throw new Error("Connect Light " + l.number + " in the addon settings to approve “" + l.name + "”.");
                return found[0];
            };
            l.udp = find(l.udpName, "udp", 4048); l.http = find(l.httpName, "http", 80);
        }
        const active = this.lights.filter(l => l.name);
        if (!active.length) throw new Error("Configure at least one light address and click Connect.");
        if (active.length === 2 && active[0].name === active[1].name)
            throw new Error("Select different addresses for the two lights.");
    }
    request(light, phase) {
        if (light.pending || this.requests.length >= 4 || this.now < light.retryAt) return;
        const options = ["inspect", "monitor"].includes(phase) ? { path: "/json" } : {
            method: "POST", path: "/json/state", headers: { "Content-Type": "application/json" },
            body: JSON.stringify(phase === "brightness" ? { bri: 255 } : { on: true, live: true, bri: 255 }) };
        const id = this.ajn.network.request(light.http.id, options).requestId;
        this.requests.push({ id, light, phase, cancelled: false });
        light.pending = true;
        if (phase === "inspect") light.state = "checking firmware";
        if (phase === "power") light.state = "enabling stream";
    }
    pollRequests() {
        for (const r of this.requests.slice()) {
            const response = this.ajn.network.result(r.id);
            if (response.state === "pending") continue;
            this.requests.splice(this.requests.indexOf(r), 1); r.light.pending = false;
            if (r.cancelled) continue;
            const l = r.light;
            if (response.state === "failed" || response.status < 200 || response.status >= 300) {
                l.state = response.error ? response.error.message : "HTTP " + response.status;
                if (response.state === "failed" || !["monitor", "brightness"].includes(r.phase)) {
                    l.ready = false; l.inspected = false;
                }
                l.needsBrightness = false; l.nextCheck = l.retryAt = this.now + 5; continue;
            }
            if (["inspect", "monitor"].includes(r.phase)) {
                l.nextCheck = this.now + 2;
                let data;
                try { data = JSON.parse(new TextDecoder().decode(response.body)); }
                catch (_) { l.state = "Invalid Hyperk response"; l.ready = false; l.inspected = false; l.retryAt = this.now + 5; continue; }
                const info = data.info || {}, count = info.leds && info.leds.count;
                if (r.phase === "monitor") {
                    // Calibration restores firmware standby brightness. Reclaim only
                    // the live multiplier after DDP resumes; previews keep control.
                    const bri = data.state && data.state.bri;
                    l.needsBrightness = info.live === true && Number.isInteger(bri) && bri !== 255;
                    continue;
                }
                if (info.h16 !== true || !Number.isInteger(count) || count < 1 || count > 480) {
                    l.state = "Requires Hyperk 16-bit support and 1–480 logical pixels";
                    l.retryAt = this.now + 5; continue;
                }
                l.leds = count; l.inspected = true; l.live = info.live; l.state = "firmware checked";
            } else {
                l.ready = true; l.state = "ready"; l.needsBrightness = false;
                l.nextCheck = this.now + 2;
                // Resend even a paused, unchanged color with the restored multiplier.
                l.lastValues = null;
            }
        }
    }
    readObservation() {
        const masked = this.settings.colorSource === "background";
        const capability = this.hostInfo.capabilities[masked ? "playerAnalysis" : "playerFrames"];
        if (!this.sourceApi || !capability || capability.major !== 1) {
            this.message = masked ? "The native analysis API is unavailable in this host. Use the offline workbench to evaluate masks." :
                "This host does not expose player frames.";
            return null;
        }
        if (this.now >= this.nextDiscover) {
            this.nextDiscover = this.now + 1;
            const players = this.sourceApi.list();
            if (this.playerId && !players.some(p => p.playerId === this.playerId)) {
                this.release(); this.color = null; this.pipeline.reset();
            }
            if (!this.subscription) {
                const p = players[this.settings.playerNumber - 1];
                if (!p) { this.message = "Waiting for the selected AJN player."; return null; }
                this.subscription = this.sourceApi.subscribe(p.playerId,
                    { stage: "source", width: 96, height: 54, maxFps: this.effectiveRate }).subscriptionId;
                this.playerId = p.playerId;
            }
            if (masked) {
                this.nativeStatus = this.sourceApi.status(this.subscription);
                if (!["ready", "processing"].includes(this.nativeStatus.state)) {
                    this.message = this.nativeStatus.message || "Native analysis: " + this.nativeStatus.state;
                }
            }
        }
        if (!this.subscription) return null;
        if (masked && this.nativeStatus && ["unsupportedFormat", "failed", "modelMissing", "closed"].includes(this.nativeStatus.state)) {
            this.color = null; this.pipeline.reset(); return null;
        }
        const frame = this.sourceApi.read(this.subscription);
        return frame ? (masked ? TheaterAnalysis.observation(frame) : { frame, mask: null }) : null;
    }
    acceptObservation(observation) {
        if (this.settings.colorSource === "background" && !observation.mask) throw new Error("A matching foreground mask is required.");
        const frame = observation.frame;
        const output = this.pipeline.update(frame, observation.mask, this.now);
        this.color = output.linear; this.lastSampleAt = this.now;
        this.sample = { frameId: frame.frameId, epoch: frame.epoch, ptsSeconds: frame.ptsSeconds,
            coverage: output.coverage, source: output.source, state: output.state, color: TheaterColor.hex(output.linear),
            model: frame.analysis ? frame.analysis.model : null };
        this.message = output.source === "whole frame" ? "Following whole-frame color; characters are included." : "Following background color.";
        this.adjustSampling(frame);
    }
    adjustSampling(frame) {
        // Only the addon adapts its optional mask workload. Never slow playback
        // or change the user's saved sampling limit, and never count repeats.
        const age = frame.analysis && frame.analysis.sampleAgeMs;
        if (!this.subscription || !Number.isFinite(age) || age <= 0 || !Number.isFinite(frame.producerDrops)) return;
        let window = this.rateWindow;
        if (!window || window.epoch !== frame.epoch) {
            this.rateWindow = { epoch: frame.epoch, time: this.now, drops: frame.producerDrops,
                id: frame.frameId, age, count: 1 };
            return;
        }
        if (window.id === frame.frameId) return;
        window.id = frame.frameId; window.age += age; window.count++;
        if (this.now - window.time < 2 || window.count < 4) return;
        const mean = window.age / window.count;
        if (frame.producerDrops - window.drops > 3 && mean > 800 / this.effectiveRate) {
            const rate = Math.max(1, Math.min(this.effectiveRate - 1, Math.floor(800 / mean)));
            if (rate < this.effectiveRate) {
                const replacement = this.sourceApi.subscribe(this.playerId,
                    { stage: "source", width: 96, height: 54, maxFps: rate }).subscriptionId;
                this.sourceApi.unsubscribe(this.subscription);
                this.subscription = replacement; this.effectiveRate = rate;
            }
        }
        this.rateWindow = null;
    }
    send(force = false) {
        if (!this.settings.sendToLights || !this.color) return;
        this.destinations();
        for (const l of this.lights) if (l.name) {
            if (!l.ready) this.request(l, l.inspected ? "power" : "inspect");
            else if (l.needsBrightness) this.request(l, "brightness");
            else if (this.now >= l.nextCheck) this.request(l, "monitor");
        }
        let sent = false;
        for (const l of this.lights) if (l.name && l.ready) {
            const values = TheaterColor.encode(this.color, l.gain, this.settings.gamma);
            if (!force && l.lastValues && values.every((v, i) => v === l.lastValues[i]) && this.now - l.lastSend < 2) continue;
            l.sequence = l.sequence % 15 + 1;
            for (const packet of TheaterColor.packets(values, l.sequence, l.leds))
                this.ajn.network.sendDatagram(l.udp.id, packet);
            l.lastValues = values; l.lastSend = this.now;
            l.state = "streaming";
            sent = true;
        }
        if (sent) this.lastSend = this.now;
    }
    tick(elapsedMs) {
        this.now = this.timerOrigin + elapsedMs / 1000;
        this.pollRequests();
        if (this.testUntil > this.now) { this.send(true); return; }
        if (this.testUntil) { this.testUntil = 0; this.color = null; this.pipeline.reset(); }
        if (!this.following) {
            if (!this.requests.length) this.stopTimer();
            return;
        }
        let observation;
        try { observation = this.readObservation(); }
        catch (error) {
            if (!["player_closed", "player_not_found", "frame_format_unavailable", "frame_unavailable", "analysis_unavailable"].includes(error.code)) throw error;
            this.release(); this.color = null; this.message = error.message; return;
        }
        if (observation) this.acceptObservation(observation);
        else if (this.color && this.now - this.lastSampleAt > 2 && (!this.nativeStatus || ["ready", "processing"].includes(this.nativeStatus.state)))
            this.message = "No new frames; holding the last color (pause/idle).";
        if (this.color) {
            const output = this.pipeline.advance(this.now);
            if (output) { this.color = output.linear; if (this.sample) this.sample.color = TheaterColor.hex(this.color); }
        }
        this.send();
    }
    action(id) {
        if (id === "status") return this.status();
        if (id === "destinations") return this.ajn.network.selections();
        if (id === "stop") {
            this.following = false; this.testUntil = 0; this.color = null;
            this.ajn.storage.set("following", false); this.stopTimer();
            this.release(); this.cancelRequests();
            for (const l of this.lights) { l.ready = false; l.inspected = false; l.state = "stopped"; }
            this.message = "Sending stopped; the lights will use their firmware standby setting.";
        } else if (id === "follow") {
            this.release(); this.following = true; this.nextDiscover = 0;
            this.ajn.storage.set("following", true); this.startTimer();
            this.message = "Following enabled.";
        }
        else if (id === "inspect") {
            this.startTimer();
            this.destinations();
            for (const l of this.lights) if (l.name) this.request(l, "inspect");
            this.message = "Checking firmware. This action does not power the lights on.";
        } else if (["neutral", "warm", "cool"].includes(id)) {
            if (!this.settings.sendToLights) return { message: "Enable Send colors to the lights in settings before a physical light test. The offline workbench has virtual previews." };
            const c = { neutral: [1, 1, 1], warm: [1, .22, .04], cool: [.06, .2, 1] }[id];
            this.color = c.map(v => v * this.settings.brightness);
            this.testUntil = this.now + 5; this.send(true);
            this.startTimer();
            this.message = "Five-second " + id + " test, then return to the prior playback mode.";
        }
        return this.status();
    }
    event(event) {
        if (event.name === "start" && event.data && event.data.reason === "manual") this.action("follow");
        if (event.name === "settings.changed") { this.configure(); return this.status(); }
        if (event.name === "stop") {
            if (event.data && event.data.reason === "disabled") this.ajn.storage.set("following", false);
            this.release(); this.cancelRequests(); this.stopTimer(); return;
        }
        if (event.name === "timer" && event.data.timerId === "lighting") {
            try { this.tick(event.data.elapsedMs); }
            catch (error) {
                if (["permission_denied", "destination_not_granted", "rate_limited", "capacity_exceeded", "bandwidth_exceeded"].includes(error.code)) {
                    this.message = error.message; return;
                }
                // Configuration/input errors are visible; unexpected programmer errors propagate.
                if (error instanceof Error && !error.code && /^(Connect |Select different|Configure at least|Unsupported |Invalid |A declared)/.test(error.message)) {
                    this.color = null; this.message = error.message; return;
                }
                throw error;
            }
            return;
        }
        if (event.name === "action") return this.action(event.data.id);
        return this.status();
    }
}
let theaterInstance = null;
function onEvent(event, ajn) {
    if (!theaterInstance) theaterInstance = new TheaterAddon(ajn);
    return theaterInstance.event(event);
}
if (typeof module !== "undefined") module.exports = { TheaterAddon };
