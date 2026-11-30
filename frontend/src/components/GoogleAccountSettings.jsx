import { useEffect, useState } from "react";
import { api } from "../lib/api.js";
import GoogleSignIn from "./GoogleSignIn.jsx";

export default function GoogleAccountSettings() {
  const [linked, setLinked] = useState(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    let alive = true;
    api("/api/auth/google/status").then((result) => {
      if (alive) setLinked(Boolean(result.linked));
    }).catch(() => {
      if (alive) setError("Could not check Google connection status.");
    });
    return () => { alive = false; };
  }, []);
  return (
    <div className="setting-theme verifiedng-google-settings">
      <strong>Sign-in methods</strong>
      <small>Connect Google to your existing account so you can use it when signing in. Your password still works.</small>
      {linked === true
        ? <p className="verifiedng-google-state">Google account connected</p>
        : <GoogleSignIn mode="link" onSuccess={(result) => {
            setLinked(Boolean(result.linked));
            setNotice("Google is connected. You can use Continue with Google at sign in.");
            setError("");
          }} onError={(message) => { setError(message); setNotice(""); }}/>}
      {notice && <p role="status" className="auth-entry-success">{notice}</p>}
      {error && <p role="alert" className="auth-entry-error">{error}</p>}
    </div>
  );
}
