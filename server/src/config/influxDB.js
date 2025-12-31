// const { InfluxDB } = require("@influxdata/influxdb-client");
// const dotenv = require("dotenv");

// dotenv.config();


// const url = process.env.INFLUX_URL;
// const token = process.env.INFLUX_TOKEN;
// const org = process.env.INFLUX_ORG;
// const bucket = process.env.INFLUX_BUCKET;

// const influxDB = new InfluxDB({ url, token });

// module.exports = { influxDB, org, bucket };

// config/influxWrite.js

// config/influx.js


const { InfluxDB, Point } = require("@influxdata/influxdb-client");
require("dotenv").config();

const influx = new InfluxDB({
    url: process.env.INFLUX_URL,
    token: process.env.INFLUX_TOKEN,
});

// WRITE (box camera / esp device)
const writeApi = influx.getWriteApi(
    process.env.INFLUX_ORG,
    process.env.INFLUX_BUCKET,
    "ms"
);

// READ (aggregation / comparison)
const queryApi = influx.getQueryApi(process.env.INFLUX_ORG);

module.exports = {
    writeApi,
    queryApi,
    Point
};
