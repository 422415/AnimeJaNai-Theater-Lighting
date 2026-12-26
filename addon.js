/* Host lifecycle and Hyperk output. Color estimation is shared with the workbench. */
const testColors = { neutral: [1, 1, 1], warm: [1, .22, .04], cool: [.06, .2, 1] };
const playerCheckMs = 2000;
const stockHelp = "On stock AJN 3.13.0, select whole-frame and use DirectML.";
const analysisMessages = {
    idle: "Background analysis did not start.",
    provisioningModel: "Downloading and verifying the character mask model.",
    loading: "Loading the character mask model.",
    buildingEngine: "Preparing the GPU for character masking.",
    waitingForFrame: "Waiting for a video frame to analyze.",
    closed: "Waiting for the next video in this player.",
    unsupportedFormat: "Background masking needs supported SDR CUDA frames and a compatible player. " + stockHelp,
    failed: "Background analysis failed. " + stockHelp,
    modelMissing: "The character mask model is missing. Check the download or select whole-frame."
};

class TheaterAddon {
    constructor(ajn) {
        this.ajn = ajn;
        this.hostInfo = ajn.info();
        this.requests = [];
        this.now = this.timerOrigin = this.nextDiscover = this.nextRead = this.networkRetry = 0;
        this.timerRunning = false;
        this.subscription = this.playerId = this.test = null;
        this.persist = this.allowed("storage.read") && this.allowed("storage.write");
        this.checking = false;
        const saved = this.persist && ajn.storage.get("following");
        this.following = saved !== false;
        if (saved && typeof saved.disabledWith === "string") {
            const current = this.approvals();
            this.following = current !== null && saved.disabledWith !== current;
            ajn.storage.set("following", this.following);
        }
        this.message = this.following ? "Starting" : "Sending remains stopped. Choose Follow playback to resume.";
        this.configure();
    }
    allowed(permission) {
        return this.hostInfo.permissions.includes(permission);
    }
    approvals() {
        if (!this.allowed("network.connect")) return null;
        return JSON.stringify(this.ajn.network.selections().destinations.map(d => d.id).sort());
    }
    startTimer() {
        // Masks have a strict 30 Hz host cap. Allow a full sample period at high rates.
        const { frameRate, colorSource } = this.settings;
        const waiting = this.setupFailures >= 3 && !this.test && !this.requests.length;
        const interval = waiting ? playerCheckMs :
            colorSource === "background" && frameRate >= 23 ? Math.ceil(1000 / frameRate) : 28;
        if (this.timerRunning && this.timerInterval === interval) return;
        this.timerInterval = interval;
        this.timerOrigin = this.now;
        this.ajn.timers.set("lighting", interval);
        this.timerRunning = true;
    }
    stopTimer() {
        this.ajn.timers.clear("lighting");
        this.timerRunning = false;
    }
    clearScene() {
        this.color = this.sample = this.observation = null;
        this.pipeline.reset();
    }
    unsubscribe(id) {
        try { this.sourceApi.unsubscribe(id); }
        catch (error) {
            if (!["player_closed", "subscription_not_found"].includes(error.code)) throw error;
        }
    }
    release(retrying = false) {
        if (this.subscription) this.unsubscribe(this.subscription);
        this.subscription = null;
        if (!retrying) {
            this.playerId = this.nativeStatus = null;
            this.setupFailures = 0;
        }
        this.clearScene();
        this.nextRead = this.nextDiscover = 0;
        this.rateWindow = this.pendingRate = this.lastFrame = null;
        this.closedSince = null;
        this.effectiveRate = this.settings.frameRate;
    }
    cancelRequests(light) {
        for (const r of this.requests) {
            if (r.cancelled || (light && light !== r.light)) continue;
            try { this.ajn.network.cancel(r.id); }
            catch (error) {
                if (error.code !== "request_not_found") throw error;
            }
            r.light.refreshUntil = 0;
            r.cancelled = true;
            r.light.pending = false;
        }
    }
    configure() {
        const old = this.settings;
        const s = this.settings = { ...this.ajn.settings.get() };
        s.playerNumber = Math.round(s.playerNumber);
        s.frameRate = Math.round(s.frameRate);
        if (s.idleTimeout > 0) s.idleTimeout = Math.max(2, s.idleTimeout);
        if (!old) this.pipeline = new TheaterColor.Pipeline(s);
        const changed = key => !old || old[key] !== s[key];
        const sourceChanged = changed("colorSource") || changed("playerNumber");
        if (sourceChanged) {
            this.release();
            this.sourceApi = s.colorSource === "background" ? this.ajn.playerAnalysis : this.ajn.playerFrames;
            if (this.following) this.message = "Waiting for a new video sample.";
        }
        if (!sourceChanged && changed("frameRate")) {
            this.rateWindow = null;
            if (this.subscription) this.pendingRate = s.frameRate;
            else this.effectiveRate = s.frameRate;
        }
        this.pipeline.options = s;
        if (this.observation) {
            const retune = ["saturation", "minimumLightLevel", "response", "minCoverage",
                "flashGuard", "closeupHold"].some(changed);
            const { frame, mask } = this.observation;
            const result = retune ? this.pipeline.update(frame, mask, this.now, true) : this.pipeline.advance(this.now);
            this.setOutput(result);
        }
        if (old && (changed("light1Address") || changed("light2Address") || !s.sendToLights)) this.endTest();
        this.lights = [1, 2].map(i => {
            const previous = this.lights && this.lights[i - 1];
            const name = s["light" + i + "Address"].trim().toLowerCase();
            const gain = s["gain" + i];
            if (previous && previous.name === name && !changed("sendToLights")) {
                if (gain !== previous.gain || changed("gamma") || sourceChanged) previous.lastValues = null;
                previous.gain = gain;
                return previous;
            }
            if (previous) {
                if (old.sendToLights && s.sendToLights) this.finishStream(previous);
                this.cancelRequests(previous);
            }
            return { number: i, name, gain, sequence: 0, state: name ? "not connected" : "unused",
                ready: false, retryAt: 0, pending: false, nextCheck: 0, live: null };
        });
        this.nextResolve = 0;
        if (this.following || this.test || this.requests.length) this.startTimer();
        else this.stopTimer();
    }
    outputFor(light) {
        if (this.test && light.testing) return testColors[this.test].map(v => v * this.settings.brightness);
        return this.color;
    }
    status() {
        let message = this.message;
        if (this.test) message = this.lights.some(l => l.testing && l.until) ?
            "Running the five-second " + this.test + " test." : "Waiting for a light to start the " + this.test + " test.";
        if (!this.persist) message += " Allow storage read and write to remember Follow or Stop across restarts.";
        return { message, sendingEnabled: this.settings.sendToLights,
            source: this.settings.colorSource, following: this.following,
            requestedSampleRate: this.settings.frameRate, effectiveSampleRate: this.effectiveRate,
            sample: this.sample, analysis: this.nativeStatus, lights: this.lights.map(l => {
                const output = this.outputFor(l);
                const stale = l.state === "streaming" && this.now - l.checkedAt > 5;
                return { name: l.name, state: stale ? "sending, confirmation overdue" : l.state,
                    gain: l.gain, leds: l.leds, live: stale ? null : l.live, firmwareBrightness: l.brightness,
                    brightnessOwner: l.owner,
                    checkedSecondsAgo: l.checkedAt == null || !this.timerRunning ? null : Math.round(this.now - l.checkedAt),
                    preview: output ? TheaterColor.hex(output, l.gain) : "#000000" };
            }) };
    }
    invalidate(l, reason, delay = 5) {
        l.state = reason;
        l.ready = false;
        l.live = null;
        l.leds = l.checkedAt = l.lastValues = l.brightness = null;
        l.retryAt = this.now + delay;
        l.needsBrightness = false;
        l.checkFailures = l.refreshUntil = 0;
    }
    destinations(force = false) {
        if (!force && this.now < this.nextResolve) return this.connected;
        this.nextResolve = this.now + 2;
        const permitted = this.allowed("network.connect");
        const available = permitted ? this.ajn.network.selections().destinations : [];
        const resolved = [];
        for (const l of this.lights) {
            if (!l.name) continue;
            const authority = l.name.includes(":") ? "[" + l.name.replace(/^\[|\]$/g, "") + "]" : l.name;
            const find = (suffix, protocol, port) => available.find(d =>
                d.name === "hyperk" + l.number + "-" + suffix && d.protocol === protocol &&
                d.origin === protocol + "://" + authority + ":" + port);
            const udp = find("ddp", "udp", 4048), http = find("http", "http", 80);
            const duplicate = udp && resolved.some(other => other.name === l.name ||
                (udp.addresses[0] && other.udp.addresses[0] === udp.addresses[0]));
            if (!udp || !http || duplicate) {
                this.cancelRequests(l);
                this.invalidate(l, duplicate ? "Both lights point to the same controller. Choose a different address." :
                    permitted ? "Connect Light " + l.number + " in settings to approve " + l.name + "." :
                    "Allow network.connect to control lights.", 0);
                l.udp = l.http = null;
                l.testing = false;
                continue;
            }
            if (!l.udp || l.udp.id !== udp.id || l.http.id !== http.id) {
                this.cancelRequests(l);
                this.invalidate(l, "connected", 0);
            }
            l.udp = udp; l.http = http;
            resolved.push(l);
        }
        if (!resolved.length) {
            const configured = this.lights.find(l => l.name);
            this.message = configured ? configured.state : "Configure at least one light address and click Connect.";
        }
        this.connected = resolved;
        return resolved;
    }
    networkFailure(l, error, phase, delay = 1) {
        if (error.code === "network_rate_exceeded") this.networkRetry = this.now + 1;
        const denied = ["permission_denied", "destination_not_granted"].includes(error.code);
        if (denied) this.nextResolve = 0;
        l.needsBrightness = false;
        if (!denied && l.ready && (phase === "monitor" || phase === "brightness") && ++l.checkFailures < 3) {
            // A lost HTTP reply does not mean the independent UDP stream failed.
            l.live = null;
            l.state = "sending unconfirmed (" + error.message + ")";
            l.nextCheck = this.now + 1;
            return;
        }
        this.cancelRequests(l);
        this.invalidate(l, error.message, delay);
    }
    request(l, phase, manual = false) {
        if (l.pending || this.requests.length >= 4 || this.now < this.networkRetry ||
            (!manual && this.now < l.retryAt)) return false;
        const options = phase === "brightness" ? {
            method: "POST", path: "/json/state", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ bri: 255 })
        } : { path: "/json" };
        try {
            const id = this.ajn.network.request(l.http.id, options).requestId;
            this.requests.push({ id, light: l, phase, manual });
            l.pending = true;
            // Older firmware can repaint standby while applying the brightness multiplier.
            if (phase === "brightness") l.refreshUntil = Infinity;
            if (phase === "inspect") l.state = "checking firmware";
            return true;
        } catch (error) {
            this.networkFailure(l, error, phase);
            return false;
        }
    }
    pollRequests() {
        for (const r of this.requests.slice()) {
            let response;
            try { response = this.ajn.network.result(r.id); }
            catch (error) { response = { state: "failed", error, retryDelay: 1 }; }
            if (response.state === "pending") continue;
            this.requests.splice(this.requests.indexOf(r), 1);
            if (r.cancelled) continue;
            const l = r.light;
            l.pending = false;
            l.needsBrightness = false;
            if (r.phase === "brightness") l.refreshUntil = this.now + .5;
            if (response.state === "failed" || response.status < 200 || response.status >= 300) {
                this.networkFailure(l, response.error || { message: "HTTP " + response.status },
                    r.phase, response.retryDelay || 5);
                continue;
            }
            l.retryAt = 0;
            l.nextCheck = this.now + 2;
            if (r.phase === "brightness") {
                l.lastValues = null;
                continue;
            }
            let data;
            try { data = JSON.parse(new TextDecoder().decode(response.body)); }
            catch (error) {
                if (!(error instanceof SyntaxError)) throw error;
            }
            const info = data && data.info, count = info && info.leds && info.leds.count;
            if (info && info.h16 === true && count === 0) {
                this.networkFailure(l, {message:"Controller is restarting its LED driver"}, r.phase, 1);
                continue;
            }
            if (!info || info.h16 !== true || !Number.isInteger(count) || count < 1 || count > 480) {
                this.invalidate(l, info ? "Requires Hyperk 16-bit support and 1–480 logical pixels" : "Invalid Hyperk response");
                continue;
            }
            if (l.leds !== count) l.lastValues = null;
            l.checkFailures = 0;
            l.leds = count; l.ready = true; l.checkedAt = this.now;
            l.live = typeof info.live === "boolean" ? info.live : null;
            const bri = data.state && data.state.bri;
            l.brightness = Number.isInteger(bri) ? bri : null;
            // Alpha1 implements the same startup setting without reporting it.
            // Leave its choice alone even if the first poll sees a dimmed lamp.
            l.owner = typeof info.addonBrightness === "boolean" ?
                (info.addonBrightness ? "addon" : "controller") :
                info.cn === "Hyperk_0.0.5-quinled.4-alpha1" ? "firmware" : "legacy";
            l.streamStop = info.streamStop === true;
            const started = l.lastSend != null && this.now - l.lastSend < 6 && l.lastValues;
            if (l.live === false) l.claimed = false;
            if (started && l.live === true && !l.claimed && Number.isInteger(bri)) {
                l.claimed = true;
                l.needsBrightness = l.owner === "legacy" && bri > 0 && bri < 255;
            }
            if (!started) {
                l.state = "firmware checked";
                l.nextCheck = this.now + .25;
            } else l.state = l.live ? "streaming" : l.live === false ?
                "sending, controller reports inactive" : "sending unconfirmed";
        }
        if (this.checking && !this.requests.some(r => r.manual && !r.cancelled)) {
            this.checking = false;
            this.message = this.lights.filter(l => l.name).map(l => "Light " + l.number + " — " + l.state).join(". ");
        }
    }
    retrySource(reason) {
        // Keep the failed player's identity while releasing its sampler. Reopening
        // that sampler can start the entire model download again.
        this.release(true);
        if (++this.setupFailures >= 3) {
            this.nextDiscover = this.now + playerCheckMs / 1000;
            this.message = reason + " Setup stopped after 3 failures. Restart the player or choose Follow playback to retry.";
            return;
        }
        const delay = this.setupFailures * 3;
        this.nextDiscover = this.now + delay;
        this.message = reason + " Retrying in " + delay + " seconds.";
    }
    readObservation() {
        const masked = this.settings.colorSource === "background";
        const capability = this.hostInfo.capabilities[masked ? "playerAnalysis" : "playerFrames"];
        if (!this.sourceApi || !capability || capability.major !== 1) {
            this.message = masked ? "The native analysis API is unavailable. Check player.analysis permission." :
                "This host does not expose player frames.";
            return null;
        }
        if (this.now < this.nextRead) return null;
        if (this.now >= this.nextDiscover) {
            const players = this.sourceApi.list();
            if (this.subscription && !players.some(p => p.playerId === this.playerId)) this.release();
            this.nextDiscover = this.now + 1;
            if (!this.subscription) {
                const p = players[this.settings.playerNumber - 1];
                if (this.setupFailures >= 3 && (!p || p.playerId === this.playerId)) {
                    this.nextDiscover = this.now + playerCheckMs / 1000;
                    return null;
                }
                if (!p) { this.message = "Waiting for the selected AJN player."; return null; }
                if (this.setupFailures && p.playerId !== this.playerId) {
                    this.setupFailures = 0;
                    this.message = "New player detected. Waiting for a video sample.";
                }
                this.playerId = p.playerId;
                this.subscribe(this.effectiveRate);
                this.subscribedAt = this.now;
                this.nativeStatus = null;
            }
            if (masked) {
                this.nativeStatus = this.sourceApi.status(this.subscription);
                const state = this.nativeStatus.state;
                const message = analysisMessages[state];
                if (["failed", "modelMissing", "idle"].includes(state)) {
                    const detail = this.nativeStatus.message;
                    this.retrySource(detail ? message + " " + detail : message);
                    return null;
                }
                if (state === "closed") this.closedSince ??= this.now;
                else this.closedSince = null;
                const held = this.lastFrame && !this.color;
                if (message && !(held && (state === "closed" || state === "waitingForFrame")))
                    this.message = message;
                if (state === "unsupportedFormat") this.clearScene();
            }
            if (!this.lastFrame && this.now - this.subscribedAt > 10 &&
                (!masked || this.nativeStatus.state === "waitingForFrame"))
                this.message = "Waiting for video. CUDA playback needs a matching aji_analysis.dll. " + stockHelp;
        }
        if (!this.subscription) return null;
        if (this.pendingRate) {
            this.subscribe(this.pendingRate);
            this.pendingRate = null;
        }
        if (masked && this.nativeStatus.state === "unsupportedFormat") return null;
        if (this.readPeriod) {
            // Advance the sampling deadline, not the time of the last callback.
            // A 31 ms callback should not halve a 30 Hz analysis limit.
            if (this.now < this.nextSample) return null;
            if (this.now - this.nextSample >= this.readPeriod) this.nextSample = this.now;
            this.nextSample += this.readPeriod;
        }
        // The sampler can be briefly closed while the same player opens another file.
        const frame = this.sourceApi.read(this.subscription);
        if (!frame || (this.lastFrame && frame.epoch === this.lastFrame.epoch && frame.frameId === this.lastFrame.id))
            return null;
        return masked ? TheaterAnalysis.observation(frame) : { frame, mask: null };
    }
    subscribe(rate) {
        const previous = this.subscription;
        // Whole-frame capture can run ahead of the timer. Pace the reads locally
        // so the user's limit still controls how many frames we analyze.
        const paced = this.settings.colorSource === "whole-frame" && rate >= 23;
        this.subscription = this.sourceApi.subscribe(this.playerId,
            { stage: "source", width: 96, height: 54, maxFps: paced ? 40 : rate }).subscriptionId;
        this.readPeriod = paced ? 1 / rate : 0;
        this.nextSample = this.now;
        this.effectiveRate = rate;
        if (previous) this.unsubscribe(previous);
    }
    setOutput(output) {
        this.color = output.linear;
        const { frame } = this.observation;
        this.sample = { frameId: frame.frameId, epoch: frame.epoch, ptsSeconds: frame.ptsSeconds,
            coverage: output.coverage, source: output.source, state: output.state, color: TheaterColor.hex(output.linear),
            model: frame.analysis ? frame.analysis.model : null };
    }
    acceptObservation(observation) {
        if (this.settings.colorSource === "background" && !observation.mask) throw new Error("A matching foreground mask is required.");
        const frame = observation.frame;
        const output = this.pipeline.update(frame, observation.mask, this.now);
        this.observation = observation;
        this.setOutput(output);
        this.lastSampleAt = this.now;
        this.lastFrame = { epoch: frame.epoch, id: frame.frameId };
        this.setupFailures = 0;
        this.closedSince = null;
        this.message = this.sample.source === "whole frame" ? "Following whole-frame color. Characters are included." :
            "Following background color.";
        this.adjustSampling(frame);
    }
    adjustSampling(frame) {
        const age = frame.analysis && frame.analysis.sampleAgeMs;
        if (!this.subscription || !Number.isFinite(age) || age <= 0 || !Number.isFinite(frame.producerDrops)) return;
        const window = this.rateWindow;
        if (!window || window.epoch !== frame.epoch) {
            this.rateWindow = { epoch: frame.epoch, time: this.now, drops: frame.producerDrops,
                id: frame.frameId, age, count: 1 };
            return;
        }
        if (window.id === frame.frameId) return;
        window.id = frame.frameId; window.age += age; window.count++;
        const elapsed = this.now - window.time;
        if (elapsed < 2 || window.count < 4) return;
        const mean = window.age / window.count, drops = frame.producerDrops - window.drops;
        const rate = this.effectiveRate;
        if (drops > 3 && mean > 800 / rate) {
            if (rate > 1) this.subscribe(Math.max(1, Math.floor(800 / mean)));
        } else if (rate < this.settings.frameRate && drops === 0 && mean < 500 / rate) {
            // Require sustained spare capacity before trying a faster subscription.
            if (elapsed < 6) return;
            this.subscribe(Math.min(this.settings.frameRate, Math.ceil(rate * 1.5)));
        }
        this.rateWindow = null;
    }
    followFrame() {
        let observation;
        try {
            observation = this.readObservation();
            if (observation) this.acceptObservation(observation);
        } catch (error) {
            if (["player_closed", "player_not_found", "subscription_not_found"].includes(error.code)) {
                this.release();
                this.message = error.message;
            } else if (["frame_unavailable", "analysis_unavailable"].includes(error.code)) {
                this.retrySource(error.message + " " + stockHelp);
            } else {
                // Keep a live subscription for format changes and transient host errors.
                this.nextRead = this.nextDiscover = this.now + 1;
                this.message = error.message;
                if (error.code === "frame_format_unavailable")
                    this.message += " " + stockHelp;
                if (["frame_format_unavailable", "permission_denied", "feature_unavailable"].includes(error.code) ||
                    /^(Unsupported |Invalid |A declared|The foreground mask)/.test(error.message))
                    this.clearScene();
                else if (!error.code && (error instanceof TypeError || error instanceof ReferenceError)) throw error;
            }
        }
        if (!this.color) return;
        const idle = this.now - this.lastSampleAt;
        if (this.closedSince !== null && this.now - this.closedSince >= 15) {
            this.clearScene();
            this.message = "Video ended. Lighting resumes with the next video frame.";
        } else if (this.settings.idleTimeout > 0 && idle >= this.settings.idleTimeout) {
            this.clearScene();
            this.message = "Idle hold expired. Lighting resumes with the next video frame.";
        } else if (!observation) {
            if (idle > 2 && this.now >= this.nextRead && (!this.nativeStatus || ["ready", "processing"].includes(this.nativeStatus.state)))
                this.message = "No new frames. Holding the last color (pause/idle).";
            const output = this.pipeline.advance(this.now);
            if (output) this.setOutput(output);
        }
    }
    finishStream(l, signal = true) {
        if (signal && this.settings.signalStandby && this.settings.sendToLights && l.streamStop && l.udp &&
            l.lastSend != null && this.now - l.lastSend < 6.5 && this.allowed("network.connect")) {
            try { this.ajn.network.sendDatagram(l.udp.id, new TextEncoder().encode("HK-STOP-v1")); }
            catch (error) { l.state = "Stop signal failed, waiting for firmware timeout"; }
        }
        l.lastSend = null;
        l.claimed = l.needsBrightness = false;
    }
    send(force = false) {
        if (!this.settings.sendToLights || (!this.color && !this.test) || this.now < this.networkRetry) return;
        for (const l of this.destinations()) {
            const color = this.outputFor(l);
            if (!color || this.now < l.retryAt) continue;
            if (!l.ready) {
                this.request(l, "inspect");
                continue;
            }
            if (l.needsBrightness) this.request(l, "brightness");
            else if (this.now >= l.nextCheck) this.request(l, "monitor");
            if (!l.ready) continue;
            const values = TheaterColor.encode(color, l.gain, this.settings.gamma);
            if (!force && this.now >= l.refreshUntil && l.lastValues &&
                values.every((v, i) => v === l.lastValues[i]) && this.now - l.lastSend < 2) continue;
            l.sequence = l.sequence % 15 + 1;
            try {
                for (const packet of TheaterColor.packets(values, l.sequence, l.leds))
                    this.ajn.network.sendDatagram(l.udp.id, packet);
            } catch (error) {
                this.networkFailure(l, error);
                if (this.now < this.networkRetry) break;
                continue;
            }
            if (l.testing && !l.until) l.until = this.now + 5;
            if (l.state === "firmware checked") {
                l.state = "sending, waiting for confirmation";
                l.live = null;
                l.nextCheck = this.now + .25;
            }
            if (l.lastSend == null || this.now - l.lastSend >= 6.5) l.claimed = false;
            l.lastValues = values; l.lastSend = this.now;
        }
    }
    endTest(expiredOnly = false) {
        if (!this.test) return;
        for (const l of this.lights) {
            if (!l.testing || (expiredOnly && this.now < (l.until || this.testDeadline))) continue;
            l.testing = false;
            l.lastValues = null;
            if (!this.following || !this.color) {
                this.finishStream(l);
                this.cancelRequests(l);
                this.invalidate(l, l.until ? "test ended, waiting for firmware standby" : l.state, 0);
            }
        }
        if (this.lights.some(l => l.testing)) return;
        this.test = null;
        if (!this.following) this.message = "Test ended. Sending remains stopped. Standby can take 6.5 seconds.";
    }
    tick(elapsedMs) {
        this.now = this.timerOrigin + elapsedMs / 1000;
        this.pollRequests();
        if (this.following) this.followFrame();
        this.endTest(true);
        this.send();
        if (!this.test && !this.color) {
            for (const l of this.lights) if (l.lastValues) {
                this.finishStream(l);
                this.cancelRequests(l);
                this.invalidate(l, "waiting for video", 0);
            }
        }
        if (!this.following && !this.test && !this.requests.length) this.stopTimer();
        else this.startTimer();
    }
    stop(disabled = false) {
        // Manager also reports "disabled" when replacing device approvals.
        const approvals = disabled && this.following && this.persist ? this.approvals() : null;
        this.following = this.checking = false;
        this.test = null;
        this.stopTimer();
        this.release();
        this.cancelRequests();
        this.networkRetry = 0;
        for (const l of this.lights) {
            l.testing = false;
            this.finishStream(l, !disabled);
            this.invalidate(l, "stopped", 0);
        }
        this.message = "Sending stopped. The lights return to firmware standby after the stream times out.";
        if (this.persist) this.ajn.storage.set("following", approvals === null ? false : { disabledWith: approvals });
    }
    action(id) {
        if (id === "status") return this.status();
        if (id === "stop") this.stop();
        else if (id === "follow") {
            this.endTest();
            if (this.setupFailures && !this.subscription) {
                this.nextDiscover = Math.min(this.nextDiscover, this.now + 3);
                if (this.setupFailures >= 3) this.setupFailures = 0;
            } else if (!this.color) this.release();
            else if (this.effectiveRate !== this.settings.frameRate) this.pendingRate = this.settings.frameRate;
            this.following = true;
            if (this.persist) this.ajn.storage.set("following", true);
            this.startTimer();
            this.message = "Following enabled.";
            if (this.color) this.send(true);
        } else if (id === "destinations") {
            if (this.allowed("network.connect")) return this.ajn.network.selections();
            this.message = "Allow network.connect to see approved connections.";
        } else if (id === "inspect" || ["neutral", "warm", "cool"].includes(id)) {
            if (id !== "inspect" && !this.settings.sendToLights)
                return { message: "Enable Send colors to the lights in settings before a physical light test." };
            this.pollRequests();
            const lights = this.destinations(true);
            if (!lights.length) return this.status();
            if (id === "inspect") {
                let queued = 0;
                for (const l of lights) if (this.request(l, "inspect", true)) queued++;
                if (queued) this.checking = true;
                this.message = queued ? "Checking firmware without powering the lights." :
                    "No new check was queued. A request is pending or the network is busy.";
            } else {
                this.test = id;
                this.testDeadline = this.now + 16;
                for (const l of lights) {
                    l.testing = true;
                    l.until = 0;
                    l.retryAt = 0;
                }
                this.send(true);
            }
            if (this.test || this.requests.length) this.startTimer();
        }
        return this.status();
    }
    event(event) {
        if (event.name === "start" && event.data && event.data.reason === "manual") return this.action("follow");
        if (event.name === "settings.changed") { this.configure(); return this.status(); }
        if (event.name === "stop") {
            if (event.data && event.data.reason === "disabled") this.stop(true);
            else {
                for (const l of this.lights) this.finishStream(l);
                this.release(); this.cancelRequests(); this.stopTimer();
            }
            return;
        }
        if (event.name === "timer" && event.data.timerId === "lighting") {
            this.tick(event.data.elapsedMs);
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
