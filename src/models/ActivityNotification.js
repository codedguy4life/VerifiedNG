const mongoose = require("mongoose");

// Keep activity in the recipient's private inbox; never use client-supplied recipients.
const schema = new mongoose.Schema({
  recipient: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
  actor: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  post: { type: mongoose.Schema.Types.ObjectId, required: true },
  group: { type: mongoose.Schema.Types.ObjectId, ref: "NeighbourhoodGroup" },
  type: { type: String, required: true, enum: ["post_reaction", "post_comment", "group_reaction", "group_comment"] },
  dedupeKey: { type: String, sparse: true, unique: true },
  occurredAt: { type: Date, default: Date.now },
  readAt: { type: Date, default: null },
}, { timestamps: true });

schema.index({ recipient: 1, occurredAt: -1 });
module.exports = mongoose.model("ActivityNotification", schema);
