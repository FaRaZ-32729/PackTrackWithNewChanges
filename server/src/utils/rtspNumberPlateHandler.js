const { spawn } = require("child_process");
const ffmpegPath = require("ffmpeg-static");
const axios = require("axios");
const streamResponseHeaders = require("./streamResponseHeaders");
const activeTruckSessions = require("./truckSessionStore");

const PLATE_TIMEOUT_MS = 8000; // no plate → departure

const rtspNumberPlateHandler = (rtspUrl, venueId, req, res) => {
    streamResponseHeaders(res);

    let frameBuffer = Buffer.alloc(0);
    let latestFrame = null;
    let processing = false;
    let ffmpegProcess;

    const startFFmpeg = () => {
        ffmpegProcess = spawn(ffmpegPath, [
            "-rtsp_transport", "tcp",
            "-i", rtspUrl,
            "-f", "mjpeg",
            "-vf", "scale=640:360",
            "-q:v", "5",
            "pipe:1"
        ]);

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

        // Screenshot → AI every 2 seconds
        const aiInterval = setInterval(async () => {
            if (!latestFrame || processing) return;
            processing = true;

            try {
                const aiRes = await axios.post(
                    process.env.AI_PLATE_API,
                    latestFrame,
                    {
                        headers: { "Content-Type": "image/jpeg" },
                        timeout: 5000
                    }
                );

                const truckNumber = aiRes.data?.truckNumber;
                const now = new Date();

                const session = activeTruckSessions.get(venueId);

                // 🟢 FIRST DETECTION → ARRIVAL
                if (truckNumber && !session) {
                    activeTruckSessions.set(venueId, {
                        truckNumber,
                        arrivalTime: now,
                        lastSeen: now
                    });

                    console.log("🚚 Truck arrived:", truckNumber);
                    return;
                }

                // 🟡 SAME TRUCK → UPDATE lastSeen
                if (truckNumber && session?.truckNumber === truckNumber) {
                    session.lastSeen = now;
                    return;
                }

                // 🔴 DIFFERENT PLATE → DEPARTURE
                if (truckNumber && session && session.truckNumber !== truckNumber) {
                    await handleDeparture(venueId, session, now);
                    activeTruckSessions.set(venueId, {
                        truckNumber,
                        arrivalTime: now,
                        lastSeen: now
                    });

                    console.log("🚚 New truck arrived:", truckNumber);
                }

            } catch (err) {
                // Ignore AI failures (network / no plate)
            } finally {
                processing = false;
            }
        }, 2000);

        // ⏱️ NO PLATE TIMEOUT CHECK
        const timeoutInterval = setInterval(async () => {
            const session = activeTruckSessions.get(venueId);
            if (!session) return;

            if (Date.now() - session.lastSeen > PLATE_TIMEOUT_MS) {
                await handleDeparture(venueId, session, new Date());
            }
        }, 3000);

        req.on("close", () => {
            clearInterval(aiInterval);
            clearInterval(timeoutInterval);
            ffmpegProcess.kill("SIGINT");
        });
    };

    startFFmpeg();
};

module.exports = rtspNumberPlateHandler;
