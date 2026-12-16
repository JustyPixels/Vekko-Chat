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
    badge: "v0.4.4 · Signed Checksums",
    messages: [
      {
        author: "Vox Bot",
        time: "22:00",
        text: "Vox v0.4.4 adds seamless session token renewal, clickable Windows notifications, synced server/voice avatars, and fullscreen video fixes.",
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
Get-FileHash .\\Vox_0.4.4_x64-setup.exe -Algorithm SHA256
Get-FileHash .\\Vox_0.4.4_x64-portable.zip -Algorithm SHA256`,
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
    { id: "top", label: "VOX", isTop: true },
    { id: "routing", label: "HYBRID VOICE", isTop: false },
    { id: "self-host", label: "SELF-HOST", isTop: false },
    { id: "security", label: "SECURITY", isTop: false },
    { id: "download", label: "DOWNLOAD", isTop: false },
  ];

  const reducedMotion =
    typeof window !== "undefined" &&
    window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const clamp01 = (v) => Math.min(1, Math.max(0, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

  const getDocumentTop = (el) => {
    let top = 0;
    let cur = el;
    while (cur instanceof HTMLElement) {
      top += cur.offsetTop;
      cur = cur.offsetParent;
    }
    return top;
  };

  const getSectionScrollTop = (target, isTop) => {
    if (isTop) return 0;
    const topbar = document.querySelector(".topbar");
    const topbarH = topbar ? topbar.getBoundingClientRect().height : 64;
    const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    return Math.min(maxScroll, Math.max(0, getDocumentTop(target) - topbarH - 8));
  };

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

  const flightLayer = document.createElement("div");
  flightLayer.id = "ruler-flight-layer";
  flightLayer.className = "ruler-flight-layer";
  flightLayer.setAttribute("aria-hidden", "true");
  document.body.appendChild(flightLayer);

  const sectionItems = [];
  if (sectionsEl) {
    for (const sec of sectionAnchors) {
      const target = document.getElementById(sec.id);
      if (!target) continue;

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `ruler-sec-btn${sec.isTop ? " is-top" : ""}`;
      btn.addEventListener("pointerdown", (e) => {
        e.stopPropagation();
      });
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        window.scrollTo({
          top: getSectionScrollTop(target, sec.isTop),
          behavior: reducedMotion ? "auto" : "smooth",
        });
      });

      if (sec.isTop) {
        const wordEl = document.querySelector(`[data-ruler-word="${sec.id}"]`);
        if (!wordEl) continue;
        const text = wordEl.textContent?.trim() || sec.label;
        const computed = window.getComputedStyle(wordEl);
        wordEl.textContent = "";

        const chars = [];
        for (const ch of Array.from(text)) {
          const srcSpan = document.createElement("span");
          srcSpan.className = "rw-ch";
          srcSpan.textContent = ch;
          wordEl.appendChild(srcSpan);

          const destSpan = document.createElement("span");
          destSpan.className = "rb-ch";
          destSpan.textContent = ch === " " ? " " : ch.toUpperCase();
          btn.appendChild(destSpan);

          const flySpan = document.createElement("span");
          flySpan.className = "rf-ch";
          flySpan.textContent = ch;
          flySpan.style.fontFamily = computed.fontFamily;
          flySpan.style.fontSize = computed.fontSize;
          flySpan.style.fontWeight = computed.fontWeight;
          flySpan.style.lineHeight = computed.lineHeight;
          flySpan.style.color = computed.color;
          flightLayer.appendChild(flySpan);

          chars.push({
            ch,
            srcSpan,
            destSpan,
            flySpan,
            homeCenterX: 0,
            homeDocCenterY: 0,
            destCenterX: 0,
            destCenterY: 0,
            destScale: 0.14,
          });
        }

        sectionsEl.appendChild(btn);
        sectionItems.push({
          id: sec.id,
          isTop: true,
          btn,
          target,
          wordEl,
          chars,
          secDocTop: 0,
          secDocBottom: 0,
        });
      } else {
        const vertWrap = document.createElement("span");
        vertWrap.className = "ruler-sec-v";
        const horizWrap = document.createElement("span");
        horizWrap.className = "ruler-sec-h";
        btn.append(vertWrap, horizWrap);

        const chars = [];
        for (const ch of Array.from(sec.label)) {
          const vSpan = document.createElement("span");
          vSpan.className = "rb-vch";
          vSpan.textContent = ch === " " ? "\u00A0" : ch;
          vertWrap.appendChild(vSpan);

          const hSpan = document.createElement("span");
          hSpan.className = "rb-ch";
          hSpan.textContent = ch === " " ? " " : ch;
          horizWrap.appendChild(hSpan);

          const flySpan = document.createElement("span");
          flySpan.className = "rf-ch";
          flySpan.textContent = ch;
          flySpan.style.fontFamily = "var(--font-mono)";
          flySpan.style.fontSize = "9px";
          flySpan.style.fontWeight = "500";
          flySpan.style.letterSpacing = "0.08em";
          flySpan.style.color = "var(--accent-bright)";
          flightLayer.appendChild(flySpan);

          chars.push({
            ch,
            vSpan,
            hSpan,
            flySpan,
            vertCenterX: 0,
            vertCenterY: 0,
            horizCenterX: 0,
            horizCenterY: 0,
          });
        }

        sectionsEl.appendChild(btn);
        sectionItems.push({
          id: sec.id,
          isTop: false,
          btn,
          target,
          chars,
          secDocTop: 0,
          secDocBottom: 0,
        });
      }
    }
  }

  const measureAll = () => {
    const scrollHeight = document.documentElement.scrollHeight;
    const winHeight = window.innerHeight;
    const maxScroll = Math.max(1, scrollHeight - winHeight);
    const scrollY = window.scrollY;

    for (const item of sectionItems) {
      item.secDocTop = getDocumentTop(item.target);
      item.secDocBottom = item.secDocTop + item.target.offsetHeight;
      const scrollTarget = getSectionScrollTop(item.target, item.isTop);
      const pct = item.isTop ? 4 : Math.min(94, Math.max(8, (scrollTarget / maxScroll) * 100));
      item.btn.style.top = `${pct}%`;

      if (item.isTop && item.wordEl) {
        const srcFontPx = parseFloat(window.getComputedStyle(item.wordEl).fontSize) || 72;
        const destFontPx = parseFloat(window.getComputedStyle(item.btn).fontSize) || 9;
        const destScale = destFontPx / srcFontPx;

        for (const c of item.chars) {
          const sr = c.srcSpan.getBoundingClientRect();
          const dr = c.destSpan.getBoundingClientRect();
          c.homeCenterX = sr.left + sr.width / 2;
          c.homeDocCenterY = sr.top + sr.height / 2 + scrollY;
          c.destCenterX = dr.left + dr.width / 2;
          c.destCenterY = dr.top + dr.height / 2;
          c.destScale = destScale;
        }
      } else {
        for (const c of item.chars) {
          const vr = c.vSpan.getBoundingClientRect();
          const hr = c.hSpan.getBoundingClientRect();
          c.vertCenterX = vr.left + vr.width / 2;
          c.vertCenterY = vr.top + vr.height / 2;
          c.horizCenterX = hr.left + hr.width / 2;
          c.horizCenterY = hr.top + hr.height / 2;
        }
      }
    }
  };

  const updateRuler = () => {
    if (!ruler || !viewportEl || !pctEl || !cursorEl) return;
    const scrollHeight = document.documentElement.scrollHeight;
    const winHeight = window.innerHeight;
    const maxScroll = Math.max(1, scrollHeight - winHeight);
    const scrollY = window.scrollY;
    const progress = clamp01(scrollY / maxScroll);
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
    const probe = scrollY + winHeight * 0.35;
    sectionItems.forEach((item, idx) => {
      if (item.secDocTop <= probe) activeIndex = idx;
    });

    const disableFlight = reducedMotion || window.innerWidth < 960;
    const staggerSpan = 0.48;
    const charDur = 1 - staggerSpan;

    sectionItems.forEach((item, idx) => {
      const isActive = idx === activeIndex;
      item.btn.classList.toggle("active", isActive);

      if (item.isTop) {
        const p = clamp01(scrollY / 300);
        if (disableFlight) {
          item.btn.classList.toggle("docked", p >= 1);
          for (const c of item.chars) {
            c.srcSpan.style.opacity = "1";
            c.flySpan.style.display = "none";
          }
          return;
        }
        if (p <= 0) {
          item.btn.classList.remove("docked");
          for (const c of item.chars) {
            c.srcSpan.style.opacity = "1";
            c.flySpan.style.display = "none";
          }
          return;
        }
        if (p >= 1) {
          item.btn.classList.add("docked");
          for (const c of item.chars) {
            c.srcSpan.style.opacity = "0";
            c.flySpan.style.display = "none";
          }
          return;
        }

        item.btn.classList.remove("docked");
        const n = item.chars.length;
        for (let k = 0; k < n; k += 1) {
          const c = item.chars[k];
          const order = n - 1 - k;
          const charStart = n > 1 ? (order / (n - 1)) * staggerSpan : 0;
          const rawT = clamp01((p - charStart) / charDur);
          if (rawT <= 0) {
            c.srcSpan.style.opacity = "1";
            c.flySpan.style.display = "none";
          } else {
            c.srcSpan.style.opacity = "0";
            const t = easeInOutCubic(rawT);
            const homeY = c.homeDocCenterY - scrollY;
            const cx = lerp(c.homeCenterX, c.destCenterX, t);
            const cy = lerp(homeY, c.destCenterY, t) - Math.sin(t * Math.PI) * 18;
            const scale = lerp(1, c.destScale, t);
            const halfW = c.flySpan.offsetWidth / 2;
            const halfH = c.flySpan.offsetHeight / 2;
            c.flySpan.style.display = "block";
            c.flySpan.style.transform = `translate3d(${(cx - halfW).toFixed(1)}px, ${(cy - halfH).toFixed(1)}px, 0) scale(${scale.toFixed(3)})`;
            c.flySpan.style.opacity = String(c.ch === " " ? 0 : 1);
          }
        }
        return;
      }

      // Non-top sections: stay on scrollbar, transitioning sideways (top-to-bottom) -> horizontal (left-to-right)
      const enterStart = item.secDocTop - winHeight * 0.62;
      const enterEnd = item.secDocTop - winHeight * 0.34;
      const leaveStart = item.secDocBottom - winHeight * 0.42;
      const leaveEnd = item.secDocBottom - winHeight * 0.16;

      let p = 0;
      if (scrollY >= enterStart && scrollY <= leaveEnd) {
        if (scrollY < enterEnd) {
          p = clamp01((scrollY - enterStart) / Math.max(1, enterEnd - enterStart));
        } else if (scrollY <= leaveStart) {
          p = 1;
        } else {
          p = 1 - clamp01((scrollY - leaveStart) / Math.max(1, leaveEnd - leaveStart));
        }
      }

      if (disableFlight) {
        const horiz = isActive;
        for (const c of item.chars) {
          c.vSpan.style.opacity = horiz ? "0" : "1";
          c.hSpan.style.opacity = horiz ? "1" : "0";
          c.flySpan.style.display = "none";
        }
        return;
      }

      if (p <= 0) {
        for (const c of item.chars) {
          c.vSpan.style.opacity = "1";
          c.hSpan.style.opacity = "0";
          c.flySpan.style.display = "none";
        }
        return;
      }

      if (p >= 1) {
        for (const c of item.chars) {
          c.vSpan.style.opacity = "0";
          c.hSpan.style.opacity = "1";
          c.flySpan.style.display = "none";
        }
        return;
      }

      const n = item.chars.length;
      for (let k = 0; k < n; k += 1) {
        const c = item.chars[k];
        const charStart = n > 1 ? (k / (n - 1)) * staggerSpan : 0;
        const rawT = clamp01((p - charStart) / charDur);

        if (rawT <= 0) {
          c.vSpan.style.opacity = "1";
          c.hSpan.style.opacity = "0";
          c.flySpan.style.display = "none";
        } else if (rawT >= 1) {
          c.vSpan.style.opacity = "0";
          c.hSpan.style.opacity = "1";
          c.flySpan.style.display = "none";
        } else {
          c.vSpan.style.opacity = "0";
          c.hSpan.style.opacity = "0";
          const t = easeInOutCubic(rawT);
          const cx = lerp(c.vertCenterX, c.horizCenterX, t) - Math.sin(t * Math.PI) * 10;
          const cy = lerp(c.vertCenterY, c.horizCenterY, t);
          const rot = lerp(90, 0, t);
          c.flySpan.style.display = "block";
          const halfW = c.flySpan.offsetWidth / 2;
          const halfH = c.flySpan.offsetHeight / 2;
          c.flySpan.style.transform = `translate3d(${(cx - halfW).toFixed(1)}px, ${(cy - halfH).toFixed(1)}px, 0) rotate(${rot.toFixed(1)}deg)`;
          c.flySpan.style.opacity = String(c.ch === " " ? 0 : 1);
        }
      }
    });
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
      if (e.target instanceof Element && e.target.closest(".ruler-sec-btn")) return;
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

  let rafPending = false;
  const scheduleRulerUpdate = () => {
    if (rafPending) return;
    rafPending = true;
    requestAnimationFrame(() => {
      rafPending = false;
      updateRuler();
    });
  };

  window.addEventListener("scroll", scheduleRulerUpdate, { passive: true });
  window.addEventListener("resize", () => {
    measureAll();
    updateRuler();
  });
  window.addEventListener("load", () => {
    measureAll();
    updateRuler();
  });
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => {
      measureAll();
      updateRuler();
    });
  }
  measureAll();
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
