/* Adapter for the API 1.12 playerAnalysis contract in AJN's integration tree.
 * The host delivers BGRA and unorm16le foreground confidence atomically. */
var TheaterAnalysis = (() => {
    function observation(frame) {
        const a = frame.analysis, bytes = frame.mask;
        if (frame.stage !== "source" || !a || a.format !== "unorm16le" || a.foreground !== 1 ||
            a.width !== frame.width || a.height !== frame.height || a.stride !== frame.width * 2 ||
            !(bytes instanceof Uint8Array) || bytes.length !== frame.width * frame.height * 2 ||
            typeof frame.frameId !== "string" || typeof frame.epoch !== "string") {
            throw new Error("Invalid matched native analysis sample.");
        }
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const values = new Float32Array(frame.width * frame.height);
        for (let i = 0; i < values.length; i++) values[i] = view.getUint16(i * 2, true) / 65535;
        return { frame, mask: { width: frame.width, height: frame.height,
            frameId: frame.frameId, epoch: frame.epoch, values } };
    }
    return { observation };
})();
if (typeof module !== "undefined") module.exports = TheaterAnalysis;
