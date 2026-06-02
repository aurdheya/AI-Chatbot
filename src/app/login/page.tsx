"use client";

import { signIn } from "next-auth/react";
import { BrainCircuit, CalendarCheck, MessageCircle, Shield } from "lucide-react";

export default function LoginPage() {
  return (
    <div className="login-page">
      {/* Animated background */}
      <div className="login-bg">
        <div className="login-bg-gradient-1" />
        <div className="login-bg-gradient-2" />
        <div className="login-bg-gradient-3" />
      </div>

      <div className="login-card">
        {/* Logo */}
        <div className="login-logo">
          <div className="login-logo-icon">
            <BrainCircuit className="login-logo-main" size={34} />
            <MessageCircle className="login-logo-badge login-logo-badge-chat" size={18} />
            <CalendarCheck className="login-logo-badge login-logo-badge-plan" size={17} />
          </div>
          <h1 className="login-title">AI Planner Chat</h1>
        </div>

        {/* Description */}
        <p className="login-description">
          Chat with an AI planning assistant for focused QA workflows.
        </p>

        {/* Login Button */}
        <button
          onClick={() =>
            signIn(
              "azure-ad",
              { callbackUrl: "/" },
              { prompt: "login" }
            )
          }
          className="login-btn"
          id="login-button"
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            width="20"
            height="20"
            viewBox="0 0 23 23"
          >
            <path fill="#f35325" d="M1 1h10v10H1z" />
            <path fill="#81bc06" d="M12 1h10v10H12z" />
            <path fill="#05a6f0" d="M1 12h10v10H1z" />
            <path fill="#ffba08" d="M12 12h10v10H12z" />
          </svg>
          <span>Sign in with Microsoft</span>
        </button>

        {/* Security note */}
        <div className="login-security">
          <Shield size={14} />
          <span>Secured with Microsoft Azure AD</span>
        </div>
      </div>
    </div>
  );
}
