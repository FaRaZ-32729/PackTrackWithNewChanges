const { queryApi } = require("../config/influxDB");
const finalTruckReportModel = require("../models/finalTruckReportModel");

async function handleDeparture(venueId, session, departureTime) {
    activeTruckSessions.delete(venueId);

    const start = session.arrivalTime.toISOString();
    const stop = departureTime.toISOString();

    const getCount = async (source) => {
        let total = 0;
        const query = `
        from(bucket: "${process.env.INFLUX_BUCKET}")
          |> range(start: time(v: "${start}"), stop: time(v: "${stop}"))
          |> filter(fn: (r) => r._measurement == "box_count")
          |> filter(fn: (r) => r.source == "${source}")
          |> filter(fn: (r) => r.venueId == "${venueId}")
          |> sum()
        `;
        await queryApi.collectRows(query, (row) => {
            total = row._value || 0;
        });
        return total;
    };

    const boxCameraCount = await getCount("box_camera");
    const espCounterCount = await getCount("esp_counter");

    await finalTruckReportModel.create({
        truckNumber: session.truckNumber,
        venueId,
        arrivalTime: session.arrivalTime,
        departureTime,
        timeIntervalInSeconds:
            Math.floor((departureTime - session.arrivalTime) / 1000),
        boxCameraCount,
        espCounterCount,
        difference: Math.abs(boxCameraCount - espCounterCount),
        status:
            boxCameraCount === espCounterCount ? "MATCH" : "MISMATCH"
    });

    console.log("✅ Truck departed & processed:", session.truckNumber);
}

module.exports = handleDeparture;
