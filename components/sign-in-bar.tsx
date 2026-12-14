"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { isSupabaseConfigured, supabase } from "@/lib/supabaseClient";
import { explainAuthError, resendSignupConfirmation, signInWithEmail, signUpWithEmail } from "@/lib/auth";
import ForgotPasswordModal from "@/components/ForgotPasswordModal";
import { useRvStore } from "@/lib/rv-store";

type Providers = { google: boolean; x: boolean };

async function loadProviders(): Promise<Providers> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return { google: false, x: false };
  try {
    const res = await fetch(`${url}/auth/v1/settings`, { headers: { apikey: key } });
    if (!res.ok) return { google: false, x: false };
    const body = (await res.json()) as { external?: Record<string, boolean> };
    return { google: Boolean(body.external?.google), x: Boolean(body.external?.x || body.external?.twitter) };
  } catch {
    return { google: false, x: false };
  }
}

export function SignInBar() {
  const locale = useRvStore((s) => s.locale);
  const [email, setEmail] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [providers, setProviders] = useState<Providers>({ google: false, x: false });
  const [formEmail, setFormEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [needsConfirm, setNeedsConfirm] = useState(false);
  const [forgotOpen, setForgotOpen] = useState(false);
  const es = locale === "es";

  useEffect(() => {
    let alive = true;
    void supabase.auth.getSession().then(({ data }) => {
      if (!alive) return;
      const user = data.session?.user;
      setEmail(user ? user.email || user.user_metadata?.user_name || user.id : null);
      setReady(true);
    });
    void loadProviders().then((p) => {
      if (alive) setProviders(p);
    });
    const params = new URLSearchParams(window.location.search);
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const oauthError =
      params.get("error_description") ||
      params.get("error") ||
      hash.get("error_description") ||
      hash.get("error");
    if (oauthError) toast.error(oauthError);
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      const user = session?.user;
      setEmail(user ? user.email || user.user_metadata?.user_name || user.id : null);
      setReady(true);
    });
    return () => {
      alive = false;
      data.subscription.unsubscribe();
    };
  }, []);

  if (!ready || email) return null;

  const notConnected = () =>
    toast.error(es ? "El acceso aún no está conectado en este sitio." : "Sign-in is not connected on this site yet.");

  async function go(provider: "google" | "x") {
    if (!isSupabaseConfigured) return notConnected();
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider,
        options: { redirectTo: `${window.location.origin}/profile` },
      });
      if (error) toast.error(explainAuthError(error.message));
    } catch {
      toast.error(
        es
          ? "No pudimos conectar con el inicio de sesión. Inténtalo de nuevo en un momento."
          : "We couldn't reach sign-in. Please try again in a moment.",
      );
    }
  }

  async function submit(mode: "in" | "up") {
    if (!isSupabaseConfigured) return notConnected();
    if (!formEmail.trim() || password.length < 6) {
      toast.error(
        es
          ? "Escribe tu correo y una contraseña de al menos 6 caracteres."
          : "Enter your email and a password of at least 6 characters.",
      );
      return;
    }
    setBusy(true);
    try {
      if (mode === "in") {
        const { error } = await signInWithEmail(formEmail, password);
        if (error) {
          if (/not confirmed/i.test(error.message)) setNeedsConfirm(true);
          toast.error(explainAuthError(error.message));
        } else {
          toast.success(es ? "Sesión iniciada." : "You're signed in.");
        }
      } else {
        const { data, error } = await signUpWithEmail(formEmail, password);
        if (error) {
          toast.error(explainAuthError(error.message));
        } else if (!data.session) {
          setNeedsConfirm(true);
          toast.success(
            es
              ? "Revisa tu correo y toca el enlace para confirmar tu cuenta. Luego inicia sesión."
              : "Check your email and tap the link to confirm your account, then sign in.",
          );
        } else {
          toast.success(es ? "Cuenta creada. Sesión iniciada." : "Account created. You're signed in.");
        }
      }
    } catch {
      toast.error(
        es
          ? "No pudimos conectar con el inicio de sesión. Inténtalo de nuevo en un momento."
          : "We couldn't reach sign-in. Please try again in a moment.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    const { error } = await resendSignupConfirmation(formEmail);
    if (error) toast.error(explainAuthError(error.message));
    else toast.success(es ? "Enviamos otro correo de confirmación." : "We sent another confirmation email.");
  }

  const input =
    "h-10 min-w-0 flex-1 rounded-full border border-border bg-bg px-4 text-sm outline-none focus:border-primary";

  return (
    <div className="border-b border-border bg-bg/88 backdrop-blur-md">
      <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <p className="text-sm font-semibold">{es ? "Entrar" : "Sign in"}</p>
          <p className="text-xs text-muted">
            {es ? "Usa tu correo y contraseña." : "Use your email and password."}
          </p>
        </div>
        <form
          className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center"
          onSubmit={(event) => {
            event.preventDefault();
            void submit("in");
          }}
        >
          <input
            type="email"
            autoComplete="email"
            required
            value={formEmail}
            onChange={(event) => setFormEmail(event.target.value)}
            placeholder={es ? "Correo" : "Email"}
            aria-label={es ? "Correo" : "Email"}
            className={input}
          />
          <input
            type="password"
            autoComplete="current-password"
            required
            minLength={6}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder={es ? "Contraseña" : "Password"}
            aria-label={es ? "Contraseña" : "Password"}
            className={input}
          />
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={busy}
              className="h-10 flex-1 rounded-full bg-primary px-4 text-sm font-semibold text-primary-fg disabled:opacity-60 sm:flex-none"
            >
              {es ? "Entrar" : "Sign in"}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void submit("up")}
              className="h-10 flex-1 rounded-full border border-border px-4 text-sm font-semibold disabled:opacity-60 sm:flex-none"
            >
              {es ? "Crear cuenta" : "Create account"}
            </button>
          </div>
          <div className="flex flex-wrap gap-3 text-xs">
            <button type="button" onClick={() => setForgotOpen(true)} className="font-semibold text-primary">
              {es ? "¿Olvidaste tu contraseña?" : "Forgot password?"}
            </button>
            {needsConfirm ? (
              <button type="button" onClick={() => void resend()} className="font-semibold text-primary">
                {es ? "Reenviar confirmación" : "Resend confirmation"}
              </button>
            ) : null}
          </div>
          {providers.google ? (
            <button
              type="button"
              onClick={() => void go("google")}
              className="h-10 rounded-full bg-fg px-4 text-sm font-semibold text-bg"
            >
              {es ? "Continuar con Google" : "Continue with Google"}
            </button>
          ) : null}
          {providers.x ? (
            <button
              type="button"
              onClick={() => void go("x")}
              className="h-10 rounded-full bg-fg px-4 text-sm font-semibold text-bg"
            >
              {es ? "Continuar con X" : "Continue with X"}
            </button>
          ) : null}
        </form>
      </div>
      {forgotOpen ? (
        <ForgotPasswordModal
          initialEmail={formEmail}
          onClose={() => setForgotOpen(false)}
          onLoggedIn={() => setForgotOpen(false)}
        />
      ) : null}
    </div>
  );
}
