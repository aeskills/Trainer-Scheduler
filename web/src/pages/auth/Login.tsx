import React, { useState, useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Mail, Lock, ArrowRight, Eye, EyeOff } from "lucide-react";
import { Button } from "../../components/ui/Button";
import { Input } from "../../components/ui/Input";
import { loginTrainerWithPassword } from "../../services/authApi";
import { useAuth } from "../../hooks/useAuth";

export const Login: React.FC = () => {
  const navigate = useNavigate();
  const { firebaseUser, role, isApproved } = useAuth();

  const [email, setEmail] = useState<string>("");
  const [password, setPassword] = useState<string>("");
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // If already signed in, redirect
  useEffect(() => {
    if (firebaseUser) {
      if (role === "admin") {
        navigate("/admin", { replace: true });
      } else if (isApproved) {
        navigate("/", { replace: true });
      } else {
        navigate("/pending", { replace: true });
      }
    }
  }, [firebaseUser, role, isApproved, navigate]);

  const handlePasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = email.trim();
    const cleanPass = password.trim();
    if (!cleanEmail || !cleanPass) return;

    setError(null);
    setLoading(true);

    try {
      const res = await loginTrainerWithPassword(cleanEmail, cleanPass);
      if (res.status === "ok") {
        navigate("/", { replace: true });
      }
    } catch (err: any) {
      setError(err.message || "Invalid credentials. Please verify your Email/ID and Password.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col justify-center items-center p-4 bg-slate-50/70 dark:bg-[#090714]">
      <div className="w-full max-w-md">
        {/* Header Branding */}
        <div className="flex flex-col items-center text-center mb-6">
          <div className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-violet-600 to-indigo-600 flex items-center justify-center text-white font-extrabold text-2xl shadow-xl shadow-violet-500/30 mb-3">
            T
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            TrainerPlan
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Field Trainer Scheduler & School Visit Tracker
          </p>
        </div>

        {/* Card */}
        <div className="rounded-3xl border border-slate-200/90 dark:border-slate-800/90 bg-white dark:bg-slate-900 p-6 sm:p-8 shadow-xl shadow-slate-200/50 dark:shadow-none">
          <div className="mb-6">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              Trainer Sign In
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Enter the Email / Trainer ID and Password provided by your administrator.
            </p>
          </div>

          {error && (
            <div className="mb-5 p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs text-rose-600 dark:text-rose-400 font-medium animate-fadeIn">
              {error}
            </div>
          )}

          <form onSubmit={handlePasswordLogin} className="flex flex-col gap-4">
            <Input
              id="trainer-email"
              label="Trainer Email or ID"
              type="text"
              required
              autoFocus
              placeholder="e.g. name@gmail.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              icon={<Mail className="w-4 h-4 text-slate-400" />}
            />

            <div className="relative">
              <Input
                id="trainer-password"
                label="Password"
                type={showPassword ? "text" : "password"}
                required
                placeholder="Enter your password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                icon={<Lock className="w-4 h-4 text-slate-400" />}
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                tabIndex={-1}
                className="absolute right-3 top-[34px] text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1"
                title={showPassword ? "Hide password" : "Show password"}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>

            <Button
              type="submit"
              size="lg"
              loading={loading}
              className="mt-2 w-full bg-violet-600 hover:bg-violet-700 text-white font-semibold shadow-md shadow-violet-600/30"
              icon={<ArrowRight className="w-4 h-4" />}
            >
              Sign In
            </Button>
          </form>

          {/* Quick Demo Test Accounts */}
          <div className="mt-6 p-3.5 rounded-xl bg-violet-50 dark:bg-violet-950/40 border border-violet-200 dark:border-violet-900/60 text-xs text-slate-700 dark:text-slate-300">
            <p className="font-semibold text-violet-900 dark:text-violet-300 mb-2 flex items-center justify-between">
              <span>Quick Test Accounts</span>
              <span className="text-[10px] text-violet-600 dark:text-violet-400 font-normal">Click to auto-fill</span>
            </p>
            <div className="grid grid-cols-3 gap-1.5 mb-2.5">
              <button
                type="button"
                onClick={() => {
                  setEmail("anirudh@gmail.com");
                  setPassword("anirudh123");
                  setError(null);
                }}
                className="px-2 py-1.5 text-center rounded-lg bg-white dark:bg-slate-800 border border-violet-200 dark:border-violet-800 hover:border-violet-500 font-medium text-[11px] transition shadow-xs cursor-pointer"
              >
                Anirudh (UP)
              </button>
              <button
                type="button"
                onClick={() => {
                  setEmail("sachin@gmail.com");
                  setPassword("sachin123");
                  setError(null);
                }}
                className="px-2 py-1.5 text-center rounded-lg bg-white dark:bg-slate-800 border border-violet-200 dark:border-violet-800 hover:border-violet-500 font-medium text-[11px] transition shadow-xs cursor-pointer"
              >
                Sachin (Delhi)
              </button>
              <button
                type="button"
                onClick={() => {
                  setEmail("ritika@gmail.com");
                  setPassword("ritika123");
                  setError(null);
                }}
                className="px-2 py-1.5 text-center rounded-lg bg-white dark:bg-slate-800 border border-violet-200 dark:border-violet-800 hover:border-violet-500 font-medium text-[11px] transition shadow-xs cursor-pointer"
              >
                Ritika (UK)
              </button>
            </div>
            <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 pt-1 border-t border-violet-100 dark:border-violet-900/40">
              <span>Default password: <code className="bg-violet-100/70 dark:bg-slate-800 px-1 py-0.5 rounded text-violet-700 dark:text-violet-300 font-mono">trainer123</code></span>
              <Link to="/admin/login" className="text-violet-600 dark:text-violet-400 hover:underline font-semibold">Admin Login &rarr;</Link>
            </div>
          </div>

          <div className="mt-5 pt-4 border-t border-slate-100 dark:border-slate-800 text-center text-xs text-slate-400 dark:text-slate-500">
            <span>Login ID and password are issued and managed by your administrator.</span>
          </div>
        </div>
      </div>
    </div>
  );
};
