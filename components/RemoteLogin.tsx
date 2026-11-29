"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Auth } from "firebase/auth";
import { Icon } from "@/components/Icon";
import { Logo } from "@/components/Logo";
import { Btn, Field } from "@/components/settings-ui";
import { getToken, pingServer, setSession, setToken, signInWithGoogleToken } from "@/lib/transport";

const AUTH_DOMAIN = process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN ?? "";
const FIREBASE = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY ?? "",
  authDomain: AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ?? "",
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID ?? "",
};

type PopupSignIn = (auth: Auth) => Promise<string>;
type FirebasePopup = { auth: Auth; signIn: PopupSignIn };
let firebaseAuth: Promise<FirebasePopup | null> | null = null;

/**
 * Firebase Auth for the Google popup, in its own named app with in-memory persistence: the remote page never keeps a
 * Firebase user and never starts cloud sync. Loaded ahead of the tap so the popup opens inside the user gesture.
 */
function loadFirebaseAuth(): Promise<FirebasePopup | null> {
  if (!FIREBASE.apiKey || !FIREBASE.projectId || !AUTH_DOMAIN) return Promise.resolve(null);
  return (firebaseAuth ??= Promise.all([import("firebase/app"), import("firebase/auth")])
    .then(([appMod, a]): FirebasePopup => {
      const name = "firecave-remote";
      const app = appMod.getApps().find((x) => x.name === name) ?? appMod.initializeApp(FIREBASE, name);
      let auth: Auth;
      try {
        auth = a.initializeAuth(app, { persistence: a.inMemoryPersistence, popupRedirectResolver: a.browserPopupRedirectResolver });
      } catch {
        auth = a.getAuth(app);
      }
      const signIn: PopupSignIn = async (au) => {
        const provider = new a.GoogleAuthProvider();
        provider.setCustomParameters({ prompt: "select_account" });
        const cred = await a.signInWithPopup(au, provider);
        const idToken = await cred.user.getIdToken();
        void a.signOut(au).catch(() => {});
        return idToken;
      };
      return { auth, signIn };
    })
    .catch(() => null));
}

/** Random nonce; crypto.getRandomValues also works on plain-HTTP pages (randomUUID does not). */
function makeNonce(): string {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

/** Email claim of a Google/Firebase ID token, for the "isn't allowed" message. Display only; never trusted. */
function emailOf(idToken: string): string {
  try {
    const part = idToken.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return (JSON.parse(atob(part.padEnd(part.length + ((4 - (part.length % 4)) % 4), "="))) as { email?: string }).email ?? "";
  } catch {
    return "";
  }
}

type Step = "checking" | "token" | "google" | "offline";
type GoogleState = "idle" | "waiting" | "blocked" | "closed" | "verifying";

/**
 * Login screen on a remote device. LAN: the access token, then (when the desktop requires it) Google sign-in.
 * Internet: Google sign-in only; there is no token.
 */
export function RemoteLogin({ onDone }: { onDone: () => void }) {
  const [step, setStep] = useState<Step>("checking");
  /** The desktop takes no token (internet access): Google is the only step */
  const [googleOnly, setGoogleOnly] = useState(false);
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Ask the server what it needs. A stored token that still needs Google (or a session the server dropped) goes
  // straight to the Google step.
  useEffect(() => {
    if (step !== "checking") return;
    let off = false;
    const token = getToken();
    void pingServer(token).then((p) => {
      if (off) return;
      if (p.ok && p.verified) return onDone();
      if (p.ok && !p.tokenRequired) {
        if (token) setToken(""); // a leftover LAN token means nothing here
        setGoogleOnly(true);
        return setStep("google");
      }
      setGoogleOnly(false);
      if (p.ok) return setStep(token ? "google" : "token");
      if (p.badToken) {
        setToken("");
        return setStep("token");
      }
      setError(p.error);
      setStep("offline");
    });
    return () => {
      off = true;
    };
  }, [step, onDone]);

  async function submit() {
    const t = value.trim();
    if (!t || busy) return;
    setBusy(true);
    setError(null);
    setSession(""); // a new token starts a fresh Google verification
    const p = await pingServer(t);
    setBusy(false);
    if (!p.ok) return setError(p.error);
    if (!p.tokenRequired) {
      setGoogleOnly(true);
      return setStep("google");
    }
    setToken(t);
    if (p.verified) return onDone();
    setStep("google");
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-deep p-4">
      <div className="flex w-full max-w-sm flex-col gap-6 rounded-[10px] bg-background p-6 shadow-raised">
        <div className="flex items-center gap-3">
          <Logo className="size-8" />
          <div className="flex flex-col gap-0.5">
            <h1 className="text-[15px] font-semibold leading-6 text-foreground">Firecave</h1>
            <p className="text-[13px] leading-5 text-muted-foreground">Remote access to your desktop app</p>
          </div>
        </div>

        {(step === "token" || step === "google") && !googleOnly && <Steps current={step} />}

        {step === "checking" && (
          <div className="flex h-24 items-center justify-center gap-2.5 text-[13px] text-muted-foreground">
            <span aria-hidden className="size-3.5 animate-spin rounded-full border-[1.5px] border-faint border-t-transparent" />
            Connecting…
          </div>
        )}

        {step === "offline" && (
          <div className="flex flex-col gap-4">
            <p className="text-[13px] leading-5 text-destructive">{error ?? "Cannot reach the desktop app."}</p>
            <Btn
              variant="primary"
              className="h-8 w-full"
              onClick={() => {
                setError(null);
                setStep("checking");
              }}
            >
              Try again
            </Btn>
          </div>
        )}

        {step === "token" && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
            className="flex flex-col gap-6"
          >
            <div className="flex flex-col gap-2">
              <label className="text-[13px] font-medium leading-5 text-foreground" htmlFor="tok">
                Access token
              </label>
              <div className="relative">
                <Icon name="lock" size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-faint" />
                <Field
                  size="form"
                  id="tok"
                  type="password"
                  autoComplete="off"
                  value={value}
                  onChange={(e) => setValue(e.target.value)}
                  placeholder="Paste the token from Settings"
                  className="h-8 w-full pl-8 font-mono"
                />
              </div>
              {error && <p className="text-[13px] leading-5 text-destructive">{error}</p>}
              <p className="text-[13px] leading-5 text-muted-foreground">Find it on the computer: Settings → Pairing.</p>
            </div>
            <Btn type="submit" variant="primary" className="h-8 w-full" disabled={busy || !value.trim()}>
              {busy ? "Checking…" : "Connect"}
            </Btn>
          </form>
        )}

        {step === "google" && (
          <GoogleStep
            googleOnly={googleOnly}
            onDone={onDone}
            onBadToken={(msg) => {
              setToken("");
              setSession("");
              setError(msg);
              // The server may have switched to internet access (no token): re-check rather than assume.
              setStep("checking");
            }}
            onUseAnotherToken={() => {
              setToken("");
              setSession("");
              setError(null);
              setValue("");
              setStep("token");
            }}
          />
        )}
      </div>
    </div>
  );
}

/** Two-step indicator: 1 Access token · 2 Google account. Only shown on LAN when Google is part of the flow. */
function Steps({ current }: { current: "token" | "google" }) {
  if (current === "token") return null;
  return (
    <div className="flex items-center gap-2 text-[12px] leading-[18px] text-muted-foreground">
      <span className="flex items-center gap-1.5">
        <span className="flex size-4 items-center justify-center rounded-full bg-success/15 text-success">
          <Icon name="check" size={10} />
        </span>
        Access token
      </span>
      <span className="h-px w-4 bg-border" />
      <span className="flex items-center gap-1.5 font-medium text-foreground">
        <span className="flex size-4 items-center justify-center rounded-full bg-contrast text-[10px] text-contrast-foreground">2</span>
        Google account
      </span>
    </div>
  );
}

function GoogleStep({
  googleOnly,
  onDone,
  onBadToken,
  onUseAnotherToken,
}: {
  googleOnly: boolean;
  onDone: () => void;
  onBadToken: (msg: string) => void;
  onUseAnotherToken: () => void;
}) {
  const [state, setState] = useState<GoogleState>("idle");
  const [error, setError] = useState<string | null>(null);
  const nonce = useRef<string>("");
  const popup = useRef<Window | null>(null);
  /** Firebase popup sign-in, loaded ahead of the tap; null = not available, use the relay page */
  const fb = useRef<FirebasePopup | null>(null);
  /** Firebase popup failed on this origin (e.g. not an authorized domain): use the relay page from now on */
  const useRelay = useRef(false);

  useEffect(() => {
    let off = false;
    void loadFirebaseAuth().then((v) => {
      if (!off) fb.current = v;
    });
    return () => {
      off = true;
    };
  }, []);

  const finish = useCallback(
    async (idToken: string) => {
      setState("verifying");
      setError(null);
      const r = await signInWithGoogleToken(getToken(), idToken);
      if (r.ok) return onDone();
      if (r.error === "bad_token") return onBadToken(r.message);
      setState("idle");
      if (r.error === "not_allowed") {
        const who = emailOf(idToken) || "This Google account";
        setError(`${who} isn't allowed on this Firecave. Ask the owner to add it in Settings → Pairing.`);
      } else setError(r.message);
    },
    [onDone, onBadToken],
  );

  // Listen for the relay page's message for as long as this step is shown: a closed-looking popup
  // (cross-origin isolation can make `closed` lie) never stops a late, valid answer.
  useEffect(() => {
    if (!AUTH_DOMAIN) return;
    const expected = `https://${AUTH_DOMAIN}`;
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== expected) return;
      const d = e.data as { type?: string; idToken?: unknown; nonce?: unknown } | null;
      if (!d || d.type !== "firecave-google" || typeof d.idToken !== "string" || !nonce.current || d.nonce !== nonce.current) return;
      nonce.current = ""; // one use
      try {
        popup.current?.close();
      } catch {
        /* cross-origin */
      }
      popup.current = null;
      void finish(d.idToken);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [finish]);

  // Notice a closed relay popup so the button comes back (the listener above stays armed).
  // The Firebase popup reports its own closing.
  useEffect(() => {
    if (state !== "waiting" || !popup.current) return;
    const t = setInterval(() => {
      let closed = false;
      try {
        closed = !popup.current || popup.current.closed;
      } catch {
        /* ignore */
      }
      if (closed) {
        setState((s) => (s === "waiting" ? "closed" : s));
      }
    }, 600);
    return () => clearInterval(t);
  }, [state]);

  /** Google sign-in in a Firebase popup from this page's own origin (it must be a Firebase authorized domain). */
  function click() {
    if (!AUTH_DOMAIN) return;
    const f = fb.current;
    if (!f || useRelay.current) return openRelay();
    setError(null);
    popup.current = null;
    setState("waiting");
    f.signIn(f.auth).then(
      (idToken) => void finish(idToken),
      (e: unknown) => {
        const code = (e as { code?: string } | null)?.code ?? "";
        if (code === "auth/popup-blocked") return setState("blocked");
        if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request" || code === "auth/user-cancelled") return setState("closed");
        setState("idle");
        if (code === "auth/network-request-failed") return setError("Network error while signing in. Check the connection and try again.");
        // Unauthorized domain, unsupported environment (e.g. plain http) or anything else: the hosted relay page.
        useRelay.current = true;
        if (code === "auth/unauthorized-domain" || code === "auth/operation-not-supported-in-this-environment") openRelay();
        else setError("Google sign-in did not finish. Tap the button to try again.");
      },
    );
  }

  /** Fallback: Google sign-in on the Firebase-hosted relay page, which posts the ID token back to this window. */
  function openRelay() {
    if (!AUTH_DOMAIN) return;
    setError(null);
    nonce.current = makeNonce();
    const url = `https://${AUTH_DOMAIN}/firecave-remote-login.html?origin=${encodeURIComponent(location.origin)}&nonce=${nonce.current}`;
    const w = 480;
    const h = 640;
    const left = Math.max(0, (window.screenX ?? 0) + (window.outerWidth - w) / 2);
    const top = Math.max(0, (window.screenY ?? 0) + (window.outerHeight - h) / 2);
    const p = window.open(url, "firecave-google", `popup,width=${w},height=${h},left=${left},top=${top}`);
    popup.current = p;
    setState(p ? "waiting" : "blocked");
  }

  if (!AUTH_DOMAIN) {
    return (
      <div className="flex flex-col gap-4">
        <p className="text-[13px] leading-5 text-destructive">This desktop app requires Google sign-in, but this build has no Google sign-in configured.</p>
        {!googleOnly && (
          <Btn variant="ghost-muted" className="h-8 w-full" onClick={onUseAnotherToken}>
            Use a different token
          </Btn>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h2 className="text-[13px] font-medium leading-5 text-foreground">{googleOnly ? "Sign in" : "Verify it’s you"}</h2>
        <p className="text-[13px] leading-5 text-muted-foreground">
          {googleOnly
            ? "Only Google accounts the owner allowed in Settings → Pairing can use this Firecave."
            : "This computer also requires Google sign-in. Use a Google account the owner allowed in Settings → Pairing."}
        </p>
        {state === "blocked" && (
          <p className="text-[13px] leading-5 text-warning">Your browser blocked the sign-in window. Tap the button again to open it.</p>
        )}
        {state === "closed" && !error && <p className="text-[13px] leading-5 text-muted-foreground">The sign-in window was closed before finishing.</p>}
        {error && <p className="text-[13px] leading-5 text-destructive">{error}</p>}
      </div>
      <div className="flex flex-col gap-2">
        <Btn variant="primary" className="h-8 w-full" disabled={state === "verifying"} onClick={click}>
          {state === "verifying" ? (
            "Verifying…"
          ) : state === "waiting" ? (
            "Waiting for Google…"
          ) : (
            <>
              <GoogleMark /> {error || state === "closed" ? "Try again with Google" : "Continue with Google"}
            </>
          )}
        </Btn>
        {!googleOnly && (
          <Btn variant="ghost-muted" className="h-8 w-full" disabled={state === "verifying"} onClick={onUseAnotherToken}>
            Use a different token
          </Btn>
        )}
      </div>
    </div>
  );
}

function GoogleMark() {
  return (
    <svg viewBox="0 0 48 48" className="size-3.5" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}
