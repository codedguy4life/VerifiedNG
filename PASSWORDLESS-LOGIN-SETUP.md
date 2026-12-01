# VerifiedNG — Passwordless email sign-in

This adds **Sign in with an email link instead** alongside email/phone + password and Continue with Google.

## How it works for members
1. Open `https://verifiedng.site/login`.
2. Click **Sign in with an email link instead**.
3. Enter the email address already registered with VerifiedNG, then click **Email sign-in link**.
4. Check the inbox. The email subject is **Your VerifiedNG sign-in link**.
5. Open the link in the browser where you want to be signed in. The landing page displays the email and a **Confirm sign-in** button.
6. Click **Confirm sign-in**. If the link is valid, VerifiedNG signs you into the *existing* account.

The link expires after **10 minutes**, can be used **once**, and works only for an existing account. It does not create accounts or change provider/verification status. Password login, Google sign-in and password recovery still work.

## Deployment
No additional paid provider is required. The feature uses the Resend API already configured for password resets.

Render needs:
- `RESEND_API_KEY`
- `RESEND_FROM_EMAIL`
- `JWT_SECRET` and `MONGO_URI` (existing configuration)
- `RESET_FRONTEND_URL=https://verifiedng.site` (existing setting)

No new frontend environment variable is necessary. Deploy both Render backend and Vercel frontend at the same new commit. Vercel Preview requests must remain pointed at a dedicated staging backend, not production.

## Safeguards
- Backend generates **32 random bytes** per link; only the **SHA-256 hash** is saved in MongoDB.
- Token appears in the URL **fragment** (after `#`), not query parameters. The browser removes it from the URL when the login screen loads.
- The page does **not** use a magic link automatically: the user must click **Confirm sign-in**, protecting against mail clients and link scanners that preview links.
- Database confirmation is atomic: simultaneous clicks cannot sign in more than once.
- Expiry is checked during confirmation (MongoDB's TTL cleanup is additional housekeeping).
- Existing links cannot be re-sent during the first **two minutes**; asking for a new one after that replaces and invalidates the previous link.
- Rate limiting for request/consume is database-backed by a keyed hash of the request IP.
- Account-existence responses are intentionally generic, including when email delivery fails; no link is issued for unknown addresses.
- A password reset increments the session token version, invalidating previously issued email sign-in links.
- Authentication still uses the existing VerifiedNG JWT and current database-based role checks.

## Testing checklist before merging
- [ ] Request a link using a registered user and receive the email on the expected domain.
- [ ] Open and **confirm** sign-in; the same account should load.
- [ ] Open the same link again and see an expired/used message.
- [ ] Request using an unregistered address and see the same neutral message.
- [ ] Wait 10 minutes and confirm the link no longer works.
- [ ] Confirm Google login and password login still work.
- [ ] Confirm existing provider and verification status do not change.
- [ ] Check mobile and desktop links; remember email links authenticate the browser where they are opened.
- [ ] Check Render rate limit/error logs and Resend send failures after launch.
