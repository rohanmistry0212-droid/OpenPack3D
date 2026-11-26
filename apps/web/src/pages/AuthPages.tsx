import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { toast } from "sonner";
import { Button, Field, TextInput } from "../components/ui";
import { Logo } from "../editor/EditorPage";
import { authClient } from "../lib/auth";

function Shell({
  title,
  children,
  footer,
}: {
  title: string;
  children: React.ReactNode;
  footer: React.ReactNode;
}) {
  return (
    <div className="flex min-h-full items-center justify-center p-4">
      <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <Link to="/" className="mb-6 flex items-center gap-2 font-semibold">
          <Logo /> OpenPack3D
        </Link>
        <h1 className="mb-4 text-xl font-semibold">{title}</h1>
        {children}
        <div className="mt-4 text-center text-sm text-slate-600">{footer}</div>
      </div>
    </div>
  );
}

const goBack = (navigate: ReturnType<typeof useNavigate>) => {
  const next = new URLSearchParams(window.location.search).get("next");
  if (next === "back" && window.history.length > 1) navigate(-1);
  else navigate("/");
};

export function LoginPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const { error } = await authClient.signIn.email({ email, password });
    setBusy(false);
    if (error) return toast.error(error.message ?? "Could not sign in");
    toast.success("Welcome back");
    goBack(navigate);
  };
  return (
    <Shell
      title="Sign in"
      footer={
        <>
          No account?{" "}
          <Link className="font-medium text-brand-700" to="/signup">
            Create one
          </Link>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-3">
        <Field label="Email">
          <TextInput
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </Field>
        <Field label="Password">
          <TextInput
            type="password"
            required
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </Field>
        <Button type="submit" variant="primary" className="w-full" disabled={busy}>
          {busy ? "Signing in…" : "Sign in"}
        </Button>
      </form>
    </Shell>
  );
}

export function SignupPage() {
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (password.length < 8) return toast.error("Use at least 8 characters for your password.");
    setBusy(true);
    const { error } = await authClient.signUp.email({
      email,
      password,
      name: name || email.split("@")[0]!,
    });
    setBusy(false);
    if (error) return toast.error(error.message ?? "Could not create account");
    toast.success("Account created");
    goBack(navigate);
  };
  return (
    <Shell
      title="Create your account"
      footer={
        <>
          Already registered?{" "}
          <Link className="font-medium text-brand-700" to="/login">
            Sign in
          </Link>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-3">
        <Field label="Name">
          <TextInput autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Email">
          <TextInput
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </Field>
        <Field label="Password" hint="At least 8 characters">
          <TextInput
            type="password"
            required
            minLength={8}
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </Field>
        <Button type="submit" variant="primary" className="w-full" disabled={busy}>
          {busy ? "Creating…" : "Create account"}
        </Button>
      </form>
      <p className="mt-3 text-[11px] text-slate-500">
        Your account lives on this OpenPack3D server only. No third parties, no tracking.
      </p>
    </Shell>
  );
}
