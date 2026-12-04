import { useEffect, useRef, useState, useMemo } from "react";
import { useUserType } from "../../UserTypeContext/UserTypeContext";
import DepthCarousel from "./DepthCarousel";
import {
  Sliders,
  GraduationCap,
  CalendarClock,
  Activity,
  Users,
  Globe2,
  Trophy,
  ShieldCheck,
  GitPullRequest,
  KeyRound,
  Sparkles,
} from "lucide-react";
import SiteFooter from "../../GlobalComponents/SiteFooter";

// =========================================================================
// 🎛️ CONTROLLERS: Quick adjust variables for Size, Spacing, Speed & Globe Colors
// =========================================================================
const VarDepthCarouselAnimationSpeed = 500; // Transition speed in ms
const VarCardWidth = 360; // Card width in px
const VarCardHeight = 440; // Card height in px
const VarCardSpread = 45; // Symmetrical lateral spread in px
const VarCardDepth = 160; // 3D Z-depth between cards in px
const VarShowCarouselControls = false; // Removed arrow buttons
const VarShowCarouselIndicators = false; // No dots under the cards

// 🌐 GLOBE SURFACE (NON-CONTINENT OCEANS) & CONTINENT DOT COLOR CONTROLLERS
// DARK MODE: White-dominant globe surface with opposite dark/black continent dots
const VarDarkModeGlobeSurfaceColor = [255, 255, 255]; // Dominant white non-continent globe surface
const VarDarkModeGlobeContinentColor = [20, 24, 32]; // Opposite dark continent dots
const VarDarkModeGlobeColorOpacity = 1; // Surface opacity (0.1 - 1.0)

// LIGHT MODE: Black-dominant globe surface with opposite white continent dots
const VarLightModeGlobeSurfaceColor = [7, 9, 14]; // the carousel cards' black (#07090e)
const VarLightModeGlobeContinentColor = [255, 255, 255]; // Opposite white continent dots
const VarLightModeGlobeColorOpacity = 1; // Surface opacity (0.1 - 1.0)

// 10 CAPABILITIES DATA
const rawCapabilities = [
  {
    id: 1,
    tag: "CAPABILITY 01",
    title: "Design Interactive Scenarios",
    desc: "Construct highly customizable outreach templates to simulate real-world situations and evaluate audience responses.",
    icon: Sliders,
  },
  {
    id: 2,
    tag: "CAPABILITY 02",
    title: "Develop Educational Modules",
    desc: "Build and integrate engaging multimedia content, interactive quizzes, and downloadable digital certificates directly into your communication pathways.",
    icon: GraduationCap,
  },
  {
    id: 3,
    tag: "CAPABILITY 03",
    title: "Automate Campaign Scheduling",
    desc: "Precisely time and distribute targeted communications to specific audience segments across your global network.",
    icon: CalendarClock,
  },
  {
    id: 4,
    tag: "CAPABILITY 04",
    title: "Track User Interaction Metrics",
    desc: "Monitor real-time performance data, including open rates, click-throughs, and geographic engagement heatmaps.",
    icon: Activity,
  },
  {
    id: 5,
    tag: "CAPABILITY 05",
    title: "Segment Target Audiences",
    desc: "Upload and manage dynamic distribution lists to ensure your content reaches the exact intended demographic.",
    icon: Users,
  },
  {
    id: 6,
    tag: "CAPABILITY 06",
    title: "Manage Custom Outreach Domains",
    desc: "Configure and control the specific sender identities and email environments used for your internal deployments.",
    icon: Globe2,
  },
  {
    id: 7,
    tag: "CAPABILITY 07",
    title: "Drive Participation with Incentives",
    desc: "Configure dynamic point structures, achievement badges, and competitive leaderboards to maximize user completion rates.",
    icon: Trophy,
  },
  {
    id: 8,
    tag: "CAPABILITY 08",
    title: "Centralize Workspace Access",
    desc: "Granularly control which team members have administrative or creative privileges within specific platform modules.",
    icon: ShieldCheck,
  },
  {
    id: 9,
    tag: "CAPABILITY 09",
    title: "Enforce Publishing Workflows",
    desc: "Maintain strict quality control by routing drafted campaigns through authorized managerial review before final deployment.",
    icon: GitPullRequest,
  },
  {
    id: 10,
    tag: "CAPABILITY 10",
    title: "Enterprise Single Sign-On Integration",
    desc: "Provide frictionless and protected platform access for your entire workforce using your existing corporate identity provider.",
    icon: KeyRound,
  },
];

// REAL LOCATIONS WITH ACCURATE LATITUDE & LONGITUDE
const locationMarkers = [
  { name: "India", lat: 20.5937, lon: 78.9629, code: "IND-NODE-01" },
  { name: "United Kingdom", lat: 55.3781, lon: -3.436, code: "UK-SEC-HQ" },
  { name: "Egypt", lat: 26.8206, lon: 30.8025, code: "EGY-HUB-04" },
  { name: "Spain", lat: 40.4637, lon: -3.7492, code: "ESP-GATE-02" },
  { name: "Italy", lat: 41.8719, lon: 12.5674, code: "ITA-CORE-07" },
  { name: "Albania", lat: 41.1533, lon: 20.1683, code: "ALB-RELAY" },
  { name: "South Africa", lat: -30.5595, lon: 22.9375, code: "ZAF-DEFENSE" },
];

// CYBER ARCS LINKING THE NODES
const cyberArcs = [
  { from: locationMarkers[0], to: locationMarkers[1] },
  { from: locationMarkers[1], to: locationMarkers[3] },
  { from: locationMarkers[3], to: locationMarkers[4] },
  { from: locationMarkers[4], to: locationMarkers[5] },
  { from: locationMarkers[5], to: locationMarkers[2] },
  { from: locationMarkers[2], to: locationMarkers[6] },
  { from: locationMarkers[6], to: locationMarkers[0] },
];

// =========================================================================
// 🌐 3D CYBER SECURITY GLOBE (SURFACE DOMINANT COLOR + OPPOSITE CONTINENTS)
// =========================================================================
const NextGenCyberGlobe = ({ isDark }) => {
  const wrapRef = useRef(null);
  const canvasRef = useRef(null);
  const badgeRefs = useRef([]);
  // the globe's state lives in refs, not React state: it changes every frame,
  // and a state update per frame re-rendered the component 60 times a second
  const rotationRef = useRef({ phi: -0.35, theta: 0.32 });
  const dotsRef = useRef([]);
  const isDarkRef = useRef(isDark);
  const isDragging = useRef(false);
  const dragStart = useRef({ x: 0, y: 0, phi: 0, theta: 0 });
  const [mapReady, setMapReady] = useState(false);

  useEffect(() => {
    isDarkRef.current = isDark;
  }, [isDark]);

  // Sample the land from a real world map (Natural Earth 1:110m, bundled with
  // the app as world-atlas and loaded only when the globe mounts), so the
  // continents, and the office markers on them, sit where they really are.
  // Each dot keeps its unit-sphere coordinates, so a frame needs no trig.
  useEffect(() => {
    let isMounted = true;

    const sample = (isLandAt) => {
      const sampled = [];
      for (let lat = -60; lat <= 78; lat += 2.4) {
        const latRad = (lat * Math.PI) / 180;
        const count = Math.floor(Math.cos(latRad) * 110);
        if (count <= 0) continue;
        for (let i = 0; i < count; i++) {
          const lon = -180 + (i * 360) / count;
          if (!isLandAt(lat, lon)) continue;
          const lonRad = (lon * Math.PI) / 180;
          sampled.push({
            cl: Math.cos(latRad),
            sl: Math.sin(latRad),
            lon: lonRad,
          });
        }
      }
      return sampled;
    };

    (async () => {
      try {
        const [{ geoEquirectangular, geoPath }, { feature }, land] =
          await Promise.all([
            import("d3-geo"),
            import("topojson-client"),
            import("world-atlas/land-110m.json"),
          ]);
        // paint the land on a 720x360 equirectangular map, then read it back
        const W = 720;
        const H = 360;
        const off = document.createElement("canvas");
        off.width = W;
        off.height = H;
        const ctx = off.getContext("2d", { willReadFrequently: true });
        const projection = geoEquirectangular()
          .scale(W / (2 * Math.PI))
          .translate([W / 2, H / 2]);
        const topo = land.default || land;
        ctx.fillStyle = "#000";
        ctx.beginPath();
        geoPath(projection, ctx)(feature(topo, topo.objects.land));
        ctx.fill();
        const data = ctx.getImageData(0, 0, W, H).data;
        const isLandAt = (lat, lon) => {
          const x = Math.min(W - 1, Math.floor(((lon + 180) / 360) * W));
          const y = Math.min(H - 1, Math.floor(((90 - lat) / 180) * H));
          return data[(y * W + x) * 4 + 3] > 128;
        };
        if (isMounted) {
          dotsRef.current = sample(isLandAt);
          setMapReady(true);
        }
      } catch {
        // no map (e.g. a test environment without canvas): a plain globe
      }
    })();

    return () => {
      isMounted = false;
    };
  }, []);

  // One frame loop that turns and draws the globe, and only while it is on
  // screen and the tab is visible: off screen it costs nothing.
  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const width = canvas.width;
    const height = canvas.height;
    const cx = width / 2;
    const cy = height / 2;
    const radius = width * 0.38;
    const ALPHA_STEPS = 8;
    let backdrop = null;
    let backdropDark = null;
    let backdropTheta = null;

    const draw = () => {
      const dark = isDarkRef.current;
      const { phi, theta } = rotationRef.current;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);

      const [sR, sG, sB] = dark
        ? VarDarkModeGlobeSurfaceColor
        : VarLightModeGlobeSurfaceColor;
      const [cR, cG, cB] = dark
        ? VarDarkModeGlobeContinentColor
        : VarLightModeGlobeContinentColor;
      const surfaceOpacity = dark
        ? VarDarkModeGlobeColorOpacity
        : VarLightModeGlobeColorOpacity;

      // cl/sl: cos/sin of latitude; lonRad: longitude in radians
      const projectUnit = (cl, sl, lonRad, r = radius) => {
        const lo = lonRad + phi;
        const cosLo = Math.cos(lo);
        const x = r * cl * Math.sin(lo);
        const y = -r * sl * cosT + r * cl * cosLo * sinT;
        const z = r * cl * cosLo * cosT + r * sl * sinT;
        return { x: cx + x, y: cy + y, z };
      };
      const project = (lat, lon, r = radius) => {
        const la = (lat * Math.PI) / 180;
        return projectUnit(Math.cos(la), Math.sin(la), (lon * Math.PI) / 180, r);
      };

      // The glow, the sphere and its latitude rings look the same at every
      // turn of the globe, so they are drawn once per theme and tilt (the
      // tilt only changes while dragging) and reused
      if (!backdrop || backdropDark !== dark || backdropTheta !== theta) {
        backdrop = document.createElement("canvas");
        backdrop.width = width;
        backdrop.height = height;
        backdropDark = dark;
        backdropTheta = theta;
        const bg = backdrop.getContext("2d");
        // 1. Atmosphere glow
        const glowGrad = bg.createRadialGradient(cx, cy, radius * 0.7, cx, cy, radius * 1.18);
        if (dark) {
          glowGrad.addColorStop(0, "rgba(255, 255, 255, 0.08)");
          glowGrad.addColorStop(0.65, "rgba(230, 0, 0, 0.2)");
          glowGrad.addColorStop(1, "rgba(35, 35, 35, 0)");
        } else {
          glowGrad.addColorStop(0, "rgba(0, 0, 0, 0.08)");
          glowGrad.addColorStop(0.65, "rgba(230, 0, 0, 0.16)");
          glowGrad.addColorStop(1, "rgba(255, 255, 255, 0)");
        }
        bg.fillStyle = glowGrad;
        bg.beginPath();
        bg.arc(cx, cy, radius * 1.18, 0, Math.PI * 2);
        bg.fill();

        // 2. The sphere, in the cards' colour, with a soft edge shade
        const shade = bg.createRadialGradient(
          cx - radius * 0.35, cy - radius * 0.35, radius * 0.1, cx, cy, radius,
        );
        const [edge1, edge2] = dark ? [8, 22] : [30, 60];
        const rgb = (d) =>
          `${Math.max(0, sR - d)}, ${Math.max(0, sG - d)}, ${Math.max(0, sB - d)}`;
        shade.addColorStop(0, `rgba(${rgb(0)}, ${surfaceOpacity})`);
        shade.addColorStop(0.85, `rgba(${rgb(edge1)}, ${surfaceOpacity})`);
        shade.addColorStop(1, `rgba(${rgb(edge2)}, ${surfaceOpacity})`);
        bg.fillStyle = shade;
        bg.beginPath();
        bg.arc(cx, cy, radius, 0, Math.PI * 2);
        bg.fill();

        // 3. Latitude rings
        bg.lineWidth = 0.8;
        bg.strokeStyle = `rgba(${cR}, ${cG}, ${cB}, 0.12)`;
        [-40, 0, 40].forEach((lat) => {
          bg.beginPath();
          for (let lon = -180; lon <= 180; lon += 5) {
            const p = project(lat, lon);
            if (p.z > 0) bg.lineTo(p.x, p.y);
            else bg.moveTo(p.x, p.y);
          }
          bg.stroke();
        });
      }
      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(backdrop, 0, 0);

      // 4. Land dots, batched by brightness: one path and one fill per step
      //    instead of one per dot
      const buckets = Array.from({ length: ALPHA_STEPS }, () => []);
      for (const dot of dotsRef.current) {
        const p = projectUnit(dot.cl, dot.sl, dot.lon);
        if (p.z <= 0) continue;
        const depth = p.z / radius;
        const k = Math.min(ALPHA_STEPS - 1, Math.floor(depth * ALPHA_STEPS));
        buckets[k].push(p.x, p.y, Math.max(1, depth * 1.9));
      }
      buckets.forEach((pts, k) => {
        if (!pts.length) return;
        const alpha = Math.max(0.15, ((k + 0.5) / ALPHA_STEPS) * 0.95);
        ctx.fillStyle = `rgba(${cR}, ${cG}, ${cB}, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        for (let i = 0; i < pts.length; i += 3) {
          ctx.moveTo(pts[i] + pts[i + 2], pts[i + 1]);
          ctx.arc(pts[i], pts[i + 1], pts[i + 2], 0, Math.PI * 2);
        }
        ctx.fill();
      });

      // 5. Arcs between the offices, each with a travelling pulse (a soft halo
      //    circle instead of canvas shadowBlur, which is slow to draw)
      const time = performance.now() * 0.002;
      cyberArcs.forEach((arc, i) => {
        const p1 = project(arc.from.lat, arc.from.lon);
        const p2 = project(arc.to.lat, arc.to.lon);
        if (p1.z <= -radius * 0.2 && p2.z <= -radius * 0.2) return;
        const pMid = project(
          (arc.from.lat + arc.to.lat) / 2,
          (arc.from.lon + arc.to.lon) / 2,
          radius * 1.24,
        );
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.quadraticCurveTo(pMid.x, pMid.y, p2.x, p2.y);
        ctx.strokeStyle = "rgba(230, 0, 0, 0.65)";
        ctx.lineWidth = 1.6;
        ctx.stroke();

        const t = (time + i * 0.3) % 1;
        const qx = (1 - t) * (1 - t) * p1.x + 2 * (1 - t) * t * pMid.x + t * t * p2.x;
        const qy = (1 - t) * (1 - t) * p1.y + 2 * (1 - t) * t * pMid.y + t * t * p2.y;
        ctx.fillStyle = "rgba(255, 26, 26, 0.25)";
        ctx.beginPath();
        ctx.arc(qx, qy, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#ff1a1a";
        ctx.beginPath();
        ctx.arc(qx, qy, 2.8, 0, Math.PI * 2);
        ctx.fill();
      });

      // 6. Office nodes with a radar ripple; their labels are moved directly
      locationMarkers.forEach((node, idx) => {
        const p = project(node.lat, node.lon);
        const badge = badgeRefs.current[idx];
        const isFront = p.z > -radius * 0.15;

        if (isFront) {
          const pulse = (time * 2 + idx * 0.4) % 1;
          ctx.strokeStyle = "#E60000";
          ctx.lineWidth = 1.6;
          ctx.globalAlpha = Math.max(0, 1 - pulse) * (p.z > 0 ? 0.85 : 0.3);
          ctx.beginPath();
          ctx.arc(p.x, p.y, 5 + pulse * 14, 0, Math.PI * 2);
          ctx.stroke();
          ctx.globalAlpha = 1;

          ctx.fillStyle = "rgba(230, 0, 0, 0.25)";
          ctx.beginPath();
          ctx.arc(p.x, p.y, 8, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "#E60000";
          ctx.beginPath();
          ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
          ctx.fill();
        }

        if (badge) {
          if (p.z > 0) {
            const scale = 0.82 + (p.z / 180) * 0.28;
            badge.style.display = "flex";
            badge.style.opacity = String(Math.min(1, Math.max(0, p.z / 50)));
            // left/top as a transform: moving a label costs no layout
            badge.style.transform = `translate(${((p.x / width) * 100).toFixed(2)}cqw, ${((p.y / height) * 100).toFixed(2)}cqh) translate(-50%, -125%) scale(${scale.toFixed(3)})`;
          } else {
            badge.style.display = "none";
          }
        }
      });
    };

    let frame = 0;
    let onScreen = typeof IntersectionObserver === "undefined";
    const pageVisible = () =>
      typeof document === "undefined" || document.visibilityState !== "hidden";

    // about 30 frames a second is plenty for a slow turn, and halves the cost
    const FRAME_MS = 1000 / 30;
    let last = 0;
    const loop = (now) => {
      frame = 0;
      if (!onScreen || !pageVisible()) {
        last = 0;
        return;
      }
      if (!last || now - last >= FRAME_MS - 1) {
        const elapsed = last ? Math.min(now - last, 100) : FRAME_MS;
        last = now;
        // 0.3 radians a second, whatever the frame rate
        if (!isDragging.current) rotationRef.current.phi += 0.0003 * elapsed;
        draw();
      }
      frame = requestAnimationFrame(loop);
    };
    const start = () => {
      if (!frame && onScreen && pageVisible()) frame = requestAnimationFrame(loop);
    };

    let io;
    if (typeof IntersectionObserver !== "undefined") {
      io = new IntersectionObserver(
        ([entry]) => {
          onScreen = entry.isIntersecting;
          start();
        },
        { rootMargin: "100px" },
      );
      io.observe(wrap);
    }
    document.addEventListener("visibilitychange", start);
    start();

    return () => {
      if (frame) cancelAnimationFrame(frame);
      io?.disconnect();
      document.removeEventListener("visibilitychange", start);
    };
  }, [mapReady]);

  // Drag to turn
  const handleMouseDown = (e) => {
    isDragging.current = true;
    dragStart.current = {
      x: e.clientX,
      y: e.clientY,
      phi: rotationRef.current.phi,
      theta: rotationRef.current.theta,
    };
  };

  const handleMouseMove = (e) => {
    if (!isDragging.current) return;
    const dx = e.clientX - dragStart.current.x;
    const dy = e.clientY - dragStart.current.y;
    rotationRef.current = {
      phi: dragStart.current.phi + dx * 0.007,
      theta: Math.min(Math.max(dragStart.current.theta + dy * 0.007, -0.6), 0.6),
    };
  };

  const handleMouseUp = () => {
    isDragging.current = false;
  };

  return (
    <div
      ref={wrapRef}
      className="relative w-full max-w-[580px] aspect-square flex items-center justify-center my-auto select-none cursor-grab active:cursor-grabbing"
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseUp}
    >
      <canvas
        ref={canvasRef}
        width={780}
        height={780}
        className="w-full h-full object-contain pointer-events-none"
      />

      {/* The offices' labels: rendered once, moved by the frame loop. No
          backdrop blur: a blurred layer that moves every frame is repainted
          every frame. */}
      <div
        className="absolute inset-0 pointer-events-none overflow-hidden"
        style={{ containerType: "size" }}
      >
        {locationMarkers.map((loc, idx) => (
          <div
            key={loc.name}
            ref={(el) => {
              badgeRefs.current[idx] = el;
            }}
            style={{ display: "none", left: 0, top: 0, willChange: "transform, opacity" }}
            className="absolute items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#E60000]/70 dark:bg-[#E60000]/75 text-white border border-[#E60000]/60 shadow-md shadow-[#E60000]/20"
          >
            <div className="w-1.5 h-1.5 rounded-full bg-white" />
            <div className="flex flex-col">
              <span className="text-[10px] font-black tracking-wider leading-none text-white">
                {loc.name}
              </span>
              <span className="text-[7.5px] font-mono text-white/80 leading-none mt-0.5">
                {loc.code}
              </span>
            </div>
          </div>
        ))}
      </div>

      {/* Outer orbit ring */}
      <div className="absolute inset-0 rounded-full border border-dashed border-[#E60000]/25 animate-[spin_40s_linear_infinite] pointer-events-none scale-[0.92]" />
    </div>
  );
};

// =========================================================================
// MAIN PART 2 COMPONENT
// =========================================================================
const LandingPagePart2 = () => {
  const { isDark } = useUserType();

  const carouselItems = useMemo(() => {
    return rawCapabilities.map((item) => {
      const IconComponent = item.icon;
      return {
        id: item.id,
        content: (
          <div className="h-full w-full p-5 sm:p-6 flex flex-col justify-between bg-[#07090e] dark:bg-white text-white dark:text-slate-900 border border-white/10 dark:border-slate-200 rounded-[10px] shadow-xl relative overflow-hidden group transition-colors duration-500">
            <div className="absolute -top-12 -right-12 w-32 h-32 bg-gradient-to-br from-[#E60000]/20 to-[#990099]/20 dark:from-[#E60000]/10 dark:to-[#990099]/10 rounded-full blur-xl pointer-events-none" />

            <div>
              <div className="flex items-center justify-between mb-4">
                <span className="text-[9.5px] font-bold font-voda tracking-widest uppercase px-2.5 py-1 rounded-md bg-white/10 dark:bg-black/5 border border-white/10 dark:border-black/5 text-slate-300 dark:text-slate-600 transition-colors">
                  {item.tag}
                </span>

                <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#E60000] to-[#990099] flex items-center justify-center text-white shadow-md shadow-[#E60000]/20">
                  <IconComponent
                    className="w-5 h-5 text-white"
                    strokeWidth={2.2}
                  />
                </div>
              </div>

              <h3 className="text-base sm:text-lg font-black tracking-tight leading-snug mb-2.5 text-white dark:text-slate-900 transition-colors">
                {item.title}
              </h3>

              <p className="text-[12.5px] text-slate-300 dark:text-slate-600 leading-relaxed font-normal transition-colors line-clamp-4">
                {item.desc}
              </p>
            </div>

            <div className="pt-3 border-t border-white/10 dark:border-black/5 flex items-center justify-between transition-colors">
              <span className="text-[9.5px] font-bold tracking-wider text-slate-400 dark:text-slate-500 uppercase flex items-center gap-1.5 transition-colors">
                <Sparkles className="w-3 h-3 text-[#E60000]" />
                VOIS Shield Feature
              </span>
              {/* a still dot: an animation inside a card that is blurred and
                  tilted in 3D makes the browser repaint the whole card on
                  every frame */}
              <div className="w-1.5 h-1.5 rounded-full bg-[#E60000]" />
            </div>
          </div>
        ),
      };
    });
  }, []);

  return (
    <section className="w-full bg-slate-50 dark:bg-[#030403] pt-6 pb-0 px-6 lg:px-6 relative z-30 transition-colors duration-500 flex flex-col justify-between">
      {/* ========================================================= */}
      {/* UNIFIED CONTAINER: LIGHT = WHITE, DARK = #232323          */}
      {/* ========================================================= */}
      <div className="max-w-[1600px] w-full mx-auto rounded-[10px] bg-white dark:bg-[#232323] border border-slate-200 dark:border-white/10 shadow-sm px-6 py-8 sm:px-8 sm:py-5 lg:px-10 lg:py-8 transition-colors duration-500">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
          {/* LEFT SIDE: DEPTH CAROUSEL CAPABILITIES CARDS */}
          <div className="lg:col-span-6 flex flex-col gap-6">
            <div>
              <h2 className="text-2xl sm:text-3xl xl:text-4xl font-black uppercase tracking-tighter text-slate-900/90 dark:text-white/90 leading-[1.05] transition-colors duration-300 pl-4">
                Immersive Phishing Simulation &amp; Campaign Management Tool
              </h2>
            </div>

            <div className="w-full h-[500px] relative overflow-hidden rounded-xl bg-slate-100/70 dark:bg-black/50 border border-slate-200/80 dark:border-white/5 p-1 transition-colors duration-500">
              <DepthCarousel
                items={carouselItems}
                cardWidth={VarCardWidth}
                cardHeight={VarCardHeight}
                radius={18}
                depth={VarCardDepth}
                spread={VarCardSpread}
                tilt={20}
                perspective={1200}
                visibleCards={2}
                falloff={0.2}
                blur={3}
                tint={isDark ? "#cbd5e1" : "#05060a"}
                duration={VarDepthCarouselAnimationSpeed}
                autoplay={true}
                autoplayDelay={3000}
                loop={true}
                showControls={VarShowCarouselControls}
                showIndicators={VarShowCarouselIndicators}
              />
            </div>
          </div>

          {/* RIGHT SIDE: 3D DOTTED GLOBE ANIMATION */}
          <div className="lg:col-span-6 flex flex-col items-center">
            {/* Header above the globe, with room for the globe's country labels */}
            <div className="relative w-full text-center select-none z-0">
              <h2 className="text-2xl sm:text-3xl xl:text-4xl font-black uppercase tracking-tighter text-slate-900/90 dark:text-white/90 leading-[1.05] transition-colors duration-300">
                ACROSS GLOBAL
                <br />
                <span className="relative inline-block">
                  LOCATIONS
                  <span className="absolute inset-0 bg-gradient-to-b from-transparent via-transparent to-white dark:to-[#232323] pointer-events-none" />
                </span>
              </h2>
            </div>

            {/* the globe fills the space beside the carousel, a little below
                the heading so its ring and labels clear it */}
            <div className="flex-1 w-full flex items-center justify-center">
              <NextGenCyberGlobe isDark={isDark} />
            </div>
          </div>
        </div>
      </div>

      {/* The site footer: dark on the light theme, light on the dark one */}
      <SiteFooter className="w-full max-w-[1600px] mx-auto mt-12 mb-6" />
    </section>
  );
};

export default LandingPagePart2;
