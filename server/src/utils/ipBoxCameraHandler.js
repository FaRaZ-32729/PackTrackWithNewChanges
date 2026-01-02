// const { spawn } = require("child_process");
// const ffmpegPath = "C:/ffmpeg-8.0-essentials_build/bin/ffmpeg.exe";
// const sharp = require("sharp");
// const jsQR = require("jsqr");
// const crypto = require("crypto");


// const boxScanModel = require("../models/boxScanModel");
// const { writeApi, Point } = require("../config/influxDB");
// const streamResponseHeaders = require("./streamResponseHeaders");

// const WIDTH = 640;
// const HEIGHT = 360;
// const RESTART_DELAY = 3000;
// const DUPLICATE_COOLDOWN = 2000; // 2 seconds

// const recentScans = new Map();

// const ipBoxCameraHandler = (streamUrl, req, res, venueId) => {
//     streamResponseHeaders(res);

//     let ffmpeg = null;
//     let restarting = false;
//     let processingQR = false;

//     req.once("close", () => {
//         restarting = true;
//         if (ffmpeg) ffmpeg.kill("SIGINT");
//     });

//     const startFFmpeg = () => {
//         console.log(`🎥 Starting IP camera stream for venue ${venueId}...`);

//         let buffer = Buffer.alloc(0);

//         ffmpeg = spawn(ffmpegPath, [
//             "-i", streamUrl,
//             "-f", "mjpeg",
//             "-q:v", "5",
//             "-vf", `scale=${WIDTH}:${HEIGHT}`,
//             "pipe:1"
//         ], { stdio: ["ignore", "pipe", "pipe"] });

//         ffmpeg.stdout.on("data", async (chunk) => {
//             buffer = Buffer.concat([buffer, chunk]);

//             // Parse MJPEG frames
//             let start = buffer.indexOf(Buffer.from([0xff, 0xd8])); // SOI
//             let end = buffer.indexOf(Buffer.from([0xff, 0xd9]));   // EOI

//             while (start !== -1 && end !== -1 && end > start + 100) { // ignore tiny frames
//                 const frame = buffer.slice(start, end + 2);
//                 buffer = buffer.slice(end + 2);

//                 // Stream to browser safely
//                 if (!res.writableEnded) {
//                     try {
//                         res.write(`--frame\r\nContent-Type: image/jpeg\r\n\r\n`);
//                         res.write(frame);
//                         res.write("\r\n");
//                     } catch { }
//                 }

//                 // Skip if already processing a QR
//                 if (processingQR) {
//                     start = buffer.indexOf(Buffer.from([0xff, 0xd8]));
//                     end = buffer.indexOf(Buffer.from([0xff, 0xd9]));
//                     continue;
//                 }

//                 processingQR = true;

//                 (async () => {
//                     try {
//                         // Convert to grayscale + raw data
//                         const image = await sharp(frame)
//                             .resize(WIDTH, HEIGHT, { fit: "inside" })
//                             .greyscale()
//                             .raw()
//                             .toBuffer({ resolveWithObject: true });

//                         // Ignore empty frames
//                         if (!image || !image.data || image.data.length < 10) {
//                             processingQR = false;
//                             return;
//                         }

//                         let qr;
//                         try {
//                             qr = jsQR(new Uint8ClampedArray(image.data), image.info.width, image.info.height);
//                         } catch {
//                             // Malformed frame → skip
//                             processingQR = false;
//                             return;
//                         }

//                         if (!qr) {
//                             processingQR = false;
//                             return;
//                         }

//                         // Prevent duplicate scans
//                         const now = Date.now();
//                         const qrHash = crypto.createHash("sha256").update(qr.data).digest("hex");
//                         const lastScan = recentScans.get(qrHash) || 0;

//                         if (now - lastScan < DUPLICATE_COOLDOWN) {
//                             processingQR = false;
//                             return;
//                         }
//                         recentScans.set(qrHash, now);

//                         // Parse QR JSON
//                         let payload;
//                         try {
//                             payload = JSON.parse(qr.data);
//                         } catch {
//                             console.warn("⚠️ QR not valid JSON:", qr.data);
//                             processingQR = false;
//                             return;
//                         }

//                         const { companyName, category, quantity } = payload;
//                         if (!companyName || !category || !quantity) {
//                             console.warn("⚠️ QR missing fields:", payload);
//                             processingQR = false;
//                             return;
//                         }

//                         // Save to MongoDB
//                         await boxScanModel.create({ companyName, category, quantity, venueId, qrHash });
//                         console.log(`✅ [Venue ${venueId}] Box scanned:`, payload);

//                         // Write to InfluxDB
//                         writeApi.writePoint(
//                             new Point("box_count")
//                                 .tag("source", "ip_box_camera")
//                                 .tag("venueId", venueId.toString())
//                                 .intField("count", 1)
//                                 .timestamp(new Date())
//                         );

//                     } catch (err) {
//                         console.error("❌ QR processing error:", err);
//                     } finally {
//                         processingQR = false;
//                     }
//                 })();

//                 start = buffer.indexOf(Buffer.from([0xff, 0xd8]));
//                 end = buffer.indexOf(Buffer.from([0xff, 0xd9]));
//             }
//         });

//         ffmpeg.stderr.on("data", (d) => {
//             console.error(`FFmpeg [IP Camera ${venueId}] stderr:`, d.toString());
//         });

//         ffmpeg.on("exit", (code, signal) => {
//             if (restarting || res.writableEnded) return;
//             console.log(`⚠ FFmpeg exited (code: ${code}, signal: ${signal})`);
//             restarting = true;
//             setTimeout(() => { restarting = false; startFFmpeg(); }, RESTART_DELAY);
//         });

//         ffmpeg.on("error", (err) => {
//             console.error(`FFmpeg error:`, err.message);
//             if (!restarting) {
//                 restarting = true;
//                 setTimeout(() => { restarting = false; startFFmpeg(); }, RESTART_DELAY);
//             }
//         });
//     };

//     startFFmpeg();
// };

// module.exports = ipBoxCameraHandler;


const { spawn } = require("child_process");
const ffmpegPath = "C:/ffmpeg-8.0-essentials_build/bin/ffmpeg.exe";
const sharp = require("sharp");
const jsQR = require("jsqr");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const net = require("net");

const boxScanModel = require("../models/boxScanModel");
const { writeApi, Point } = require("../config/influxDB");
const streamResponseHeaders = require("./streamResponseHeaders");

const WIDTH = 800;
const HEIGHT = 600;
const RESTART_DELAY = 5000;
const MAX_RESTARTS = 5;
const DUPLICATE_COOLDOWN = 2000;
const PROCESS_EVERY_NTH_FRAME = 10;
const MIN_QR_AREA = 0.03; // Slightly reduced for partial QRs
const DEBUG_DIR = path.join(__dirname, "../debug_frames");

if (!fs.existsSync(DEBUG_DIR)) fs.mkdirSync(DEBUG_DIR, { recursive: true });

const recentScans = new Map();
let debugFrameCount = 0;
let lastDebugReset = Date.now();

const isCameraReachable = (url) => {
    return new Promise((resolve) => {
        try {
            const urlObj = new URL(url);
            const port = parseInt(urlObj.port) || 80;
            const host = urlObj.hostname;

            const socket = net.createConnection({ host, port }, () => {
                socket.end();
                resolve(true);
            });

            socket.on("error", () => resolve(false));
            socket.setTimeout(2000, () => {
                socket.destroy();
                resolve(false);
            });
        } catch (e) {
            resolve(false);
        }
    });
};

const ipBoxCameraHandler = async (streamUrl, req, res, venueId) => {
    const isReachable = await isCameraReachable(streamUrl);
    if (!isReachable) {
        console.error(`❌ Camera unreachable at ${streamUrl}`);
        return res.status(503).json({
            error: "Camera unreachable",
            details: "Network connectivity issue"
        });
    }
    console.log(`✅ Camera reachable at ${streamUrl}`);

    streamResponseHeaders(res);
    let ffmpeg = null;
    let restarting = false;
    let processingQR = false;
    let frameCount = 0;
    let restartCount = 0;

    setInterval(() => {
        if (Date.now() - lastDebugReset > 60000) {
            debugFrameCount = 0;
            lastDebugReset = Date.now();
        }
    }, 60000);

    req.once("close", () => {
        restarting = true;
        if (ffmpeg) ffmpeg.kill("SIGINT");
    });

    const startFFmpeg = () => {
        console.log(`🎥 Starting HTTP camera stream for venue ${venueId} at ${WIDTH}x${HEIGHT}...`);

        const ffmpegArgs = [
            "-i", streamUrl,
            "-f", "mjpeg",
            "-q:v", "2",
            "-vf", `scale=${WIDTH}:${HEIGHT},fps=5`,
            "pipe:1"
        ];

        let buffer = Buffer.alloc(0);
        ffmpeg = spawn(ffmpegPath, ffmpegArgs, {
            stdio: ["ignore", "pipe", "pipe"],
            windowsHide: true
        });

        ffmpeg.stdout.on("data", async (chunk) => {
            buffer = Buffer.concat([buffer, chunk]);
            let start, end;

            while ((start = buffer.indexOf(Buffer.from([0xff, 0xd8]))) !== -1 &&
                (end = buffer.indexOf(Buffer.from([0xff, 0xd9]), start)) !== -1 &&
                end > start + 100) {

                const frame = buffer.slice(start, end + 2);
                buffer = buffer.slice(end + 2);

                if (!res.writableEnded && !restarting) {
                    try {
                        res.write(`--frame\r\nContent-Type: image/jpeg\r\n\r\n`);
                        res.write(frame);
                        res.write("\r\n");
                    } catch (e) { }
                }

                frameCount++;
                if (frameCount % PROCESS_EVERY_NTH_FRAME !== 0 || processingQR) continue;

                processingQR = true;
                const currentFrameCount = frameCount;

                try {
                    const image = await sharp(frame)
                        .resize(WIDTH, HEIGHT, { fit: "inside", withoutEnlargement: true })
                        .ensureAlpha()
                        .raw()
                        .toBuffer({ resolveWithObject: true });

                    if (image.data.length !== image.info.width * image.info.height * 4) {
                        console.warn(`⚠️ Invalid frame dimensions on frame ${currentFrameCount}`);
                        return;
                    }

                    // ✅ FIXED: Robust QR detection with partial QR handling
                    let qr;
                    try {
                        qr = jsQR(
                            new Uint8ClampedArray(image.data),
                            image.info.width,
                            image.info.height,
                            {
                                inversionAttempts: "dontInvert",
                                greyScaleWeights: { r: 0.2, g: 0.7, b: 0.1 }
                            }
                        );
                    } catch (e) {
                        console.error(`❌ jsQR crashed on frame ${currentFrameCount}:`, e.message);
                        return;
                    }

                    // ✅ FIXED: Handle partial QR codes gracefully
                    if (!qr || !qr.location) {
                        if (debugFrameCount < 3) {
                            const debugPath = path.join(DEBUG_DIR, `no_qr_${venueId}_${Date.now()}.jpg`);
                            await sharp(frame).toFile(debugPath);
                        }
                        return;
                    }

                    // ✅ FIXED: Validate all corner points exist before calculation
                    const { topLeftCorner, topRightCorner, bottomLeftCorner, bottomRightCorner } = qr.location;
                    if (!topLeftCorner || !topRightCorner || !bottomLeftCorner || !bottomRightCorner) {
                        console.warn(`⚠️ Partial QR detected on frame ${currentFrameCount} - missing corners`);
                        if (debugFrameCount < 3) {
                            const debugPath = path.join(DEBUG_DIR, `partial_qr_${venueId}_${Date.now()}.jpg`);
                            await sharp(frame).toFile(debugPath);
                            console.log(`🔍 Saved partial QR debug frame: ${path.basename(debugPath)}`);
                        }
                        return;
                    }

                    const qrArea = calculateQRSize(qr.location, image.info.width, image.info.height);
                    if (qrArea < MIN_QR_AREA) {
                        console.log(`🔍 Skipping small QR (area: ${qrArea.toFixed(3)})`);
                        return;
                    }

                    console.log(`✅ QR detected on frame ${currentFrameCount} (area: ${qrArea.toFixed(3)})`);
                    await processValidQR(qr.data, venueId);

                } catch (err) {
                    console.error(`❌ Processing error on frame ${currentFrameCount}:`, err.message);
                    // Save error frame for debugging
                    if (debugFrameCount < 3) {
                        const debugPath = path.join(DEBUG_DIR, `error_${venueId}_${Date.now()}.jpg`);
                        await sharp(frame).toFile(debugPath);
                    }
                } finally {
                    processingQR = false;
                }
            }
        });

        ffmpeg.stderr.on("data", (data) => {
            const msg = data.toString().trim();
            if (msg && !msg.includes("deprecated pixel format") &&
                !msg.includes("mjpeg") &&
                !msg.includes("Press [q] to stop")) {
                console.error(`🎬 FFmpeg stderr [${venueId}]:`, msg);
            }
        });

        ffmpeg.on("exit", (code, signal) => {
            if (restarting || res.writableEnded) return;

            restartCount++;
            console.error(`⚠️ FFmpeg exited (code: ${code}, signal: ${signal}, restarts: ${restartCount})`);

            if (restartCount > MAX_RESTARTS) {
                console.error(`🚨 Too many restarts (${MAX_RESTARTS}) - giving up`);
                if (!res.writableEnded) {
                    res.status(503).end("Camera stream failed permanently");
                }
                return;
            }

            restarting = true;
            setTimeout(() => {
                restarting = false;
                startFFmpeg();
            }, RESTART_DELAY);
        });
    };

    startFFmpeg();
};

// ✅ FIXED: Robust QR size calculation with bounding box
function calculateQRSize(location, width, height) {
    const { topLeftCorner, topRightCorner, bottomLeftCorner, bottomRightCorner } = location;

    // Get min/max coordinates to handle rotated QRs
    const xs = [topLeftCorner.x, topRightCorner.x, bottomLeftCorner.x, bottomRightCorner.x];
    const ys = [topLeftCorner.y, topRightCorner.y, bottomLeftCorner.y, bottomRightCorner.y];

    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);

    const qrWidth = maxX - minX;
    const qrHeight = maxY - minY;

    return (qrWidth * qrHeight) / (width * height);
}

async function processValidQR(qrData, venueId) {
    try {
        const qrHash = crypto.createHash("sha256").update(qrData).digest("hex");
        const now = Date.now();
        const lastScan = recentScans.get(qrHash) || 0;

        if (now - lastScan < DUPLICATE_COOLDOWN) {
            console.log(`⏱️ Duplicate QR ignored (hash: ${qrHash.substring(0, 8)})`);
            return;
        }
        recentScans.set(qrHash, now);

        let payload;
        try {
            payload = JSON.parse(qrData);
        } catch (e) {
            console.warn(`⚠️ Invalid JSON in QR: ${qrData.substring(0, 100)}...`);
            return;
        }

        const { company, category, bottles } = payload;
        if (!company || !category || !bottles) {
            console.warn(`⚠️ Missing fields in QR payload:`, payload);
            return;
        }

        await boxScanModel.create({
            company,
            category,
            quantity: bottles,
            venueId,
            qrHash,
            rawData: qrData
        });
        console.log(`✅ [Venue ${venueId}] Box scanned:`, payload);

        writeApi.writePoint(
            new Point("box_count")
                .tag("source", "http_box_camera")
                .tag("venueId", venueId.toString())
                .intField("count", 1)
                .timestamp(new Date())
        );

    } catch (err) {
        console.error("❌ Error processing QR:", err.message);
    }
}

module.exports = ipBoxCameraHandler;