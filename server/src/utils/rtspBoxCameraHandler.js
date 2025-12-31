const { spawn } = require("child_process");
const ffmpegPath = require("ffmpeg-static");
const sharp = require("sharp");
const jsQR = require("jsqr");
const crypto = require("crypto");

// const { writeApi, Point } = require("../config/influxWrite");
const streamResponseHeaders = require("./streamResponseHeaders");
const activeTruckSessions = require("./truckSessionStore");
const bosScanModel = require("../models/boxScanModel");
const { writeApi, Point } = require("../config/influxDB");

const rtspBoxCameraHandler = (rtspUrl, venueId, req, res) => {
    streamResponseHeaders(res);

    let frameBuffer = Buffer.alloc(0);
    let latestFrame = null;
    let processingQR = false;
    let ffmpegProcess;

    const startFFmpeg = () => {
        const ffmpegArgs = [
            "-rtsp_transport", "tcp",
            "-i", rtspUrl,
            "-f", "mjpeg",
            "-vf", "scale=640:360",
            "-q:v", "5",
            "pipe:1"
        ];

        ffmpegProcess = spawn(ffmpegPath, ffmpegArgs);

        ffmpegProcess.stdout.on("data", (chunk) => {
            frameBuffer = Buffer.concat([frameBuffer, chunk]);

            const start = frameBuffer.indexOf(Buffer.from([0xff, 0xd8]));
            const end = frameBuffer.indexOf(Buffer.from([0xff, 0xd9]));

            if (start !== -1 && end !== -1 && end > start) {
                latestFrame = frameBuffer.slice(start, end + 2);
                frameBuffer = frameBuffer.slice(end + 2);

                res.write(`--frame\r\nContent-Type: image/jpeg\r\n\r\n`);
                res.write(latestFrame);
                res.write("\r\n");
            }
        });

        // QR scan every 2 seconds
        const qrInterval = setInterval(async () => {
            if (!latestFrame || processingQR) return;

            // ❗ Ignore scans if no active truck
            if (!activeTruckSessions.has(venueId)) return;

            processingQR = true;

            try {
                const { data, info } = await sharp(latestFrame)
                    .raw()
                    .ensureAlpha()
                    .toBuffer({ resolveWithObject: true });

                const qr = jsQR(
                    new Uint8ClampedArray(data),
                    info.width,
                    info.height
                );

                if (!qr) return;

                let payload;
                try {
                    payload = JSON.parse(qr.data);
                } catch {
                    return;
                }

                const { companyName, category, quantity } = payload;
                if (!companyName || !category || !quantity) return;

                // Deduplication
                const qrHash = crypto
                    .createHash("sha256")
                    .update(qr.data)
                    .digest("hex");

                const exists = await bosScanModel.findOne({
                    qrHash,
                    scannedAt: { $gte: new Date(Date.now() - 5000) }
                });

                if (exists) return;

                await bosScanModel.create({
                    companyName,
                    category,
                    quantity,
                    venueId,
                    qrHash
                });

                writeApi.writePoint(
                    new Point("box_count")
                        .tag("source", "box_camera")
                        .tag("venueId", venueId.toString())
                        .intField("count", 1)
                );

                console.log("📦 Box scanned:", payload);

            } catch (err) {
                console.error("QR error:", err.message);
            } finally {
                processingQR = false;
            }
        }, 2000);

        req.on("close", () => {
            clearInterval(qrInterval);
            ffmpegProcess.kill("SIGINT");
        });
    };

    startFFmpeg();
};

module.exports = rtspBoxCameraHandler;
