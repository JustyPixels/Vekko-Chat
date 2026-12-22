import { type FormEvent, useState } from "react";
import {
  Bell,
  Camera,
  CheckCircle2,
  KeyRound,
  Mic,
  MonitorUp,
  Server,
  ShieldCheck,
  UserCheck,
  Volume2,
} from "lucide-react";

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

type AccountSubMode = "register" | "verify" | "login" | "forgot" | "reset";

const STEP_LABELS = ["Welcome", "Server", "Account", "Profile", "Permissions", "Audio", "Ready"];

export function OnboardingWizard() {
  const {
    wizardStep,
    serverUrl,
    serverInfo,
    pendingEmail,
    user,
    setWizardStep,
    setServerConnected,
    setAuthenticatedUser,
    enterPreviewMode,
    completeWizard,
  } = useAuthStore();

  const [urlInput, setUrlInput] = useState(serverUrl);
  const [accountMode, setAccountMode] = useState<AccountSubMode>(
    pendingEmail ? "verify" : "register",
  );
  const [email, setEmail] = useState(pendingEmail || "");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [displayName, setDisplayName] = useState(user?.display_name ?? "");
  const [customStatus, setCustomStatus] = useState(user?.custom_status ?? "");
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
      setServerConnected(result.server_url, result.info);
    } catch (err) {
      setError(formatError(err, "Failed to connect to Vekko server."));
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
      const res = await authRegister(serverUrl, { email, username, password });
      setNotice(res.message);
      setWizardStep(3, { pendingEmail: email });
      setAccountMode("verify");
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
      const res = await authVerifyEmail(serverUrl, { email, code });
      setDisplayName(res.user.display_name);
      setAuthenticatedUser(res.server_url, res.user);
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
      const res = await authResendVerification(serverUrl, email);
      setNotice(res.message);
    } catch (err) {
      setError(formatError(err, "Failed to resend code."));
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
      const res = await authLogin(serverUrl, { email, password });
      setDisplayName(res.user.display_name);
      setAuthenticatedUser(res.server_url, res.user);
    } catch (err) {
      setError(formatError(err, "Login failed."));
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
      const res = await authForgotPassword(serverUrl, email);
      setNotice(res.message);
      setAccountMode("reset");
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
      const res = await authResetPassword(serverUrl, {
        email,
        code,
        new_password: newPassword,
      });
      setNotice(res.message);
      setAccountMode("login");
    } catch (err) {
      setError(formatError(err, "Password reset failed."));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (displayName.trim()) {
        await useAuthStore.getState().updateMyProfile({
          display_name: displayName.trim(),
          custom_status: customStatus.trim(),
        });
      }
      setWizardStep(5);
    } catch (err) {
      setError(formatError(err, "Failed to save profile."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="h-full w-full overflow-y-auto bg-[var(--vekko-bg-canvas)] text-[var(--vekko-text-primary)] vekko-setup flex flex-col items-center p-4 sm:p-6">
      <div className="my-auto w-full max-w-xl rounded-3xl border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-surface)] p-5 sm:p-8 shadow-[var(--vekko-shadow-lg)] space-y-6">
        {/* Stepper */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--vekko-border-subtle)] pb-4">
          <div className="flex items-center gap-2.5">
            <VekkoLogo variant="badge" className="h-9 w-9 shrink-0" />
            <div>
              <h1 className="text-sm font-semibold">Vekko</h1>
              <p className="text-xs text-[var(--vekko-text-secondary)]">
                Step {wizardStep} of 7 — {STEP_LABELS[wizardStep - 1]}
              </p>
            </div>
          </div>
          <div
            className="flex items-center gap-1"
            role="progressbar"
            aria-label="Setup progress"
            aria-valuemin={1}
            aria-valuemax={STEP_LABELS.length}
            aria-valuenow={wizardStep}
            aria-valuetext={STEP_LABELS[wizardStep - 1]}
          >
            {STEP_LABELS.map((label, idx) => {
              const num = idx + 1;
              return (
                <span
                  key={label}
                  title={label}
                  className={`h-1.5 w-5 rounded-full transition-colors ${
                    num <= wizardStep
                      ? "bg-[var(--vekko-accent)]"
                      : "bg-[var(--vekko-border-subtle)]"
                  }`}
                />
              );
            })}
          </div>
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
            className="rounded-[var(--vekko-radius-md)] border border-[var(--vekko-accent)]/40 bg-[var(--vekko-accent-subtle)] p-3 text-xs text-[var(--vekko-accent)]"
          >
            {notice}
          </div>
        )}

        <div key={wizardStep} className="vekko-animate-view">
          {wizardStep === 1 && (
            <div className="text-center">
              <div
                className="flex items-center justify-center gap-4 text-[var(--vekko-ink)]"
                aria-hidden="true"
              >
                {[false, true].map((mirror) => (
                  <div key={String(mirror)} className="contents">
                    {mirror && <VekkoLogo variant="mark" className="h-24 w-24" />}
                    <svg
                      className={mirror ? "-scale-x-100" : ""}
                      width="86"
                      height="64"
                      viewBox="0 0 86 64"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="5"
                      strokeLinecap="round"
                    >
                      <path d="M4 30v4 M15 24v16 M26 28v8 M37 17v30 M48 24v16 M59 7v50 M70 18v28 M81 26v12" />
                    </svg>
                  </div>
                ))}
              </div>
              <h2 className="mt-3 text-3xl font-bold tracking-tight">Welcome to Vekko</h2>
              <p className="mx-auto mt-3 max-w-sm text-[var(--vekko-text-secondary)] leading-relaxed">
                Chat, talk and share your screen on a server you choose. Have a server address? You
                can sign in or create an account there.
              </p>
              <div className="mx-auto mt-6 grid max-w-xs gap-2">
                <Button size="lg" variant="primary" onClick={() => setWizardStep(2)}>
                  <Server size={17} />
                  Connect to a server
                </Button>
                <Button size="lg" variant="ghost" onClick={enterPreviewMode}>
                  Explore offline preview
                </Button>
              </div>
            </div>
          )}
          {/* Step 2: Server Connection */}
          {wizardStep === 2 && (
            <form onSubmit={(e) => void handleProbeServer(e)} className="space-y-4">
              <div className="flex items-center gap-2">
                <Server className="h-4 w-4 text-[var(--vekko-accent)]" />
                <h2 className="text-base font-semibold">Connect to a Vekko Server</h2>
              </div>
              <Input
                label="Server Address"
                autoFocus
                spellCheck={false}
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="https://vekko.example.com"
                helperText="Paste the HTTPS address from your server admin. Local servers can also use HTTP on localhost."
                required
              />
              <div className="flex items-center justify-between pt-2">
                <Button
                  variant="ghost"
                  disabled={busy}
                  onClick={() => {
                    setError(null);
                    setNotice(null);
                    setWizardStep(1);
                  }}
                >
                  Back
                </Button>
                <Button type="submit" variant="primary" loading={busy} disabled={!urlInput.trim()}>
                  Connect & Verify
                </Button>
              </div>
            </form>
          )}

          {/* Step 3: Account */}
          {wizardStep === 3 && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <KeyRound className="h-4 w-4 text-[var(--vekko-accent)]" />
                  <h2 className="text-base font-semibold">
                    {serverInfo?.server_name ?? "Vekko Server"} Account
                  </h2>
                </div>
                <div className="flex gap-1.5 text-xs">
                  <Button
                    variant={accountMode === "register" ? "primary" : "ghost"}
                    size="sm"
                    onClick={() => {
                      setError(null);
                      setAccountMode("register");
                    }}
                  >
                    Create Account
                  </Button>
                  <Button
                    variant={accountMode === "login" ? "primary" : "ghost"}
                    size="sm"
                    onClick={() => {
                      setError(null);
                      setAccountMode("login");
                    }}
                  >
                    Log In
                  </Button>
                </div>
              </div>

              {accountMode === "register" && (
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
                  <div className="flex justify-between pt-2">
                    <Button variant="ghost" onClick={() => setWizardStep(2)}>
                      Change Server
                    </Button>
                    <Button type="submit" variant="primary" loading={busy}>
                      Send Verification Code
                    </Button>
                  </div>
                </form>
              )}

              {accountMode === "verify" && (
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
                      Verify Email
                    </Button>
                  </div>
                </form>
              )}

              {accountMode === "login" && (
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
                    <div className="flex items-center gap-2">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setError(null);
                          setAccountMode("forgot");
                        }}
                      >
                        Forgot Password?
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setError(null);
                          setAccountMode("verify");
                        }}
                      >
                        Verify existing code
                      </Button>
                    </div>
                    <Button type="submit" variant="primary" loading={busy}>
                      Log In
                    </Button>
                  </div>
                </form>
              )}

              {accountMode === "forgot" && (
                <form onSubmit={(e) => void handleForgotPassword(e)} className="space-y-3">
                  <Input
                    label="Account Email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                  />
                  <div className="flex justify-between pt-2">
                    <Button variant="ghost" onClick={() => setAccountMode("login")}>
                      Back to Login
                    </Button>
                    <Button type="submit" variant="primary" loading={busy}>
                      Send Reset Code
                    </Button>
                  </div>
                </form>
              )}

              {accountMode === "reset" && (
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
            </div>
          )}

          {/* Step 4: Profile Setup */}
          {wizardStep === 4 && (
            <form onSubmit={(e) => void handleSaveProfile(e)} className="space-y-4">
              <div className="flex items-center gap-2">
                <UserCheck className="h-4 w-4 text-[var(--vekko-accent)]" />
                <h2 className="text-base font-semibold">Profile Setup</h2>
              </div>
              <Input
                label="Display Name"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Alex Mercer"
                required
              />
              <Input
                label="Custom Status (Optional)"
                value={customStatus}
                onChange={(e) => setCustomStatus(e.target.value)}
                placeholder="Self-hosting on Vekko"
              />
              <div className="flex justify-end pt-2">
                <Button type="submit" variant="primary" loading={busy}>
                  Save & Continue
                </Button>
              </div>
            </form>
          )}

          {/* Step 5: Permissions */}
          {wizardStep === 5 && (
            <div className="space-y-4">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-[var(--vekko-accent)]" />
                <h2 className="text-base font-semibold">Privacy & System Permissions</h2>
              </div>
              <p className="text-xs text-[var(--vekko-text-secondary)]">
                Vekko requests OS permissions only when you use each feature:
              </p>
              <div className="grid sm:grid-cols-2 gap-2.5 text-xs">
                <div className="rounded-[var(--vekko-radius-md)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-elevated)] p-3 flex items-center gap-2.5">
                  <Mic className="h-4 w-4 text-[var(--vekko-accent)] shrink-0" />
                  <span>Microphone — requested when joining voice</span>
                </div>
                <div className="rounded-[var(--vekko-radius-md)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-elevated)] p-3 flex items-center gap-2.5">
                  <Camera className="h-4 w-4 text-[var(--vekko-accent)] shrink-0" />
                  <span>Camera — requested when toggling video</span>
                </div>
                <div className="rounded-[var(--vekko-radius-md)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-elevated)] p-3 flex items-center gap-2.5">
                  <MonitorUp className="h-4 w-4 text-[var(--vekko-accent)] shrink-0" />
                  <span>Screen Capture — requested when sharing</span>
                </div>
                <div className="rounded-[var(--vekko-radius-md)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-elevated)] p-3 flex items-center gap-2.5">
                  <Bell className="h-4 w-4 text-[var(--vekko-accent)] shrink-0" />
                  <span>Notifications — configurable in Settings</span>
                </div>
              </div>
              <div className="flex justify-between pt-2">
                <Button variant="ghost" onClick={() => setWizardStep(4)}>
                  Back
                </Button>
                <Button variant="primary" onClick={() => setWizardStep(6)}>
                  Continue
                </Button>
              </div>
            </div>
          )}

          {/* Step 6: Audio Setup */}
          {wizardStep === 6 && (
            <div className="space-y-4">
              <div className="flex items-center gap-2">
                <Volume2 className="h-4 w-4 text-[var(--vekko-accent)]" />
                <h2 className="text-base font-semibold">Audio Setup</h2>
              </div>
              <p className="text-xs text-[var(--vekko-text-secondary)]">
                Vekko targets a Native Rust Media Engine (AEC3, noise suppression, Push-to-Talk)
                activating in Phase 8. Default system input/output devices will be used
                automatically.
              </p>
              <div className="flex justify-between pt-2">
                <Button variant="ghost" onClick={() => setWizardStep(5)}>
                  Back
                </Button>
                <Button variant="primary" onClick={() => setWizardStep(7)}>
                  Continue
                </Button>
              </div>
            </div>
          )}

          {/* Step 7: Completion */}
          {wizardStep === 7 && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-[var(--vekko-success)]">
                <CheckCircle2 className="h-5 w-5" />
                <h2 className="text-base font-semibold text-[var(--vekko-text-primary)]">
                  You are ready to use Vekko
                </h2>
              </div>
              <div className="rounded-[var(--vekko-radius-md)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-elevated)] p-3.5 text-xs space-y-1">
                <p>
                  <span className="text-[var(--vekko-text-muted)]">Server:</span> {serverUrl}
                </p>
                <p>
                  <span className="text-[var(--vekko-text-muted)]">Account:</span>{" "}
                  {user ? `${user.display_name} (@${user.username})` : "Configured"}
                </p>
              </div>
              <div className="flex justify-end pt-2">
                <Button variant="primary" onClick={() => void completeWizard()}>
                  Launch Vekko
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
