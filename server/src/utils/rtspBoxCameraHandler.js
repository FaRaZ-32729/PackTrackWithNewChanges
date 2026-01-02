const { spawn } = require("child_process");
const ffmpegPath = require("ffmpeg-static");
const sharp = require("sharp");
const jsQR = require("jsqr");
const streamResponseHeaders = require("./streamResponseHeaders");

const WIDTH = 640;
const HEIGHT = 360;
const FRAME_SIZE = WIDTH * HEIGHT * 3;

const rtspBoxCameraHandler = (rtspUrl, req, res, venueId) => {
    streamResponseHeaders(res);

    let buffer = Buffer.alloc(0);
    let frameCount = 0;
    let restarting = false;

    const start = () => {
        const ffmpeg = spawn(ffmpegPath, [
            "-rtsp_transport", "tcp",
            "-i", rtspUrl,
            "-vf", `scale=${WIDTH}:${HEIGHT}`,
            "-f", "rawvideo",
            "-pix_fmt", "rgb24",
            "pipe:1"
        ]);

        ffmpeg.stdout.on("data", async (chunk) => {
            buffer = Buffer.concat([buffer, chunk]);

            while (buffer.length >= FRAME_SIZE) {
                const frame = buffer.slice(0, FRAME_SIZE);
                buffer = buffer.slice(FRAME_SIZE);
                frameCount++;

                if (frameCount % 5 === 0) {
                    try {
                        const qr = jsQR(new Uint8ClampedArray(frame), WIDTH, HEIGHT);
                        if (qr) console.log(`✅ [RTSP Camera ${venueId}] QR:`, qr.data);
                    } catch { }
                }

                try {
                    const jpeg = await sharp(frame, {
                        raw: { width: WIDTH, height: HEIGHT, channels: 3 }
                    }).jpeg({ quality: 70 }).toBuffer();

                    res.write(`--frame\r\nContent-Type: image/jpeg\r\n\r\n`);
                    res.write(jpeg);
                    res.write("\r\n");
                } catch { }
            }
        });

        ffmpeg.stderr.on("data", d => console.error(`FFmpeg [RTSP Camera]:`, d.toString()));

        ffmpeg.on("close", restart);

        if (req && typeof req.on === "function") {
            req.on("close", () => {
                restarting = true;
                ffmpeg.kill("SIGINT");
            });
        }
    };

    const restart = () => {
        if (restarting || res.writableEnded) return;
        restarting = true;
        setTimeout(() => {
            restarting = false;
            buffer = Buffer.alloc(0);
            frameCount = 0;
            start();
        }, 2000);
    };

    start();
};


module.exports = rtspBoxCameraHandler