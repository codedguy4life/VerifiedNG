const ActivityNotification = require("../models/ActivityNotification");
const Group = require("../models/NeighbourhoodGroup");
const mongoose = require("mongoose");
const HireRequest = require("../models/HireRequest");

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

function toNotification(item, role) {
  const isProvider = role === "provider";
  return {
    id: String(item._id),
    type: "hire",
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

async function activityFilterForUser(userId) {
  // Membership is rechecked on every read, so leaving a group hides its older alerts.
  const groups = await Group.find({ isActive: true, members: userId }).select("_id").lean();
  return { recipient: userId,
    $or: [{ group: null }, { group: { $in: groups.map((g) => g._id) } }] };
}

function toActivity(item) {
  if (["group_join", "marketplace_message", "verification_review", "provider_review"].includes(item.type)) {
    return {
      id: String(item._id), type: "event", activityType: item.type,
      title: item.title, message: item.message,
      destination: item.destination,
      targetId: item.targetId ? String(item.targetId) : null,
      groupId: item.type === "group_join" && item.group ? String(item.group) : null,
      read: Boolean(item.readAt), createdAt: item.occurredAt,
    };
  }
  const group = Boolean(item.group);
  const reacted = item.type.endsWith("_reaction");
  const actor = item.actor?.fullName || "A member";
  return {
    id: String(item._id), type: "activity", activityType: item.type,
    title: actor + (reacted ? " reacted to your " : " commented on your ") + (group ? "group post" : "post"),
    message: group ? "Open the group to view the conversation." : "Open your post to view the conversation.",
    postId: String(item.post), groupId: group ? String(item.group) : null,
    read: Boolean(item.readAt), createdAt: item.occurredAt,
  };
}

async function getUnreadNotificationCount(req, res) {
  try {
    const query = await activityFilterForUser(req.user.id);
    const [hireCount, activityCount] = await Promise.all([
      HireRequest.countDocuments(unreadQueryForUser(req.user)),
      ActivityNotification.countDocuments({ ...query, readAt: null }),
    ]);
    res.json({ unreadCount: hireCount + activityCount });
  } catch {
    res.status(500).json({ message: "Could not load notification count." });
  }
}

async function listNotifications(req, res) {
  try {
    const isProvider = req.user.role === "provider";
    const activityQuery = await activityFilterForUser(req.user.id);
    const [requests, hireUnread, activity, activityUnread] = await Promise.all([
      HireRequest.find(queryForUser(req.user))
        .select("providerName customerName serviceNeeded status createdAt updatedAt providerNotificationReadAt customerResponseReadAt")
        .sort(isProvider ? { createdAt: -1 } : { updatedAt: -1 })
        .limit(40)
        .lean(),
      HireRequest.countDocuments(unreadQueryForUser(req.user)),
      ActivityNotification.find(activityQuery).sort({ occurredAt: -1 }).limit(50)
        .populate("actor", "fullName").lean(),
      ActivityNotification.countDocuments({ ...activityQuery, readAt: null }),
    ]);
    const notifications = [...requests.map((item) => toNotification(item, req.user.role)), ...activity.map(toActivity)]
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 50);
    res.json({ notifications, unreadCount: hireUnread + activityUnread });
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

async function markActivityRead(req, res) {
  try {
    if (!mongoose.isValidObjectId(req.params.notificationId)) return res.status(404).json({ message: "Notification not found." });
    const query = await activityFilterForUser(req.user.id);
    const found = await ActivityNotification.findOneAndUpdate({ ...query, _id: req.params.notificationId },
      { $set: { readAt: new Date() } }, { new: true }).select("_id");
    if (!found) return res.status(404).json({ message: "Notification not found." });
    return res.json({ message: "Notification marked as read." });
  } catch { return res.status(500).json({ message: "Could not mark notification as read." }); }
}

async function markAllNotificationsRead(req, res) {
  try {
    const field = req.user.role === "provider" ? "providerNotificationReadAt" : "customerResponseReadAt";
    const query = await activityFilterForUser(req.user.id);
    const now = new Date();
    await Promise.all([
      HireRequest.updateMany(unreadQueryForUser(req.user), { $set: { [field]: now } }),
      ActivityNotification.updateMany({ ...query, readAt: null }, { $set: { readAt: now } }),
    ]);
    res.json({ message: "Notifications marked as read.", unreadCount: 0 });
  } catch {
    res.status(500).json({ message: "Could not mark notifications as read." });
  }
}

module.exports = { getUnreadNotificationCount, listNotifications, markHireNotificationRead, markActivityRead, markAllNotificationsRead };
