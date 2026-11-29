const mongoose = require("mongoose");
const HireRequest = require("../models/HireRequest");
const ActivityNotification = require("../models/ActivityNotification");

function queryForUser(user) {
  const id = String(user.id);
  return user.role === "provider"
    ? { providerId: id }
    : { customerId: id, status: { $in: ["accepted", "declined"] } };
}

function unreadQueryForUser(user) {
  return {
    ...queryForUser(user),
    [user.role === "provider" ? "providerNotificationReadAt" : "customerResponseReadAt"]: null,
  };
}

function toHireNotification(item, role) {
  const isProvider = role === "provider";
  return {
    id: String(item._id),
    type: "hire",
    destination: "hire-requests",
    title: isProvider
      ? "New hire request from " + item.customerName
      : "Your request was " + item.status,
    message: isProvider
      ? item.customerName + " requested " + item.serviceNeeded + "."
      : item.providerName + " " + item.status + " your request for " + item.serviceNeeded + ".",
    status: item.status,
    read: Boolean(isProvider ? item.providerNotificationReadAt : item.customerResponseReadAt),
    createdAt: isProvider ? item.createdAt : item.updatedAt,
  };
}

function toActivityNotification(item) {
  return {
    id: String(item._id),
    type: item.type,
    destination: item.destination,
    targetId: item.targetId ? String(item.targetId) : null,
    title: item.title,
    message: item.message,
    read: Boolean(item.readAt),
    createdAt: item.createdAt,
  };
}

async function getUnreadNotificationCount(req, res) {
  try {
    const [hire, activity] = await Promise.all([
      HireRequest.countDocuments(unreadQueryForUser(req.user)),
      ActivityNotification.countDocuments({ recipient: req.user.id, readAt: null }),
    ]);
    res.json({ unreadCount: hire + activity });
  } catch {
    res.status(500).json({ message: "Could not load notification count." });
  }
}

async function listNotifications(req, res) {
  try {
    const isProvider = req.user.role === "provider";
    const [requests, activities, hireCount, activityCount] = await Promise.all([
      HireRequest.find(queryForUser(req.user))
        .select("providerName customerName serviceNeeded status createdAt updatedAt providerNotificationReadAt customerResponseReadAt")
        .sort(isProvider ? { createdAt: -1 } : { updatedAt: -1 })
        .limit(60).lean(),
      ActivityNotification.find({ recipient: req.user.id })
        .select("type title message destination targetId readAt createdAt")
        .sort({ createdAt: -1 }).limit(60).lean(),
      HireRequest.countDocuments(unreadQueryForUser(req.user)),
      ActivityNotification.countDocuments({ recipient: req.user.id, readAt: null }),
    ]);
    const notifications = [
      ...requests.map((item) => toHireNotification(item, req.user.role)),
      ...activities.map(toActivityNotification),
    ].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 60);
    res.json({ notifications, unreadCount: hireCount + activityCount });
  } catch {
    res.status(500).json({ message: "Could not load notifications." });
  }
}

async function markHireNotificationRead(req, res) {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.requestId)) {
      return res.status(404).json({ message: "Notification not found." });
    }
    const isProvider = req.user.role === "provider";
    const record = await HireRequest.findOneAndUpdate(
      { _id: req.params.requestId, ...queryForUser(req.user) },
      { $set: { [isProvider ? "providerNotificationReadAt" : "customerResponseReadAt"]: new Date() } },
      { new: true },
    ).select("_id");
    if (!record) return res.status(404).json({ message: "Notification not found." });
    res.json({ message: "Notification marked as read." });
  } catch {
    res.status(500).json({ message: "Could not mark notification as read." });
  }
}

async function markActivityNotificationRead(req, res) {
  try {
    if (!mongoose.isValidObjectId(req.params.notificationId)) {
      return res.status(404).json({ message: "Notification not found." });
    }
    const record = await ActivityNotification.findOneAndUpdate(
      { _id: req.params.notificationId, recipient: req.user.id },
      { $set: { readAt: new Date() } },
      { new: true },
    ).select("_id");
    if (!record) return res.status(404).json({ message: "Notification not found." });
    res.json({ message: "Notification marked as read." });
  } catch {
    res.status(500).json({ message: "Could not mark notification as read." });
  }
}

async function markAllNotificationsRead(req, res) {
  try {
    const field = req.user.role === "provider" ? "providerNotificationReadAt" : "customerResponseReadAt";
    await Promise.all([
      HireRequest.updateMany(unreadQueryForUser(req.user), { $set: { [field]: new Date() } }),
      ActivityNotification.updateMany({ recipient: req.user.id, readAt: null }, { $set: { readAt: new Date() } }),
    ]);
    res.json({ message: "Notifications marked as read.", unreadCount: 0 });
  } catch {
    res.status(500).json({ message: "Could not mark notifications as read." });
  }
}

module.exports = {
  getUnreadNotificationCount, listNotifications,
  markHireNotificationRead, markActivityNotificationRead, markAllNotificationsRead,
};
