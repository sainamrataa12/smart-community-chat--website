// src/pages/Home.js
import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { auth } from "../firebase";
import { onAuthStateChanged, signOut } from "firebase/auth";
import AuthForm from "../components/AuthForm";
import "./Home.css";

const Home = () => {
  const navigate = useNavigate();
  const [showAuth, setShowAuth] = useState(false);
  const [user, setUser] = useState(null);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
    });
    return () => unsubscribe();
  }, []);

  const handleLogout = async () => {
    try {
      await signOut(auth);
      setUser(null);
    } catch (err) {
      console.error("Logout failed:", err);
    }
  };

  return (
    <div className="home-wrapper">
      <nav className="home-navbar">
        <div className="home-logo">SmartChat</div>
        <div className="home-nav-actions">
          {user ? (
            <>
              <span className="home-user-email">{user.email}</span>
              <button className="home-nav-btn" onClick={() => navigate("/chat")}>
                Go to Chat
              </button>
              <button className="home-nav-btn logout" onClick={handleLogout}>
                Logout
              </button>
            </>
          ) : (
            <>
              <button className="home-nav-btn" onClick={() => setShowAuth(true)}>
                Login / Register
              </button>
              <button className="home-nav-btn" onClick={() => navigate("/chat")}>
                Launch Chat
              </button>
            </>
          )}
        </div>
      </nav>

      <header className="home-hero">
        <div className="home-hero-content">
          <h1 className="home-title">Connect. Collaborate. Communicate.</h1>
          <p className="home-subtitle">
            Smart Community Chat helps neighborhoods and teams stay informed and connected in a safe, moderated environment.
          </p>
          <button className="home-btn" onClick={() => navigate("/chat")}>
            Enter Community Chat
          </button>
        </div>
      </header>

      <section className="home-features">
        <div className="feature-card">
          <h3>🤖 Auto Responses</h3>
          <p>Frequently asked questions are answered instantly with smart auto-reply AI.</p>
        </div>
        <div className="feature-card">
          <h3>🛡️ Toxic Message Filter</h3>
          <p>All messages pass through a toxicity filter to ensure a respectful environment.</p>
        </div>
        <div className="feature-card">
          <h3>📌 Highlights & Announcements</h3>
          <p>Important messages are automatically highlighted to catch everyone’s attention.</p>
        </div>
      </section>

      <footer className="home-footer">
        &copy; {new Date().getFullYear()} Smart Community Chat • Built for connected living.
      </footer>

      {showAuth && (
        <div className="auth-modal">
          <div className="auth-modal-backdrop" onClick={() => setShowAuth(false)}></div>
          <div className="auth-modal-content">
            <AuthForm onAuth={() => navigate("/chat")} />
          </div>
        </div>
      )}
    </div>
  );
};

export default Home;
