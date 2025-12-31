const mongoose = require("mongoose");

const boxScanSchema = new mongoose.Schema({
    companyName: String,
    category: String,
    quantity: Number,
    venueId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Venue",
        required: true
    },
    qrHash: { type: String, index: true },
    scannedAt: { type: Date, default: Date.now }
});




const bosScanModel = mongoose.model("BoxScan", boxScanSchema);

module.exports = bosScanModel;
