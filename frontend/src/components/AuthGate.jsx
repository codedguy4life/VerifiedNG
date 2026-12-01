import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, Eye, EyeOff, MapPin, ShieldCheck, Users } from "lucide-react";
import { api } from "../lib/api.js";
import BrandLogo from "./BrandLogo.jsx";
import GoogleSignIn from "./GoogleSignIn.jsx";
import ThemeToggleButton from "./ThemeToggleButton.jsx";
import { resolveTheme, systemPrefersDark } from "../lib/theme.js";

const query = new URLSearchParams(window.location.search);
const resetToken = query.get("reset_token");
const resetEmail = query.get("email");
const magicHash = window.location.pathname === "/login" && window.location.hash.startsWith("#magic_token=")
  ? new URLSearchParams(window.location.hash.slice(1)) : null;
const initialMagicLink = magicHash && magicHash.get("magic_token") && magicHash.get("email")
  ? { token: magicHash.get("magic_token"), email: magicHash.get("email") } : null;

export default function AuthGate({ onAuthenticated, onResetFinished, onMagicFinished = () => {}, theme = "system", onThemeChange = () => {} }) {
  const resolvedTheme = resolveTheme(theme, systemPrefersDark());
  const [mode, setMode] = useState(() => initialMagicLink ? "magic-confirm" : resetToken ? "reset" : window.location.pathname === "/signup" ? "signup" : window.location.pathname === "/forgot-password" ? "forgot" : query.get("passwordless") === "1" ? "magic" : "login");
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [fields, setFields] = useState({identifier:"",loginPassword:"",fullName:"",email:resetEmail || "",phone:"",country:"",state:"",city:"",password:"",confirm:""});
  const [busy,setBusy] = useState(false);
  const [show,setShow] = useState(false);
  const [error,setError] = useState("");
  const [notice,setNotice] = useState("");
  const [googlePending, setGooglePending] = useState(null);
  const [magicLink, setMagicLink] = useState(initialMagicLink);
  useEffect(() => {
    // Do not leave the bearer link in address bar/history after opening it.
    // Unlike query parameters, fragments are never sent to the backend.
    if (initialMagicLink) window.history.replaceState(null, "", window.location.pathname + window.location.search);
  }, []);
  const value = (name) => fields[name];
  const change = (name) => (event) => setFields((current) => ({...current,[name]:event.target.value}));
  function switchMode(next) {
    setMode(next);setError("");setNotice("");setShow(false);setGooglePending(null);
    if(mode==="reset" && next!=="reset") {onResetFinished();}
    if(mode==="magic-confirm" && next!=="magic-confirm") { setMagicLink(null); onMagicFinished(); }
    const nextParam = new URLSearchParams(window.location.search).get("next") === "provider" ? "?next=provider" : "";
    const route = next==="signup" ? "/signup" : next==="forgot" ? "/forgot-password" : "/login";
    window.history.replaceState(null,"",route + (next==="magic" ? "?passwordless=1" : nextParam));
  }
  async function submit(event) {
    event.preventDefault();if(busy)return;setBusy(true);setError("");setNotice("");
    try {
      if(mode==="login") {
        const result=await api("/api/auth/login",{method:"POST",body:JSON.stringify({identifier:value("identifier").trim(),password:value("loginPassword")})});
        if(!result.token||!result.user)throw new Error("Login response was incomplete.");
        setFields(f=>({...f,loginPassword:""}));onAuthenticated(result);
      } else if(mode==="signup") {
        if(!acceptedTerms)throw new Error("Read and agree to the Terms and Privacy Policy to create an account.");
        if(value("password").length<8)throw new Error("Password must be at least 8 characters.");
        if(value("password")!==value("confirm"))throw new Error("Passwords do not match.");
        const result=await api("/api/auth/register",{method:"POST",body:JSON.stringify({
          fullName:value("fullName").trim(),email:value("email").trim().toLowerCase(),phone:value("phone").trim(),
          city:value("city").trim(),state:value("state").trim(),country:value("country").trim(),password:value("password"),
          termsAccepted:true
        })});
        if(!result.token||!result.user)throw new Error("Account created. Please sign in.");
        setFields(f=>({...f,password:"",confirm:""}));setAcceptedTerms(false);onAuthenticated(result);
      } else if(mode==="magic") {
        const result = await api("/api/auth/magic/request", {
          method: "POST", signal: AbortSignal.timeout(75000),
          body: JSON.stringify({ email: value("email").trim().toLowerCase() }),
        });
        setNotice(result.message || "If that account exists, check your email for a sign-in link.");
      } else if(mode==="magic-confirm") {
        if (!magicLink?.token || !magicLink?.email) throw new Error("Sign-in link is missing. Request a new one.");
        const result = await api("/api/auth/magic/consume", {
          method: "POST",
          body: JSON.stringify({ email: magicLink.email, token: magicLink.token }),
        });
        if (!result.token || !result.user) throw new Error("Sign-in link could not be used. Request another.");
        setMagicLink(null);
        onAuthenticated(result);
      } else if(mode==="forgot") {
        const result=await api("/api/auth/forgot-password",{method:"POST",signal:AbortSignal.timeout(75000),body:JSON.stringify({email:value("email").trim().toLowerCase()})});
        setNotice(result.message||"If that email is registered, a reset link will be sent.");
      } else if(mode==="reset") {
        if(!resetToken||!resetEmail)throw new Error("Incomplete reset link. Request a new one.");
        if(value("password").length<8||value("password")!==value("confirm"))throw new Error("Passwords must match and be at least 8 characters.");
        await api("/api/auth/reset-password",{method:"POST",body:JSON.stringify({email:resetEmail,token:resetToken,newPassword:value("password")})});
        window.history.replaceState(null,"",window.location.pathname);onResetFinished();
        setFields(f=>({...f,password:"",confirm:"",identifier:resetEmail}));setMode("login");setNotice("Password changed. Sign in with your new password.");
      }
    } catch(err) {setError(err.name==="TimeoutError" || err.name==="AbortError" ? "The email request took too long. Please try again shortly." : (err.message||"Request failed. Please try again."));}
    finally {setBusy(false);}
  }
  async function finishGoogleSignup(event) {
    event.preventDefault(); if (busy || !googlePending) return;
    setBusy(true); setError(""); setNotice("");
    try {
      if (!acceptedTerms) throw new Error("Accept the Terms and Privacy Policy to create an account.");
      const result = await api("/api/auth/google/complete", {
        method: "POST",
        headers: { "X-Requested-With": "XMLHttpRequest" },
        body: JSON.stringify({
          signupToken: googlePending.signupToken,
          phone: value("phone").trim(), country: value("country").trim(),
          state: value("state").trim(), city: value("city").trim(),
          termsAccepted: true,
        }),
      });
      if (!result.token || !result.user) throw new Error("Google signup could not be completed.");
      setGooglePending(null); setAcceptedTerms(false);
      onAuthenticated(result);
    } catch (cause) { setError(cause.message || "Could not finish Google signup."); }
    finally { setBusy(false); }
  }
  function googleSuccess(response) {
    setError(""); setNotice("");
    if (response.requiresSignup && response.signupToken) {
      setGooglePending(response);
      setFields((current) => ({ ...current, fullName: response.name || "",
        email: response.email || "", password: "", confirm: "" }));
      return;
    }
    if (response.token && response.user) { onAuthenticated(response); return; }
    setError("Google sign-in response was incomplete. Try again.");
  }
  const login=mode==="login",signup=mode==="signup",forgot=mode==="forgot",reset=mode==="reset",magic=mode==="magic",magicConfirm=mode==="magic-confirm";
  const field=(label,name,props={})=><label key={name}>{label}<input value={value(name)} onChange={change(name)} required {...props}/></label>;
  return <main className="auth-entry">
    <aside className="auth-entry-hero">
      <a href="/" className="auth-entry-brand" aria-label="VerifiedNG home"><BrandLogo light /></a>
      <div><small>YOUR COMMUNITY, YOUR CONNECTIONS</small><h1>Connect with the people and places around you.</h1>
        <p>Discover local services, share news, explore listings and meet people across countries.</p>
        <div className="auth-entry-benefits"><span><Users size={18}/> Community conversations</span><span><MapPin size={18}/> Local recommendations</span><span><ShieldCheck size={18}/> Safety and trust</span></div>
      </div><small>VerifiedNG · Your neighbourhood matters.</small>
    </aside>
    <section className="auth-entry-content">
      <a href="/" className="auth-entry-brand auth-entry-mobile" aria-label="VerifiedNG home"><BrandLogo /></a>
      <div className="auth-entry-card">
        {!login&&<button className="auth-entry-back" type="button" onClick={()=>switchMode("login")}><ArrowLeft size={16}/> Back to sign in</button>}
        <small>{signup?"JOIN VERIFIEDNG":login?"WELCOME BACK":magic||magicConfirm?"EMAIL SIGN-IN":"ACCOUNT RECOVERY"}</small>
        <h2>{signup?"Join your community.":login?"Your community is waiting.":magic?"Sign in with an email link.":magicConfirm?"Confirm your sign-in.":forgot?"Forgot your password?":"Set a new password."}</h2>
        <p>{signup?"Create a free member account to get started.":login?"Sign in with your email address or phone number.":magic?"Enter the email linked to your VerifiedNG account. The link expires in 10 minutes.":magicConfirm?"This link is for "+magicLink?.email+". Only continue if you requested it.":forgot?"Enter your email. We'll send you a reset link if an account exists.":"Enter and confirm a new password."}</p>
        {error&&<p className="auth-entry-error" role="alert">{error}</p>}
        {notice&&<p className="auth-entry-success" role="status">{notice}</p>}
        {googlePending && (
          <form className="auth-entry-form" onSubmit={finishGoogleSignup}>
            <p className="auth-entry-hint">Google verified <strong>{googlePending.email}</strong>. Finish setting up your new VerifiedNG member account.</p>
            {field("Phone number (include country code)","phone",{type:"tel",autoComplete:"tel",minLength:7,maxLength:30,placeholder:"+2348012345678"})}
            {field("Country","country",{autoComplete:"country-name",maxLength:80,placeholder:"Nigeria, Ghana, Canada..."})}
            <div className="auth-entry-two">
              {field("State / region","state",{required:false,maxLength:80,placeholder:"e.g. Lagos"})}
              {field("City or area","city",{required:false,maxLength:80,placeholder:"e.g. Ikeja"})}
            </div>
            <label className="auth-entry-consent"><input type="checkbox" required checked={acceptedTerms} onChange={(event)=>setAcceptedTerms(event.target.checked)}/><span>I agree to the <a href="/terms" target="_blank" rel="noopener noreferrer">Terms of Service</a> and have read the <a href="/privacy" target="_blank" rel="noopener noreferrer">Privacy Policy</a>.</span></label>
            <button type="submit" className="auth-entry-submit" disabled={busy}>{busy ? "Creating account…" : "Finish Google signup"} <ArrowRight size={17}/></button>
            <button type="button" className="auth-entry-forgot" onClick={() => {setGooglePending(null);setAcceptedTerms(false);}}>Use email and password instead</button>
          </form>
        )}
        {!googlePending && <form className="auth-entry-form" onSubmit={submit}>
          {signup&&<>{field("Full name","fullName",{autoComplete:"name",minLength:2,maxLength:100,placeholder:"Your full name"})}
            {field("Email address","email",{type:"email",autoComplete:"email",maxLength:200,placeholder:"you@example.com"})}
            {field("Phone number (include country code)","phone",{type:"tel",autoComplete:"tel",minLength:7,maxLength:30,placeholder:"+234 8012345678"})}
            <>{field("Country","country",{autoComplete:"country-name",maxLength:80,placeholder:"Nigeria, Ghana, Canada..."})}
            <div className="auth-entry-two">{field("State / region","state",{required:false,maxLength:80,placeholder:"Lagos, Greater Accra, Ontario..."})}{field("City or area","city",{required:false,maxLength:80,placeholder:"Ikeja, Accra, Toronto..."})}</div></>
            <span className="auth-entry-hint">Your location helps us show nearby posts and services. You can update it later.</span></>}
          {login&&field("Email or phone","identifier",{autoComplete:"username",placeholder:"Your email or phone"})}
          {(forgot||magic)&&field("Account email","email",{type:"email",autoComplete:"email",maxLength:200,placeholder:"you@example.com"})}
          {reset&&<label>Account email<input type="email" disabled readOnly value={resetEmail||""}/></label>}
          {magicConfirm&&<p className="auth-entry-hint">We will sign in to the account shown above. This link works once only.</p>}
          {(signup||login||reset)&&<label>{reset?"New password":"Password"}<span className="auth-entry-password">
            <input type={show?"text":"password"} autoComplete={login?"current-password":"new-password"} value={value(login?"loginPassword":"password")} onChange={change(login?"loginPassword":"password")} required minLength={login?undefined:8} placeholder={login?"Your password":"At least 8 characters"}/>
            <button type="button" onClick={()=>setShow(v=>!v)} aria-label={show?"Hide password":"Show password"}>{show?<EyeOff size={18}/>:<Eye size={18}/>}</button>
          </span></label>}
          {(signup||reset)&&field("Confirm password","confirm",{type:show?"text":"password",autoComplete:"new-password",minLength:8,placeholder:"Repeat password"})}
          {signup&&<label className="auth-entry-consent"><input type="checkbox" required checked={acceptedTerms} onChange={(event)=>setAcceptedTerms(event.target.checked)}/><span>I agree to the <a href="/terms" target="_blank" rel="noopener noreferrer">Terms of Service</a> and have read the <a href="/privacy" target="_blank" rel="noopener noreferrer">Privacy Policy</a>.</span></label>}
          {login&&<button className="auth-entry-forgot" type="button" onClick={()=>{setFields(f=>({...f,email:value("identifier").includes("@")?value("identifier"):""}));switchMode("forgot");}}>Forgot password?</button>}
          <button className="auth-entry-submit" type="submit" disabled={busy}>{busy?"Please wait…":login?"Sign in":signup?"Create account":magic?"Email sign-in link":magicConfirm?"Confirm sign-in":forgot?"Send reset link":"Reset password"} <ArrowRight size={17}/></button>
        </form>}
        {login&&!googlePending&&<button type="button" className="auth-entry-email-option" onClick={() => {
          const identifier=value("identifier");
          setFields(f=>({...f,email:identifier.includes("@")?identifier:""}));
          switchMode("magic");
        }}>Sign in with an email link instead</button>}
        {!googlePending && (signup || login) && (
          <div className="verifiedng-google-entry">
            <p className="verifiedng-auth-divider">or</p>
            <GoogleSignIn disabled={busy} onSuccess={googleSuccess} onError={setError} />
          </div>
        )}
        {login&&<p className="auth-entry-switch">New to VerifiedNG? <button type="button" onClick={()=>switchMode("signup")}>Create an account</button></p>}
        {signup&&<p className="auth-entry-switch">Already a member? <button type="button" onClick={()=>switchMode("login")}>Sign in</button></p>}
        {signup&&<p className="auth-entry-note"><ShieldCheck size={16}/> All new accounts start as members. Provider applications are reviewed separately; no account becomes a verified provider automatically.</p>}
        {new URLSearchParams(window.location.search).get("next")==="provider"&&<p className="auth-entry-provider-note">After you sign in, you'll continue to the provider application.</p>}
      </div><p className="auth-entry-footer"><a href="/">Homepage</a> · <a href="/safety">Safety</a> · <a href="/privacy">Privacy</a> · <a href="/terms">Terms</a> · <a href="/contact">Contact</a></p>
      <div className="auth-footer-appearance"><ThemeToggleButton resolvedTheme={resolvedTheme} onChange={onThemeChange} /></div>
    </section>
  </main>;
}
