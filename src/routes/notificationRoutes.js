const router = require("express").Router();
const { protect } = require("../middleware/authMiddleware");
const {
  getUnreadNotificationCount,
  listNotifications,
  markHireNotificationRead,
  markActivityNotificationRead,
  markAllNotificationsRead,
} = require("../controllers/notificationController");

router.use(protect);
router.get("/unread-count", getUnreadNotificationCount);
router.get("/", listNotifications);
router.patch("/read-all", markAllNotificationsRead);
router.patch("/hire/:requestId/read", markHireNotificationRead);
router.patch("/activity/:notificationId/read", markActivityNotificationRead);

module.exports = router;
