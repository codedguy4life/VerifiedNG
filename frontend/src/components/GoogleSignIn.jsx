import { useEffect, useRef, useState } from "react";
import { api } from "../lib/api.js";

const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;
const scriptUrl = "https://accounts.google.com/gsi/client";

// Google OAuth2 popup code flow uses Google's own hosted sign-in screen.
// The one-time code goes to VerifiedNG's backend; no client secret is in JavaScript.
export default function GoogleSignIn({ mode = "login", disabled = false, onSuccess, onError }) {
  const [loaded, setLoaded] = useState(Boolean(window.google?.accounts?.oauth2));
  const [busy, setBusy] = useState(false);
  const callbackRef = useRef({ onSuccess, onError });
  callbackRef.current = { onSuccess, onError };

  useEffect(() => {
    if (!clientId || loaded) return undefined;
    let active = true;
    let script = document.querySelector('script[data-verifiedng-google="true"]');
    if (!script) {
      script = document.createElement("script");
      script.src = scriptUrl;
      script.async = true;
      script.defer = true;
      script.dataset.verifiedngGoogle = "true";
      document.head.appendChild(script);
    }
    const onLoad = () => { if (active && window.google?.accounts?.oauth2) setLoaded(true); };
    script.addEventListener("load", onLoad);
    if (window.google?.accounts?.oauth2) onLoad();
    return () => { active = false; script.removeEventListener("load", onLoad); };
  }, [loaded]);

  // Hide the Google control until its public client ID is configured on Vercel.
  // Password sign-in remains available at every stage.
  if (!clientId) return null;

  function start() {
    if (busy || disabled || !loaded) return;
    setBusy(true);
    try {
      const client = window.google.accounts.oauth2.initCodeClient({
        client_id: clientId,
        scope: "openid email profile",
        ux_mode: "popup",
        callback: async ({ code, error }) => {
          if (error || !code) {
            callbackRef.current.onError?.("Google sign-in was cancelled or unsuccessful.");
            setBusy(false);
            return;
          }
          try {
            const endpoint = mode === "link" ? "/api/auth/google/link" : "/api/auth/google";
            const response = await api(endpoint, {
              method: "POST",
              headers: { "X-Requested-With": "XMLHttpRequest" },
              body: JSON.stringify({ code }),
            });
            callbackRef.current.onSuccess?.(response);
          } catch (cause) {
            callbackRef.current.onError?.(cause.message || "Google sign-in could not be completed.");
          } finally { setBusy(false); }
        },
        error_callback: () => {
          callbackRef.current.onError?.("Google popup could not open. Enable popups and retry.");
          setBusy(false);
        },
      });
      client.requestCode();
    } catch {
      callbackRef.current.onError?.("Google sign-in could not start. Please try again.");
      setBusy(false);
    }
  }

  return (
    <button type="button" className="verifiedng-google-button" onClick={start}
      disabled={disabled || busy || !loaded}>
      <span className="verifiedng-google-g" aria-hidden="true">G</span>
      {busy ? "Connecting with Google…" : !loaded ? "Loading Google sign-in…" :
        mode === "link" ? "Connect Google account" : "Continue with Google"}
    </button>
  );
}
