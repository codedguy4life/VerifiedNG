const mongoose = require("mongoose");

// Database-backed rate limit so restarts do not reset abuse controls.
// The key is a keyed hash; raw IP addresses are never stored here.
const throttleSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true },
  count: { type: Number, required: true, default: 0 },
  expiresAt: { type: Date, required: true },
}, { versionKey: false });

throttleSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model("AuthRequestThrottle", throttleSchema);
