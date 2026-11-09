/* Synthetic illustrations for repeatable color/transition checks, not model-quality evidence. */
var TheaterScenes = (() => {
    function make(name, width = 96, height = 54, id = "1", epoch = "demo") {
        const pixels = new Uint8Array(width * height * 4), values = new Float32Array(width * height);
        for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
            const nx = x / width, ny = y / height;
            let color = [30, 65, 115], foreground = 0;
            if (name === "fire") color = ny > .7 ? [105, 33, 14] : [215, 82, 24];
            if (name === "day") color = ny < .55 ? [115, 170, 220] : [80, 135, 80];
            if (name === "night") color = [15, 28, 55];
            if (["night", "fire", "day"].includes(name) && nx > .38 && nx < .63 && ny > .25) {
                color = ny < .5 ? [235, 173, 155] : [230, 35, 75]; foreground = 1;
            }
            if (name === "closeup") { color = [215, 160, 135]; foreground = 1; }
            if (name === "black") color = [0, 0, 0];
            if (name === "flash") color = [255, 255, 255];
            const i = y * width + x;
            pixels.set([...color, 255], i * 4); values[i] = foreground;
        }
        return { frame: { width, height, stride: width * 4, format: "rgba8", pixels,
            color: { range: "full", primaries: "bt.709", transfer: "srgb" }, frameId: id, epoch },
            mask: { width, height, values, frameId: id, epoch } };
    }
    return { make };
})();
if (typeof module !== "undefined") module.exports = TheaterScenes;
