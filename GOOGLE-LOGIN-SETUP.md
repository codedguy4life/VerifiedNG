# Add Google login to VerifiedNG

This feature adds **Continue with Google** to the login page and a link on classic signup.
Existing members can connect Google from **Settings → Sign-in methods** after signing in with their password.
It does not remove the existing email/phone + password flow.

## Step 1 — Make a Google OAuth Web client
1. Open [Google Cloud Console](https://console.cloud.google.com/apis/credentials).
2. Choose or create a project, set up Google Auth Platform / OAuth consent.
3. Make an **OAuth client ID → Web application** (not Android/iOS).
4. Add exact **Authorized JavaScript origins**:
   - `https://verifiedng.site`
   - `https://www.verifiedng.site`
   - `https://verified-ng-ten.vercel.app` (if still used)
   - `http://localhost:5173` (local React development)
   - Any approved staging origin, if Google login is tested there
5. For the popup code flow, the backend exchanges Google's code using the browser page's **origin** as `redirect_uri`. Configure authorized redirect/origins according to Google's code-popup client setup; make them match the actual site origin.
6. Use minimal scopes `openid email profile`. During Google app testing mode, add permitted Google **test users**. When appropriate, publish the OAuth consent configuration.

Official guide: https://developers.google.com/identity/oauth2/web/guides/use-code-model

## Step 2 — Set environment variables

**Render backend → Environment** (keep the secret private):

```env
GOOGLE_CLIENT_ID=<web OAuth client ID>
GOOGLE_CLIENT_SECRET=<web OAuth client secret>
GOOGLE_ALLOWED_ORIGINS=
```

Only add `GOOGLE_ALLOWED_ORIGINS` for additional exact staging origins (comma-separated). The production origins and localhost development origins are already allowed in the backend code. **Do not store the secret in Vercel, the frontend or GitHub.**

**Vercel frontend → Settings → Environment Variables**:

```env
VITE_GOOGLE_CLIENT_ID=<the same web OAuth client ID>
```

This ID is public (safe for the browser). Set for the intended environment; keep Vercel Preview API pointed at a separate staging backend.

Redeploy the backend and frontend **after** both changes are merged and the configuration exists. The Google button stays hidden if `VITE_GOOGLE_CLIENT_ID` is not configured; password sign-in continues to work.

## Step 3 — Test without risking existing accounts

1. Open `/login` and click **Continue with Google**.
2. Use a **new Google email**. After Google verification, provide phone, country, and accept terms. Confirm a normal **member** account is created.
3. Sign out and use **Continue with Google** again. Confirm this logs into the **same account**.
4. Test an email belonging to an existing password account. Google login will **not** auto-link it. Sign in by password, open **Settings → Sign-in methods → Connect Google account**, and select the Google email that matches that account. Sign out, then Google login should work.
5. Check old password login, forgot/reset password, provider status and verification.
6. Check bad credentials, denied consent, expired signup, two Google accounts with the same email, popups, and staging isolation.

## Safety properties

- The Google client secret stays on Render. Only a one-time code is sent to the backend.
- Google API returns a stable `sub` identity and verified email. Link by **Google subject**, never by matching email alone.
- All new accounts are normal members. They cannot self-assign provider or verification privileges.
- Existing users must authenticate with their current password session before connecting Google.
- New Google accounts require phone, country and acceptance of terms. Their password is a random, unusable secret; members can later choose a password using the existing email reset flow.
- The Google code endpoint requires the custom popup request header and a configured, exact approved browser origin.
- Google tokens are **not stored** in the database; VerifiedNG issues its existing seven-day JWT session.
- No account data migration, automatic merge or user credential replacement is performed.

Future sign-in options can include an email magic link or phone OTP once dedicated abuse protection, mail/SMS delivery, and account recovery policies are ready.
