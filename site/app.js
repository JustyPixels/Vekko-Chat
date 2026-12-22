const CHANNELS = {
  general: {
    title: "# general",
    badge: "Vekko HQ · #general",
    messages: [
      { author: "Alice", time: "22:14", text: "Anyone up for a game tonight?" },
      { author: "JustyPixels", time: "22:15", text: "I’m in the Lounge. Jump in and I’ll share my screen." },
    ],
  },
  releases: {
    title: "# releases",
    badge: "v0.4.6 · SHA-256 checksums",
    messages: [
      {
        author: "Vekko Chat Bot",
        time: "22:00",
        text: "Vekko 0.4.6 is here. Try direct capture for fast games, or pick an app for isolated audio.",
      },
      { author: "Bob", time: "22:03", text: "Just updated our server too." },
    ],
  },
  lounge: {
    title: "Lounge",
    badge: "Embedded str0m SFU",
    messages: [
      { author: "Carol", time: "22:18", text: "Can you hear the game?" },
      { author: "Alice", time: "22:19", text: "Yep! Turn it up a little." },
    ],
  },
};

const ROUTING_SCENARIOS = {
  p2p: {
    mid: "Direct DTLS-SRTP<br /><span>Coturn ICE / TURN</span>",
    title: "Direct calls over WebRTC",
    desc: "1:1 and 2–3 person voice calls negotiate ICE/DTLS/SRTP directly in WebView2 with ephemeral HMAC-SHA1 Coturn fallback, keeping latency low without touching an SFU.",
    tags: ["cpal WASAPI / ALSA / CoreAudio", "Coturn Relay-Only Optional", "Zero SFU Hop"],
  },
  screenshare: {
    mid: "str0m SFU<br /><span>Auto-Upgraded Session</span>",
    title: "3-party screen share upgrade",
    desc: "When a 3-participant P2P call starts screen sharing, Vekko Server coordinates the move to the embedded str0m room through the authenticated gateway.",
    tags: ["CallUpgradeToSfu Gateway Event", "1080p60 + System Audio", "Adaptive resolution"],
  },
  sfu: {
    mid: "embedded str0m SFU<br /><span>Single-Node Media Server</span>",
    title: "Community Voice Channels & Hide-IP Calls",
    desc: "Community voice channels, 4+ calls, and Prefer SFU calls route through your self-hosted embedded str0m server with USE_CAMERA and SHARE_SCREEN RBAC enforcement.",
    tags: ["Channel permissions", "Hides Peer IP Addresses", "Active Speaker Detection"],
  },
};

const TERMINAL_SNIPPETS = {
  linux: `git clone https://github.com/JustyPixels/Vekko-Server.git
cd Vekko-Server/infrastructure/docker
chmod +x setup.sh && ./setup.sh
# Interactive modes: 1) 80/443  2) Custom Port+DNS-01  3) Cloudflare Tunnel  4) Tailscale  5) Local+Mailpit`,
  winps: `git clone https://github.com/JustyPixels/Vekko-Server.git
cd Vekko-Server\\infrastructure\\docker
.\\setup.ps1
# For local testing, choose mode 5 with Mailpit.`,
  wincmd: `git clone https://github.com/JustyPixels/Vekko-Server.git
cd Vekko-Server\\infrastructure\\docker
setup.cmd`,
  ports: `# Open on your VPS / router firewall (varies by chosen mode)
80, 443/tcp        # Mode 1: Caddy ACME TLS + HTTPS API + WSS (/ws/v1)
8443/tcp           # Mode 2: Custom HTTPS port + DNS-01 (when ISP blocks 80/443)
3478/tcp+udp       # Coturn STUN / TURN
7884/udp           # str0m default. Reuse a forwarded UDP port with --sfu-port or -SfuPort.
50000-52000/udp    # Coturn dynamic relay ports`,
  verify: `# PowerShell (Windows) - Verify SHA-256 against SHA256SUMS.txt
Get-FileHash .\\Vekko-Chat_0.4.6_x64-setup.exe -Algorithm SHA256
Get-FileHash .\\Vekko-Chat_0.4.6_x64-portable.zip -Algorithm SHA256`,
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
    const avatar = document.createElement("span");
    avatar.className = "preview-avatar";
    avatar.textContent = m.author.slice(0, 1);
    avatar.setAttribute("aria-hidden","true");
    item.append(avatar,head, body);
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
    muteBtn.setAttribute("aria-pressed",String(muted));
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

/* Section navigation and reading progress */
(() => {
  const links = [...document.querySelectorAll(".page-index a")];
  const sections = links.map(link => document.querySelector(link.hash));
  const meter = document.querySelector(".page-progress");
  const percent = document.querySelector(".page-percent");
  let scheduled = false;

  function updateProgress() {
    scheduled = false;
    const max = document.documentElement.scrollHeight - window.innerHeight;
    const ratio = max > 0 ? Math.min(1, Math.max(0, scrollY / max)) : 0;
    const current = ratio >= .999 ? sections.length - 1 :
      sections.findLastIndex(section => section.getBoundingClientRect().top <= 100);
    links.forEach((link, index) => {
      if (index === current) link.setAttribute("aria-current", "location");
      else link.removeAttribute("aria-current");
    });
    meter.style.transform = "scaleX(" + ratio + ")";
    percent.textContent = Math.round(ratio * 100) + "%";
  }

  function scheduleProgress() {
    if (!scheduled) requestAnimationFrame(updateProgress);
    scheduled = true;
  }
  window.addEventListener("scroll", scheduleProgress, { passive: true });
  window.addEventListener("hashchange", scheduleProgress);
  window.addEventListener("resize", scheduleProgress);
  new ResizeObserver(scheduleProgress).observe(document.body);
  updateProgress();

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
