const mongoose = require("mongoose");

const schema = new mongoose.Schema({
  recipient: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
  actor: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  type: { type: String, required: true, enum: [
    "post_like", "post_comment", "group_like", "group_comment", "group_join",
    "marketplace_message", "verification_review", "provider_review",
  ] },
  title: { type: String, required: true, maxlength: 180 },
  message: { type: String, required: true, maxlength: 240 },
  destination: { type: String, required: true, enum: ["home", "groups", "sale", "verification", "provider-apply"] },
  targetId: { type: mongoose.Schema.Types.ObjectId, default: null },
  readAt: { type: Date, default: null },
  dedupeKey: { type: String, required: true, unique: true },
}, { timestamps: true });

schema.index({ recipient: 1, createdAt: -1 });
schema.index({ recipient: 1, readAt: 1 });
module.exports = mongoose.model("ActivityNotification", schema);
