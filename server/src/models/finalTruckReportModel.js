const finalTruckReportSchema = new mongoose.Schema({
    truckNumber: String,
    venueId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Venue",
        required: true
    },
    arrivalTime: Date,
    departureTime: Date,
    timeIntervalInSeconds: Number,

    boxCameraCount: Number,
    espCounterCount: Number,
    difference: Number,

    status: {
        type: String,
        enum: ["MATCH", "MISMATCH"]
    }
}, { timestamps: true });

const finalTruckReportModel = mongoose.model("FinalTruckReport", finalTruckReportSchema);

module.exports = finalTruckReportModel;
