const CHANNELS = {
  general: {
    title: "# general",
    badge: "P2P · Native Rust",
    messages: [
      { author: "Alice", time: "22:14", text: "Server is up on PostgreSQL 17 and Caddy TLS." },
      { author: "JustyPixels", time: "22:15", text: "Voice latency is ~18ms on the native Rust P2P engine." },
    ],
  },
  releases: {
    title: "# releases",
    badge: "v0.4.1 · Signed Checksums",
    messages: [
      {
        author: "Vox Bot",
        time: "22:00",
        text: "Vox v0.4.1 fixes codeblock parsing, accent color presets, sliding tab alignment, server folder sizing, and fixed Settings dimensions.",
      },
      { author: "Bob", time: "22:03", text: "Verified SHA-256 and switched routing to Prefer SFU." },
    ],
  },
  lounge: {
    title: "Lounge SFU",
    badge: "LiveKit SFU · Simulcast",
    messages: [
      { author: "Carol", time: "22:18", text: "Sharing 1080p60 screen with system audio." },
      { author: "Alice", time: "22:19", text: "Active speaker ring and per-user volume sliders work cleanly." },
    ],
  },
};

const ROUTING_SCENARIOS = {
  p2p: {
    mid: "Direct DTLS-SRTP<br /><span>Coturn ICE / TURN</span>",
    title: "Direct P2P via Native Rust Media Engine",
    desc: "1:1 and 2–3 person voice calls negotiate ICE/DTLS/SRTP directly through webrtc-rs and cpal with ephemeral HMAC-SHA1 Coturn fallback, keeping latency low without touching an SFU.",
    tags: ["cpal WASAPI / ALSA / CoreAudio", "Coturn Relay-Only Optional", "Zero SFU Hop"],
  },
  screenshare: {
    mid: "LiveKit SFU<br /><span>Auto-Upgraded Session</span>",
    title: "3-party screen share upgrade",
    desc: "When a 3-participant P2P call starts screen sharing, Vox Server issues scoped LiveKit room tokens so every peer transitions to adaptive simulcast video.",
    tags: ["CallUpgradeToSfu Gateway Event", "1080p60 + System Audio", "Adaptive Simulcast"],
  },
  sfu: {
    mid: "LiveKit SFU<br /><span>Single-Node Media Server</span>",
    title: "Community Voice Channels & Hide-IP Calls",
    desc: "Community voice channels, 4+ calls, and Prefer SFU calls route through your self-hosted LiveKit server with USE_CAMERA and SHARE_SCREEN RBAC enforcement.",
    tags: ["canPublishSources RBAC", "Hides Peer IP Addresses", "Active Speaker Detection"],
  },
};

const TERMINAL_SNIPPETS = {
  linux: `git clone https://github.com/JustyPixels/Vox-Server.git
cd Vox-Server/infrastructure/docker
chmod +x setup.sh && ./setup.sh
# Interactive modes: 1) 80/443  2) Custom Port+DNS-01  3) Cloudflare Tunnel  4) Tailscale  5) Local+Mailpit`,
  winps: `git clone https://github.com/JustyPixels/Vox-Server.git
cd Vox-Server\\infrastructure\\docker
.\\setup.ps1
# Or non-interactive local test with Mailpit inbox:
.\\setup.ps1 -Mode 5`,
  wincmd: `git clone https://github.com/JustyPixels/Vox-Server.git
cd Vox-Server\\infrastructure\\docker
setup.cmd`,
  ports: `# Open on your VPS / router firewall (varies by chosen mode)
80, 443/tcp        # Mode 1: Caddy ACME TLS + HTTPS API + WSS (/ws/v1 & /livekit)
8443/tcp           # Mode 2: Custom HTTPS port + DNS-01 (when ISP blocks 80/443)
3478/tcp+udp       # Coturn STUN / TURN
7881/tcp, 7882/udp # LiveKit WebRTC SFU media
50000-52000/udp    # Coturn dynamic relay ports`,
  verify: `# PowerShell (Windows) - Verify SHA-256 against SHA256SUMS.txt
Get-FileHash .\\Vox_0.4.1_x64-setup.exe -Algorithm SHA256
Get-FileHash .\\Vox_0.4.1_x64-portable.zip -Algorithm SHA256`,
};

let activeChannel = "general";
const msgContainer = document.getElementById("mock-messages");
const chTitle = document.getElementById("mock-ch-title");
const badge = document.getElementById("mock-topology-badge");
const composer = document.getElementById("mock-composer");
const input = document.getElementById("mock-input");
const muteBtn = document.getElementById("mock-mute-btn");

function renderChannel(key) {
  activeChannel = key;
  const ch = CHANNELS[key];
  if (!ch || !msgContainer || !chTitle || !badge) return;
  chTitle.textContent = ch.title;
  badge.textContent = ch.badge;
  msgContainer.innerHTML = "";
  for (const m of ch.messages) {
    const item = document.createElement("div");
    item.className = "mock-msg";
    const head = document.createElement("div");
    head.className = "mock-msg-head";
    const author = document.createElement("strong");
    author.textContent = m.author;
    const time = document.createElement("span");
    time.textContent = m.time;
    head.append(author, time);
    const body = document.createElement("p");
    body.textContent = m.text;
    item.append(head, body);
    msgContainer.appendChild(item);
  }
  msgContainer.scrollTop = msgContainer.scrollHeight;
}

document.querySelectorAll(".ch-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".ch-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    renderChannel(btn.dataset.channel || "general");
  });
});

if (composer && input) {
  composer.addEventListener("submit", (e) => {
    e.preventDefault();
    const val = input.value.trim();
    if (!val) return;
    CHANNELS[activeChannel].messages.push({
      author: "You",
      time: "now",
      text: val,
    });
    input.value = "";
    renderChannel(activeChannel);
  });
}

if (muteBtn) {
  muteBtn.addEventListener("click", () => {
    const muted = muteBtn.classList.toggle("muted");
    muteBtn.textContent = muted ? "Muted" : "Mic";
  });
}

renderChannel("general");

const nodeMid = document.getElementById("node-mid");
const routeTitle = document.getElementById("route-title");
const routeDesc = document.getElementById("route-desc");
const routeTags = document.getElementById("route-tags");

document.querySelectorAll(".route-tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    document.querySelectorAll(".route-tab").forEach((t) => t.classList.remove("active"));
    tab.classList.add("active");
    const sc = ROUTING_SCENARIOS[tab.dataset.route || "p2p"];
    if (!sc || !nodeMid || !routeTitle || !routeDesc || !routeTags) return;
    nodeMid.innerHTML = sc.mid;
    routeTitle.textContent = sc.title;
    routeDesc.textContent = sc.desc;
    routeTags.innerHTML = "";
    for (const t of sc.tags) {
      const span = document.createElement("span");
      span.textContent = t;
      routeTags.appendChild(span);
    }
  });
});

let activeTerm = "linux";
const terminalCode = document.getElementById("terminal-code");
const copyBtn = document.getElementById("copy-term-btn");

function renderTerminal(key) {
  activeTerm = key;
  if (terminalCode) {
    terminalCode.textContent = TERMINAL_SNIPPETS[key] || "";
  }
}

document.querySelectorAll(".term-tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    document.querySelectorAll(".term-tab").forEach((t) => t.classList.remove("active"));
    tab.classList.add("active");
    renderTerminal(tab.dataset.term || "linux");
  });
});

if (copyBtn) {
  copyBtn.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(TERMINAL_SNIPPETS[activeTerm]);
      copyBtn.textContent = "Copied";
      setTimeout(() => {
        copyBtn.textContent = "Copy";
      }, 1500);
    } catch {
      copyBtn.textContent = "Copy failed";
    }
  });
}

renderTerminal("linux");

/* Precision Vertical Scroll Ruler + Dynamic Section Reveals */
(() => {
  const ruler = document.getElementById("scroll-ruler");
  const ticksEl = document.getElementById("ruler-ticks");
  const sectionsEl = document.getElementById("ruler-sections");
  const viewportEl = document.getElementById("ruler-viewport");
  const pctEl = document.getElementById("ruler-pct");
  const cursorEl = document.getElementById("ruler-cursor");

  const sectionAnchors = [
    { id: "top" },
    { id: "routing" },
    { id: "self-host" },
    { id: "security" },
    { id: "download" },
    { id: "support" },
  ];

  const reducedMotion =
    typeof window !== "undefined" &&
    window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  if (ticksEl) {
    for (let i = 0; i <= 100; i += 1) {
      const topPct = `${i}%`;
      const tick = document.createElement("div");
      const isMajor = i % 5 === 0;
      tick.className = `ruler-tick ${isMajor ? "major" : "minor"}`;
      tick.style.top = topPct;
      ticksEl.appendChild(tick);

      if (isMajor && i < 100) {
        const num = document.createElement("span");
        num.className = "ruler-num";
        num.style.top = topPct;
        num.textContent = String(i);
        ticksEl.appendChild(num);
      }
    }
  }

  const sectionButtons = [];
  if (sectionsEl) {
    for (const sec of sectionAnchors) {
      const target = document.getElementById(sec.id);
      const wordEl = document.querySelector(`[data-ruler-word="${sec.id}"]`);
      if (!target || !wordEl) continue;
      const text = wordEl.textContent?.trim() || sec.id;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "ruler-sec-btn";
      btn.textContent = text;
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        target.scrollIntoView({ behavior: "smooth" });
      });
      sectionsEl.appendChild(btn);
      sectionButtons.push({
        btn,
        target,
        wordEl,
        text,
        docked: false,
        activeAnim: null,
        activeFlyer: null,
      });
    }
  }

  const flyWord = (item, reverse, onComplete) => {
    if (item.activeAnim) {
      item.activeAnim.cancel();
      item.activeAnim = null;
    }
    if (item.activeFlyer) {
      item.activeFlyer.remove();
      item.activeFlyer = null;
    }

    if (reducedMotion || window.innerWidth < 960 || typeof Element.prototype.animate !== "function") {
      onComplete();
      return;
    }

    const fromRect = item.wordEl.getBoundingClientRect();
    const toRect = item.btn.getBoundingClientRect();

    const startX = reverse ? toRect.left : fromRect.left;
    const startY = reverse ? toRect.top : Math.max(8, fromRect.top);
    const endX = reverse ? fromRect.left : toRect.left;
    const endY = reverse ? Math.max(8, fromRect.top) : toRect.top;

    // Gentle upward arc halfway between the real word and the ruler
    const midX = (startX + endX) * 0.5;
    const midY = Math.min(startY, endY) - 28;

    const flyer = document.createElement("span");
    flyer.className = "ruler-flyer";
    flyer.textContent = item.text;
    document.body.appendChild(flyer);
    item.activeFlyer = flyer;

    const anim = flyer.animate(
      [
        {
          transform: `translate3d(${Math.round(startX)}px, ${Math.round(startY)}px, 0) scale(${reverse ? 0.85 : 1.1})`,
          opacity: reverse ? 1 : 0.95,
        },
        {
          transform: `translate3d(${Math.round(midX)}px, ${Math.round(midY)}px, 0) scale(1.04) rotate(${reverse ? "3deg" : "-3deg"})`,
          opacity: 1,
          offset: 0.48,
        },
        {
          transform: `translate3d(${Math.round(endX)}px, ${Math.round(endY)}px, 0) scale(${reverse ? 1.05 : 0.86})`,
          opacity: reverse ? 0.85 : 1,
        },
      ],
      {
        duration: 520,
        easing: "cubic-bezier(0.22, 1, 0.36, 1)",
        fill: "forwards",
      },
    );

    item.activeAnim = anim;
    anim.onfinish = () => {
      flyer.remove();
      if (item.activeFlyer === flyer) item.activeFlyer = null;
      if (item.activeAnim === anim) item.activeAnim = null;
      onComplete();
    };
    anim.oncancel = () => {
      flyer.remove();
      if (item.activeFlyer === flyer) item.activeFlyer = null;
      if (item.activeAnim === anim) item.activeAnim = null;
    };
  };

  const layoutSectionMarkers = () => {
    const docHeight = Math.max(document.documentElement.scrollHeight, window.innerHeight);
    for (const item of sectionButtons) {
      const top = item.target.getBoundingClientRect().top + window.scrollY;
      const pct = Math.min(97, Math.max(3, (top / docHeight) * 100));
      item.btn.style.top = `${pct}%`;
    }
  };

  let initialized = false;
  const updateRuler = () => {
    if (!ruler || !viewportEl || !pctEl || !cursorEl) return;
    const scrollHeight = document.documentElement.scrollHeight;
    const winHeight = window.innerHeight;
    const maxScroll = Math.max(1, scrollHeight - winHeight);
    const progress = Math.min(1, Math.max(0, window.scrollY / maxScroll));
    const trackH = ruler.clientHeight;

    const vpRatio = Math.min(1, winHeight / Math.max(1, scrollHeight));
    const vpHeight = Math.max(44, Math.round(trackH * vpRatio));
    const vpTop = Math.round(progress * Math.max(0, trackH - vpHeight));

    viewportEl.style.top = `${vpTop}px`;
    viewportEl.style.height = `${vpHeight}px`;

    const cursorY = Math.round(progress * Math.max(0, trackH - 2));
    cursorEl.style.top = `${cursorY}px`;

    const pctInt = Math.round(progress * 100);
    pctEl.textContent = `${String(pctInt).padStart(3, "0")}%`;
    ruler.setAttribute("aria-valuenow", String(pctInt));

    let activeIndex = 0;
    const probe = window.scrollY + winHeight * 0.35;
    sectionButtons.forEach((item, idx) => {
      const top = item.target.getBoundingClientRect().top + window.scrollY;
      if (top <= probe) activeIndex = idx;
    });

    sectionButtons.forEach((item, idx) => {
      item.btn.classList.toggle("active", idx === activeIndex);
      const rect = item.wordEl.getBoundingClientRect();
      // Hysteresis around the upper viewport exit zone so words fly before leaving the screen
      const shouldDock = item.docked ? rect.top <= 180 : rect.top < 150;

      if (!initialized) {
        item.docked = shouldDock;
        item.btn.classList.toggle("docked", shouldDock);
        item.wordEl.classList.toggle("departed", shouldDock);
        return;
      }

      if (shouldDock !== item.docked) {
        item.docked = shouldDock;
        if (shouldDock) {
          item.wordEl.classList.add("departed");
          flyWord(item, false, () => {
            if (item.docked) {
              item.btn.classList.add("docked", "landed");
              window.setTimeout(() => item.btn.classList.remove("landed"), 380);
            }
          });
        } else {
          item.btn.classList.remove("docked", "landed");
          flyWord(item, true, () => {
            if (!item.docked) {
              item.wordEl.classList.remove("departed");
            }
          });
        }
      }
    });
    initialized = true;
  };

  if (ruler) {
    let dragging = false;
    const scrubToClientY = (clientY) => {
      const rect = ruler.getBoundingClientRect();
      const ratio = Math.min(1, Math.max(0, (clientY - rect.top) / Math.max(1, rect.height)));
      const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      window.scrollTo({ top: ratio * maxScroll, behavior: "auto" });
    };

    ruler.addEventListener("pointerdown", (e) => {
      dragging = true;
      ruler.setPointerCapture(e.pointerId);
      scrubToClientY(e.clientY);
    });
    ruler.addEventListener("pointermove", (e) => {
      if (dragging) scrubToClientY(e.clientY);
    });
    ruler.addEventListener("pointerup", (e) => {
      if (dragging) {
        dragging = false;
        ruler.releasePointerCapture(e.pointerId);
      }
    });
    ruler.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown" || e.key === "PageDown") {
        e.preventDefault();
        window.scrollBy({ top: window.innerHeight * 0.25, behavior: "smooth" });
      } else if (e.key === "ArrowUp" || e.key === "PageUp") {
        e.preventDefault();
        window.scrollBy({ top: -window.innerHeight * 0.25, behavior: "smooth" });
      }
    });
  }

  window.addEventListener("scroll", updateRuler, { passive: true });
  window.addEventListener("resize", () => {
    layoutSectionMarkers();
    updateRuler();
  });
  layoutSectionMarkers();
  updateRuler();

  const revealTargets = document.querySelectorAll("main > section");
  if ("IntersectionObserver" in window) {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            observer.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.08 },
    );
    revealTargets.forEach((el, idx) => {
      if (idx > 0) {
        el.classList.add("section-reveal");
        observer.observe(el);
      }
    });
  }
})();
