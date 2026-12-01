const express = require("express");
const router = express.Router();
const { protect } = require("../middleware/authMiddleware");
const { requestMagicLink, consumeMagicLink } = require("../controllers/magicLoginController");
const { googleLogin, completeGoogleSignup, linkGoogle, googleStatus } =
  require("../controllers/googleAuthController");
const {
  register,
  registerProvider,
  login,
  forgotPassword,
  resetPassword,
} = require("../controllers/authController");

router.post("/register", register);
router.post("/register-provider", registerProvider);
router.post("/login", login);
router.post("/magic/request", requestMagicLink);
router.post("/magic/consume", consumeMagicLink);
router.post("/google", googleLogin);
router.post("/google/complete", completeGoogleSignup);
router.post("/google/link", protect, linkGoogle);
router.get("/google/status", protect, googleStatus);
router.post("/forgot-password", forgotPassword);
router.post("/reset-password", resetPassword);

module.exports = router;
