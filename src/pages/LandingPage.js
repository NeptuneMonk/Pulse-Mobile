import React, { useEffect } from 'react';
import { FiGithub, FiLink, FiLock, FiPhone, FiPlay, FiZap } from 'react-icons/fi';
import PulseLogo, { PulseWordmark } from '../components/PulseLogo';
import { APP_DESCRIPTION, APP_NAME, GITHUB_URL } from '../config/brand';
import '../landing.css';

const FEATURES = [
  {
    icon: FiLink,
    title: 'Blockchain Signaling',
    body: 'Call setup via Elektron transactions',
  },
  {
    icon: FiLock,
    title: 'End-to-End Encrypted',
    body: 'Your call, your keys, your privacy',
  },
  {
    icon: FiZap,
    title: 'Direct & Decentralized',
    body: 'Media goes peer-to-peer with WebRTC',
  },
  {
    icon: 'logo',
    title: 'Simple & Minimal',
    body: 'A clean, fast phone experience',
  },
];

const STEPS = [
  {
    n: '01',
    title: 'Share a Pulse ID',
    body: 'Each phone keeps its own signaling key in this browser. You add someone by pasting or scanning their Pulse ID.',
  },
  {
    n: '02',
    title: 'Ring on Elektron',
    body: 'Starting a call writes a short encrypted setup message to the Elektron mempool. The other phone sees it and answers.',
  },
  {
    n: '03',
    title: 'Talk over WebRTC',
    body: 'Once the two browsers connect, voice and video travel directly between them. The chain is out of the path.',
  },
];

function FeatureIcon({ icon, size }) {
  if (icon === 'logo') return <PulseLogo size={size} title="" />;
  const Icon = icon;
  return <Icon size={size} />;
}

export default function LandingPage({ onOpenApp }) {
  useEffect(() => {
    const syncScroll = () => {
      const hash = (window.location.hash || '').replace(/^#/, '');
      if (!hash || hash === 'about') {
        window.scrollTo(0, 0);
        return;
      }
      if (hash === 'features' || hash === 'how-it-works' || hash === 'get-started') {
        const node = document.getElementById(hash);
        if (node) node.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    };
    syncScroll();
    window.addEventListener('hashchange', syncScroll);
    return () => window.removeEventListener('hashchange', syncScroll);
  }, []);

  const goApp = (event) => {
    if (event) event.preventDefault();
    onOpenApp();
  };

  return (
    <div className="landing" data-testid="landing-page">
      <div className="landing-waves" aria-hidden="true" />
      <header className="landing-nav">
        <a className="landing-brand" href="#about" aria-label={`${APP_NAME} home`}>
          <PulseWordmark />
        </a>
        <nav className="landing-links" aria-label="Landing">
          <a href="#about">Home</a>
          <a href="#features">Features</a>
          <a href="#how-it-works">How It Works</a>
          <a href="#app" onClick={goApp}>Get Started</a>
        </nav>
        <a className="landing-github" href={GITHUB_URL} target="_blank" rel="noreferrer">
          <FiGithub size={16} aria-hidden="true" />
          View on GitHub
        </a>
      </header>

      <main>
        <section className="landing-hero">
          <div className="landing-hero-copy">
            <h1>
              Encrypted Calls.
              <span>On-Chain Signals.</span>
            </h1>
            <p className="landing-lede">{APP_DESCRIPTION}</p>
            <div className="landing-ctas">
              <a className="landing-btn primary" href="#app" onClick={goApp} data-testid="try-pulse-mobile">
                <FiPhone size={16} aria-hidden="true" />
                Try Pulse Mobile
              </a>
              <a className="landing-btn ghost" href="#how-it-works">
                <FiPlay size={16} aria-hidden="true" />
                How It Works
              </a>
            </div>
          </div>

          <div className="landing-phone-wrap" aria-hidden="true">
            <div className="landing-phone">
              <div className="landing-phone-notch" />
              <div className="landing-phone-screen">
                <div className="landing-phone-status">
                  <span>Pulse</span>
                  <span>10:34</span>
                </div>
                <div className="landing-phone-call">
                  <div className="landing-phone-avatar">P</div>
                  <p className="landing-phone-name">Encrypted call</p>
                  <p className="landing-phone-live">WebRTC connected</p>
                </div>
                <div className="landing-phone-controls">
                  <span />
                  <span />
                  <span />
                  <span className="hang" />
                </div>
              </div>
            </div>
          </div>

          <aside className="landing-hero-features" aria-label="Highlights">
            {FEATURES.map((feature) => (
              <article key={feature.title} className="landing-mini-card">
                <span className="landing-mini-icon">
                  <FeatureIcon icon={feature.icon} size={18} />
                </span>
                <div>
                  <h2>{feature.title}</h2>
                  <p>{feature.body}</p>
                </div>
              </article>
            ))}
          </aside>
        </section>

        <section className="landing-section" id="features">
          <p className="landing-kicker">Features</p>
          <h2>A phone that stays out of the way</h2>
          <div className="landing-feature-grid">
            {FEATURES.map((feature) => (
              <article key={feature.title} className="landing-feature-card">
                <span className="landing-mini-icon">
                  <FeatureIcon icon={feature.icon} size={20} />
                </span>
                <h3>{feature.title}</h3>
                <p>{feature.body}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="landing-section" id="how-it-works">
          <p className="landing-kicker">How It Works</p>
          <h2>Three steps from ID to a live call</h2>
          <ol className="landing-steps">
            {STEPS.map((step) => (
              <li key={step.n}>
                <span>{step.n}</span>
                <h3>{step.title}</h3>
                <p>{step.body}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="landing-section landing-start" id="get-started">
          <p className="landing-kicker">Get Started</p>
          <h2>Open the phone in this browser</h2>
          <p>
            Pulse Mobile runs here. There is no account server. Your signaling key stays on this device.
          </p>
          <a className="landing-btn primary" href="#app" onClick={goApp}>
            <FiPhone size={16} aria-hidden="true" />
            Try Pulse Mobile
          </a>
        </section>
      </main>

      <footer className="landing-footer">
        <PulseWordmark compact />
        <p>Encrypted peer-to-peer calls. Signaling on Elektron. Media on WebRTC.</p>
        <div className="landing-footer-links">
          <a href="#about">About</a>
          <a href="#app" onClick={goApp}>Open the phone</a>
          <a href={GITHUB_URL} target="_blank" rel="noreferrer">GitHub</a>
        </div>
      </footer>
    </div>
  );
}
