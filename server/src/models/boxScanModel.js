const mongoose = require("mongoose");

const boxScanSchema = new mongoose.Schema({
    company: String,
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




const boxScanModel = mongoose.model("scanedboxes", boxScanSchema);

module.exports = boxScanModel;
