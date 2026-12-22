import { type FormEvent, useState } from "react";
import { KeyRound, Server } from "lucide-react";

import {
  authForgotPassword,
  authLogin,
  authProbeServer,
  authRegister,
  authResendVerification,
  authResetPassword,
  authVerifyEmail,
  formatError,
} from "../../lib/ipc";
import { useAuthStore } from "../../stores/authStore";
import { VekkoLogo } from "../VekkoLogo";
import { Button, Input } from "../ui";

type AuthSubMode = "login" | "register" | "verify" | "forgot" | "reset";

export function AuthScreen() {
  const { serverUrl, serverInfo, pendingEmail, signInDirect, setServerConnected, reopenWizard } =
    useAuthStore();

  const [mode, setMode] = useState<AuthSubMode>(pendingEmail ? "verify" : "login");
  const [editingServer, setEditingServer] = useState(!serverUrl);
  const [urlInput, setUrlInput] = useState(serverUrl);
  const [activeUrl, setActiveUrl] = useState(serverUrl);
  const [activeInfo, setActiveInfo] = useState(serverInfo);

  const [email, setEmail] = useState(pendingEmail || "");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const handleProbeServer = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const result = await authProbeServer(urlInput);
      if (activeUrl !== result.server_url) {
        setMode("login");
        setEmail("");
        setUsername("");
        setPassword("");
        setCode("");
        setNewPassword("");
      }
      setActiveUrl(result.server_url);
      setActiveInfo(result.info);
      setServerConnected(result.server_url, result.info);
      setEditingServer(false);
      setNotice(`Connected to ${result.info.server_name}.`);
    } catch (err) {
      setError(formatError(err, "Failed to connect to Vekko server."));
    } finally {
      setBusy(false);
    }
  };

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await authLogin(activeUrl, { email, password });
      await signInDirect(res.server_url, res.user, res.server_info ?? activeInfo);
    } catch (err) {
      setError(formatError(err, "Login failed."));
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await authRegister(activeUrl, { email, username, password });
      setNotice(res.message);
      setMode("verify");
    } catch (err) {
      setError(formatError(err, "Registration failed."));
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyEmail = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await authVerifyEmail(activeUrl, { email, code });
      await signInDirect(res.server_url, res.user, res.server_info ?? activeInfo);
    } catch (err) {
      setError(formatError(err, "Verification failed."));
    } finally {
      setBusy(false);
    }
  };

  const handleResend = async () => {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await authResendVerification(activeUrl, email);
      setNotice(res.message);
    } catch (err) {
      setError(formatError(err, "Failed to resend code."));
    } finally {
      setBusy(false);
    }
  };

  const handleForgotPassword = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await authForgotPassword(activeUrl, email);
      setNotice(res.message);
      setMode("reset");
    } catch (err) {
      setError(formatError(err, "Request failed."));
    } finally {
      setBusy(false);
    }
  };

  const handleResetPassword = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await authResetPassword(activeUrl, {
        email,
        code,
        new_password: newPassword,
      });
      setNotice(res.message);
      setMode("login");
    } catch (err) {
      setError(formatError(err, "Password reset failed."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="h-full w-full overflow-y-auto bg-[var(--vekko-bg-canvas)] text-[var(--vekko-text-primary)] vekko-setup flex flex-col items-center p-4 sm:p-6">
      <div className="my-auto w-full max-w-md rounded-3xl border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-surface)] p-6 shadow-[var(--vekko-shadow-lg)] space-y-5">
        <div className="flex items-center justify-between gap-2 border-b border-[var(--vekko-border-subtle)] pb-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <VekkoLogo variant="badge" className="h-9 w-9 shrink-0" />
            <div className="min-w-0">
              <h1 className="text-sm font-semibold break-words">
                {activeInfo?.server_name ?? "Vekko Sign In"}
              </h1>
              <p className="text-xs text-[var(--vekko-text-muted)] [overflow-wrap:anywhere]">
                {activeUrl}
              </p>
            </div>
          </div>
          {activeUrl && (
            <Button
              disabled={busy}
              aria-expanded={editingServer}
              variant="ghost"
              size="sm"
              onClick={() => {
                setError(null);
                setNotice(null);
                setUrlInput(activeUrl);
                setEditingServer((v) => !v);
              }}
            >
              <Server className="h-3.5 w-3.5" />
              <span>{editingServer ? "Cancel" : "Change server"}</span>
            </Button>
          )}
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-[var(--vekko-radius-md)] border border-[var(--vekko-danger)]/40 bg-[var(--vekko-danger)]/10 p-3 text-xs text-[var(--vekko-danger)]"
          >
            {error}
          </div>
        )}

        {notice && (
          <div
            role="status"
            className="rounded-[var(--vekko-radius-md)] border border-[var(--vekko-accent)]/40 bg-[var(--vekko-accent-subtle)] p-3 text-xs text-[var(--vekko-ink)]"
          >
            {notice}
          </div>
        )}

        {editingServer && (
          <form
            onSubmit={(e) => void handleProbeServer(e)}
            className="rounded-[var(--vekko-radius-md)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-elevated)] p-3 space-y-2.5"
          >
            <Input
              label="Server Address"
              spellCheck={false}
              autoFocus
              helperText="Use the HTTPS address from your server admin."
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="https://vekko.example.com"
              required
            />
            <div className="flex justify-end">
              <Button
                type="submit"
                size="sm"
                variant="primary"
                loading={busy}
                disabled={!urlInput.trim()}
              >
                Connect
              </Button>
            </div>
          </form>
        )}

        {!editingServer && activeUrl && (
          <>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-sm font-semibold">
                <KeyRound className="h-4 w-4 text-[var(--vekko-ink)]" />
                <span>
                  {mode === "login"
                    ? "Sign in"
                    : mode === "register"
                      ? "Create Account"
                      : mode === "verify"
                        ? "Verify Email"
                        : mode === "forgot"
                          ? "Forgot Password"
                          : "Reset Password"}
                </span>
              </div>
              <div className="flex gap-1 text-xs">
                <Button
                  variant={mode === "login" ? "primary" : "ghost"}
                  size="sm"
                  onClick={() => {
                    setError(null);
                    setMode("login");
                  }}
                >
                  Log In
                </Button>
                <Button
                  variant={mode === "register" ? "primary" : "ghost"}
                  size="sm"
                  onClick={() => {
                    setError(null);
                    setMode("register");
                  }}
                >
                  Register
                </Button>
              </div>
            </div>

            {mode === "login" && (
              <form onSubmit={(e) => void handleLogin(e)} className="space-y-3">
                <Input
                  label="Email Address"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
                <Input
                  label="Password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
                <div className="flex items-center justify-between pt-2">
                  <div className="flex items-center gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setError(null);
                        setMode("forgot");
                      }}
                    >
                      Forgot?
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setError(null);
                        setMode("verify");
                      }}
                    >
                      Verify code
                    </Button>
                  </div>
                  <Button type="submit" variant="primary" loading={busy}>
                    Log In
                  </Button>
                </div>
              </form>
            )}

            {mode === "register" && (
              <form onSubmit={(e) => void handleRegister(e)} className="space-y-3">
                <Input
                  label="Email Address"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
                <Input
                  label="Username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="alex_01"
                  required
                />
                <Input
                  label="Password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  helperText="At least 10 characters."
                  required
                />
                <div className="flex justify-end pt-2">
                  <Button type="submit" variant="primary" loading={busy}>
                    Send Verification Code
                  </Button>
                </div>
              </form>
            )}

            {mode === "verify" && (
              <form onSubmit={(e) => void handleVerifyEmail(e)} className="space-y-3">
                <Input
                  label="Email Address"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
                <Input
                  label="6-Digit Verification Code"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="123456"
                  maxLength={6}
                  required
                />
                <div className="flex items-center justify-between pt-2">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => void handleResend()}
                    disabled={busy}
                  >
                    Resend Code
                  </Button>
                  <Button type="submit" variant="primary" loading={busy}>
                    Verify & Sign In
                  </Button>
                </div>
              </form>
            )}

            {mode === "forgot" && (
              <form onSubmit={(e) => void handleForgotPassword(e)} className="space-y-3">
                <Input
                  label="Account Email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
                <div className="flex justify-between pt-2">
                  <Button variant="ghost" onClick={() => setMode("login")}>
                    Back
                  </Button>
                  <Button type="submit" variant="primary" loading={busy}>
                    Send Reset Code
                  </Button>
                </div>
              </form>
            )}

            {mode === "reset" && (
              <form onSubmit={(e) => void handleResetPassword(e)} className="space-y-3">
                <Input
                  label="6-Digit Reset Code"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  maxLength={6}
                  required
                />
                <Input
                  label="New Password"
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                />
                <div className="flex justify-end pt-2">
                  <Button type="submit" variant="primary" loading={busy}>
                    Reset Password
                  </Button>
                </div>
              </form>
            )}
          </>
        )}
        <div className="border-t border-[var(--vekko-border-subtle)] pt-3 flex justify-end">
          <button
            type="button"
            onClick={() => void reopenWizard()}
            className="text-[11px] text-[var(--vekko-text-muted)] hover:text-[var(--vekko-text-secondary)] underline cursor-pointer"
          >
            Return to setup
          </button>
        </div>
      </div>
    </div>
  );
}
