// Actual broker + compiled addon + sandboxed Wasm, with a deterministic producer.
// This verifies binary transport and lifecycle; it does NOT exercise GPU inference.
using AnimeJaNai.Addons;
using System.Text.Json.Nodes;

if (args.Length is not (4 or 5)) throw new ArgumentException("package.ajnaddon wasmtime.exe isolated-data-directory ajn-addon.exe (or dotnet.exe host.dll)");
var package = AddonPackage.Load(Path.GetFullPath(args[0]));
var data = Path.Combine(Path.GetFullPath(args[2]), Guid.NewGuid().ToString("N"));
Directory.CreateDirectory(data);
using var frames = new PlayerFrameRegistry(supportsAnalysis: true);
var source = new TestSource();
using var registration = frames.Register(source, out _);
var settings = new AddonSettings(data, package.Manifest);
settings.Update(new JsonObject { ["colorSource"] = "background" });
await using var worker = await AddonWorker.StartAsync(package,
    new PermissionGrant(package, package.Manifest.Permissions), Path.GetFullPath(args[1]),
    Path.Combine(data, "workers"), data, new WorkerCommand(Path.GetFullPath(args[3]), args.Length == 5 ? [Path.GetFullPath(args[4])] : []),
    log: Console.Error.WriteLine, playerFrames: frames);
// Use the real scheduler. Mixing replay timestamps with live ticks can
// move the pipeline clock backwards and turn a fade into an epoch reset.
static async Task<JsonNode> WaitForSample(AddonWorker target, string id, string? after = null, string? expected = null)
{
    using var deadline = new CancellationTokenSource(TimeSpan.FromSeconds(5));
    while (true)
    {
        var status = await target.SendEventAsync("action", new JsonObject { ["id"] = "status" });
        if (status?["sample"]?["frameId"]?.GetValue<string>() == id &&
            status["sample"]?["color"]?.GetValue<string>() is string color &&
            color != after && (expected is null || color == expected)) return status;
        await Task.Delay(25, deadline.Token);
    }
}
await worker.SendEventAsync("start", null);
var first = await WaitForSample(worker, "1");
if (first?["sample"]?["source"]?.GetValue<string>() != "background" ||
    first?["sample"]?["frameId"]?.GetValue<string>() != "1" ||
    first?["sample"]?["color"]?.GetValue<string>() != "#040a19" ||
    first?["sendingEnabled"]?.GetValue<bool>() != false)
    throw new Exception("Matched mask did not reach the addon correctly: " + first);
source.Black = true;
var second = await WaitForSample(worker, "2", expected: "#000000");
if (second?["sample"]?["epoch"]?.GetValue<string>() != "2" || second?["sample"]?["color"]?.GetValue<string>() != "#000000")
    throw new Exception("The new epoch retained old color: " + second);
if (source.Subscriptions != 1) throw new Exception("Missing observation subscription before tuning.");
var startsBeforeTuning = source.Starts;
settings.Update(new JsonObject { ["minimumLightLevel"] = .02, ["settling"] = 1.2, ["cutTime"] = .8 });
await worker.SendEventAsync("settings.changed", null);
var floor = await worker.SendEventAsync("action", new JsonObject { ["id"] = "status" });
if (source.Starts != startsBeforeTuning) throw new Exception("Tuning recreated the paused source.");
if (floor?["sample"]?["color"]?.GetValue<string>() != "#101010" ||
    floor?["lights"]?[0]?["preview"]?.GetValue<string>() != "#080808" ||
    floor?["lights"]?[1]?["preview"]?.GetValue<string>() != "#101010" ||
    floor?["sendingEnabled"]?.GetValue<bool>() != false)
    throw new Exception("Configured black-scene floor did not reach the compiled addon: " + floor);
settings.Update(new JsonObject { ["brightness"] = 0 });
await worker.SendEventAsync("settings.changed", null);
var off = await worker.SendEventAsync("action", new JsonObject { ["id"] = "status" });
if (off?["sample"]?["color"]?.GetValue<string>() != "#000000")
    throw new Exception("The minimum level overrode zero overall brightness: " + off);
settings.Update(new JsonObject { ["brightness"] = 1, ["minimumLightLevel"] = 0, ["flashGuard"] = false, ["settling"] = .35, ["cutTime"] = .15 });
await worker.SendEventAsync("settings.changed", null);
source.Warm = true;
var fade1 = await WaitForSample(worker, "3");
var fade2 = await WaitForSample(worker, "3", fade1["sample"]!["color"]!.GetValue<string>());
if (fade1?["sample"]?["frameId"]?.GetValue<string>() != "3" ||
    fade1?["sample"]?["color"]?.GetValue<string>() == fade2?["sample"]?["color"]?.GetValue<string>())
    throw new Exception("Compiled output did not advance between analysis observations: " + fade1 + " then " + fade2);
await worker.SendEventAsync("action", new JsonObject { ["id"] = "stop" });
if (source.Subscriptions != 0) throw new Exception("Stop retained the analysis subscription.");
await worker.DisposeAsync();
await using var restarted = await AddonWorker.StartAsync(package,
    new PermissionGrant(package, package.Manifest.Permissions), Path.GetFullPath(args[1]),
    Path.Combine(data, "workers"), data, new WorkerCommand(Path.GetFullPath(args[3]), args.Length == 5 ? [Path.GetFullPath(args[4])] : []),
    log: Console.Error.WriteLine, playerFrames: frames);
await restarted.SendEventAsync("start", new JsonObject { ["reason"] = "on_player" });
var stopped = await restarted.SendEventAsync("action", new JsonObject { ["id"] = "status" });
if (stopped?["following"]?.GetValue<bool>() != false || source.Subscriptions != 0)
    throw new Exception("A new Wasm worker lost the saved Stop intent: " + stopped);
await restarted.SendEventAsync("action", new JsonObject { ["id"] = "follow" });
await WaitForSample(restarted, "3");
if (source.Subscriptions != 1) throw new Exception("Follow did not resume after the worker restart.");
await restarted.SendEventAsync("action", new JsonObject { ["id"] = "stop" });
Console.WriteLine("PASS Stop persists across sandboxed worker restart; Follow resumes analysis.");
Console.WriteLine("PASS actual API 1.12 color/mask transport, foreground exclusion, epoch reset, black-scene floor, zero-brightness override, independent fade ticks and unsubscribe; output disabled.");
Console.WriteLine(first?.ToJsonString());
Console.WriteLine(second?.ToJsonString());
Console.WriteLine(floor?.ToJsonString());

sealed class TestSource : IPlayerFrameSource
{
    public volatile bool Black;
    public volatile bool Warm;
    public int Subscriptions;
    public int Starts;
    public IFrameSubscription Subscribe(FrameRequest request)
    {
        if (!request.CharacterMask || request.Stage != "source") throw new Exception("Expected native source analysis.");
        Starts++;
        Subscriptions++;
        return new Sample(this, request);
    }
    public void Dispose() { }
    sealed class Sample(TestSource source, FrameRequest request) : IFrameSubscription
    {
        public FramePacket ReadLatest()
        {
            int w = request.Width, h = request.Height;
            var pixels = new byte[w * h * 4]; var mask = new byte[w * h * 2];
            for (int y = 0; y < h; y++) for (int x = 0; x < w; x++)
            {
                int i = y * w + x; bool character = x > w * .38 && x < w * .63 && y > h * .25;
                pixels[i * 4] = source.Warm ? (byte)30 : source.Black ? (byte)0 : character ? (byte)75 : (byte)55;
                pixels[i * 4 + 1] = source.Warm ? (byte)70 : source.Black ? (byte)0 : character ? (byte)35 : (byte)28;
                pixels[i * 4 + 2] = source.Warm ? (byte)200 : source.Black ? (byte)0 : character ? (byte)230 : (byte)15;
                pixels[i * 4 + 3] = 255;
                if (character) { mask[i * 2] = 255; mask[i * 2 + 1] = 255; }
            }
            return new FramePacket(new JsonObject {
                ["width"] = (long)w, ["height"] = (long)h, ["stride"] = w * 4, ["format"] = "bgra8", ["stage"] = "source",
                ["frameId"] = source.Warm ? "3" : source.Black ? "2" : "1", ["epoch"] = source.Black ? "2" : "1", ["ptsSeconds"] = 1,
                ["color"] = new JsonObject { ["range"] = "full", ["primaries"] = "bt.709", ["transfer"] = "srgb" },
                ["analysis"] = new JsonObject { ["model"] = FrameRequest.Model, ["format"] = "unorm16le", ["foreground"] = 1,
                    ["width"] = w, ["height"] = h, ["stride"] = w * 2 }
            }, pixels, mask);
        }
        public void Dispose() { source.Subscriptions--; }
    }
}
