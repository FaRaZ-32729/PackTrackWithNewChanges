const { spawn } = require("child_process");
const ffmpegPath = require("ffmpeg-static");
const jsQR = require("jsqr");
const streamResponseHeaders = require("./streamResponseHeaders");
const qrDataModel = require("../models/qrDataModel");

module.exports = function cameraStreamHandler(cameraUrl, res, req) {
    streamResponseHeaders(res);

    const WIDTH = 640;
    const HEIGHT = 360;
    const FRAME_SIZE = WIDTH * HEIGHT * 3; // rgb24

    let buffer = Buffer.alloc(0);
    let frameCount = 0;
    let lastQR = "";
    let lastTime = 0;
    let restarting = false;

    function startFFmpeg() {
        console.log("🎥 Starting camera:", cameraUrl);

        const ffmpeg = spawn(ffmpegPath, [
            "-rtsp_transport", "tcp",
            "-i", cameraUrl,
            "-vf", `scale=${WIDTH}:${HEIGHT}`,
            "-f", "rawvideo",
            "-pix_fmt", "rgb24",
            "pipe:1"
        ], {
            stdio: ["ignore", "pipe", "pipe"]
        });

        ffmpeg.stdout.on("data", async chunk => {
            buffer = Buffer.concat([buffer, chunk]);

            while (buffer.length >= FRAME_SIZE) {
                const frame = buffer.slice(0, FRAME_SIZE);
                buffer = buffer.slice(FRAME_SIZE);
                frameCount++;

                // 🔍 Scan every 3rd frame
                if (frameCount % 3 === 0) {
                    try {
                        const qr = jsQR(
                            new Uint8ClampedArray(frame),
                            WIDTH,
                            HEIGHT
                        );

                        if (qr) {
                            const now = Date.now();
                            if (qr.data !== lastQR || now - lastTime > 2000) {
                                lastQR = qr.data;
                                lastTime = now;

                                console.log("✅ QR DETECTED:", qr.data);
                                await qrDataModel.create({ raw: qr.data });
                            }
                        }
                    } catch (e) {
                        console.error("QR error:", e.message);
                    }
                }

                // 📡 STREAM TO BROWSER (MJPEG ENCODE ON THE FLY)
                res.write(`--frame\r\n`);
                res.write("Content-Type: image/jpeg\r\n\r\n");

                const jpeg = await require("sharp")(frame, {
                    raw: { width: WIDTH, height: HEIGHT, channels: 3 }
                }).jpeg({ quality: 70 }).toBuffer();

                res.write(jpeg);
                res.write("\r\n");
            }
        });

        ffmpeg.stderr.on("data", d => {
            const msg = d.toString();
            if (msg.includes("error")) console.error("FFmpeg:", msg);
        });

        ffmpeg.on("close", () => restart());

        req?.on("close", () => {
            restarting = true;
            ffmpeg.kill("SIGINT");
        });

        function restart() {
            if (!restarting && !res.writableEnded) {
                restarting = true;
                console.log("♻ Restarting FFmpeg...");
                setTimeout(() => {
                    restarting = false;
                    startFFmpeg();
                }, 2000);
            }
        }
    }

    startFFmpeg();
};
