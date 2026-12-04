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
  const canvasRef = useRef(null);
  const [rotation, setRotation] = useState({ phi: -0.35, theta: 0.32 });
  const [activeLocations, setActiveLocations] = useState([]);
  const [dotsData, setDotsData] = useState([]);
  const isDragging = useRef(false);
  const dragStart = useRef({ x: 0, y: 0, phi: 0, theta: 0 });

  // Sample the land from a real world map (Natural Earth 1:110m, bundled with
  // the app as world-atlas and loaded only when the globe mounts), so the
  // continents, and the office markers on them, sit where they really are.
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
          const isLand = isLandAt(lat, lon);
          if (isLand) sampled.push({ lat, lon, isLand });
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
        if (isMounted) setDotsData(sample(isLandAt));
      } catch {
        // no map (e.g. a test environment without canvas): a plain globe
        if (isMounted) setDotsData([]);
      }
    })();

    return () => {
      isMounted = false;
    };
  }, []);

  // Continuous auto-rotation
  useEffect(() => {
    let animId;
    const rotate = () => {
      if (!isDragging.current) {
        setRotation((prev) => ({
          ...prev,
          phi: prev.phi + 0.005,
        }));
      }
      animId = requestAnimationFrame(rotate);
    };
    animId = requestAnimationFrame(rotate);
    return () => cancelAnimationFrame(animId);
  }, []);

  // Main Canvas Render
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    const width = canvas.width;
    const height = canvas.height;
    const cx = width / 2;
    const cy = height / 2;
    const radius = width * 0.38;

    ctx.clearRect(0, 0, width, height);

    const phi = rotation.phi;
    const theta = rotation.theta;

    // Theme-driven colors for surface and continent dots
    const [sR, sG, sB] = isDark
      ? VarDarkModeGlobeSurfaceColor
      : VarLightModeGlobeSurfaceColor;
    const [cR, cG, cB] = isDark
      ? VarDarkModeGlobeContinentColor
      : VarLightModeGlobeContinentColor;
    const surfaceOpacity = isDark
      ? VarDarkModeGlobeColorOpacity
      : VarLightModeGlobeColorOpacity;

    const project = (lat, lon, r = radius) => {
      const latRad = (lat * Math.PI) / 180;
      const lonRad = (lon * Math.PI) / 180 + phi;

      const x = r * Math.cos(latRad) * Math.sin(lonRad);
      const y =
        -r * Math.sin(latRad) * Math.cos(theta) +
        r * Math.cos(latRad) * Math.cos(lonRad) * Math.sin(theta);
      const z =
        r * Math.cos(latRad) * Math.cos(lonRad) * Math.cos(theta) +
        r * Math.sin(latRad) * Math.sin(theta);

      return { x: cx + x, y: cy + y, z, visible: z > -r * 0.1 };
    };

    // 1. Atmosphere Radial Glow
    const glowGrad = ctx.createRadialGradient(
      cx,
      cy,
      radius * 0.7,
      cx,
      cy,
      radius * 1.18,
    );
    if (isDark) {
      glowGrad.addColorStop(0, "rgba(255, 255, 255, 0.08)");
      glowGrad.addColorStop(0.65, "rgba(230, 0, 0, 0.2)");
      glowGrad.addColorStop(1, "rgba(35, 35, 35, 0)");
    } else {
      glowGrad.addColorStop(0, "rgba(0, 0, 0, 0.08)");
      glowGrad.addColorStop(0.65, "rgba(230, 0, 0, 0.16)");
      glowGrad.addColorStop(1, "rgba(255, 255, 255, 0)");
    }
    ctx.fillStyle = glowGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, radius * 1.18, 0, Math.PI * 2);
    ctx.fill();

    // 2. Globe Surface Shading (Non-Continent Oceans Body)
    const sphereShading = ctx.createRadialGradient(
      cx - radius * 0.35,
      cy - radius * 0.35,
      radius * 0.1,
      cx,
      cy,
      radius,
    );
    sphereShading.addColorStop(
      0,
      `rgba(${sR}, ${sG}, ${sB}, ${surfaceOpacity})`,
    );
    // a soft edge shade; the white (dark theme) globe keeps close to the
    // white cards beside it, as the black one does to the black cards
    const [edge1, edge2] = isDark ? [8, 22] : [30, 60];
    sphereShading.addColorStop(
      0.85,
      `rgba(${Math.max(0, sR - edge1)}, ${Math.max(0, sG - edge1)}, ${Math.max(0, sB - edge1)}, ${surfaceOpacity})`,
    );
    sphereShading.addColorStop(
      1,
      `rgba(${Math.max(0, sR - edge2)}, ${Math.max(0, sG - edge2)}, ${Math.max(0, sB - edge2)}, ${surfaceOpacity})`,
    );

    ctx.fillStyle = sphereShading;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fill();

    // 3. Telemetry Wireframe Rings
    ctx.lineWidth = 0.8;
    ctx.strokeStyle = `rgba(${cR}, ${cG}, ${cB}, 0.12)`;
    [-40, 0, 40].forEach((lat) => {
      ctx.beginPath();
      for (let lon = -180; lon <= 180; lon += 5) {
        const p = project(lat, lon);
        if (p.z > 0) {
          ctx.lineTo(p.x, p.y);
        } else {
          ctx.moveTo(p.x, p.y);
        }
      }
      ctx.stroke();
    });

    // 4. Draw Continent Matrix Dots (Opposite Color of Surface)
    dotsData.forEach((dot) => {
      const p = project(dot.lat, dot.lon);
      if (p.z > 0) {
        const alpha = Math.max(
          0.15,
          (p.z / radius) * (dot.isLand ? 0.95 : 0.2),
        );
        const dotSize = Math.max(1, (p.z / radius) * (dot.isLand ? 1.9 : 1.1));

        ctx.fillStyle = `rgba(${cR}, ${cG}, ${cB}, ${alpha})`;

        ctx.beginPath();
        ctx.arc(p.x, p.y, dotSize, 0, Math.PI * 2);
        ctx.fill();
      }
    });

    // 5. Draw Animated Cyber Defense Laser Arcs
    const time = Date.now() * 0.002;
    cyberArcs.forEach((arc, i) => {
      const p1 = project(arc.from.lat, arc.from.lon);
      const p2 = project(arc.to.lat, arc.to.lon);

      if (p1.z > -radius * 0.2 || p2.z > -radius * 0.2) {
        const midLat = (arc.from.lat + arc.to.lat) / 2;
        const midLon = (arc.from.lon + arc.to.lon) / 2;
        const pMid = project(midLat, midLon, radius * 1.24);

        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.quadraticCurveTo(pMid.x, pMid.y, p2.x, p2.y);
        ctx.strokeStyle = "rgba(230, 0, 0, 0.65)";
        ctx.lineWidth = 1.6;
        ctx.stroke();

        // Traveling Photon Pulse
        const t = (time + i * 0.3) % 1;
        const qx =
          (1 - t) * (1 - t) * p1.x + 2 * (1 - t) * t * pMid.x + t * t * p2.x;
        const qy =
          (1 - t) * (1 - t) * p1.y + 2 * (1 - t) * t * pMid.y + t * t * p2.y;

        ctx.fillStyle = "#ff1a1a";
        ctx.shadowColor = "#ff1a1a";
        ctx.shadowBlur = 8;
        ctx.beginPath();
        ctx.arc(qx, qy, 2.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;
      }
    });

    // 6. Draw Cyber Security Target Nodes & Radar Ripples
    const projectedPositions = [];
    locationMarkers.forEach((node, idx) => {
      const p = project(node.lat, node.lon);
      const isFront = p.z > -radius * 0.15;

      if (isFront) {
        const pulse = (time * 2 + idx * 0.4) % 1;
        const pulseRadius = 5 + pulse * 14;
        const pulseAlpha = Math.max(0, 1 - pulse) * (p.z > 0 ? 0.85 : 0.3);

        // Radar ripple
        ctx.strokeStyle = "#E60000";
        ctx.lineWidth = 1.6;
        ctx.globalAlpha = pulseAlpha;
        ctx.beginPath();
        ctx.arc(p.x, p.y, pulseRadius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1.0;

        // Core Node
        ctx.fillStyle = "#E60000";
        ctx.shadowColor = "#E60000";
        ctx.shadowBlur = 10;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;

        projectedPositions.push({
          ...node,
          x: (p.x / width) * 100,
          y: (p.y / height) * 100,
          z: p.z,
          visible: p.z > 0,
        });
      }
    });

    setActiveLocations(projectedPositions);
  }, [rotation, isDark, dotsData]);

  // Drag Handlers
  const handleMouseDown = (e) => {
    isDragging.current = true;
    dragStart.current = {
      x: e.clientX,
      y: e.clientY,
      phi: rotation.phi,
      theta: rotation.theta,
    };
  };

  const handleMouseMove = (e) => {
    if (!isDragging.current) return;
    const dx = e.clientX - dragStart.current.x;
    const dy = e.clientY - dragStart.current.y;
    setRotation({
      phi: dragStart.current.phi + dx * 0.007,
      theta: Math.min(
        Math.max(dragStart.current.theta + dy * 0.007, -0.6),
        0.6,
      ),
    });
  };

  const handleMouseUp = () => {
    isDragging.current = false;
  };

  return (
    <div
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

      {/* 3D TRANSLUCENT RED FLOATING COUNTRY BADGES */}
      <div className="absolute inset-0 pointer-events-none overflow-hidden">
        {activeLocations.map((loc) => {
          if (!loc.visible) return null;
          const scale = 0.82 + (loc.z / 180) * 0.28;
          const opacity = Math.min(1, Math.max(0, loc.z / 50));

          return (
            <div
              key={loc.name}
              style={{
                left: `${loc.x}%`,
                top: `${loc.y}%`,
                transform: `translate(-50%, -125%) scale(${scale})`,
                opacity: opacity,
              }}
              className="absolute flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#E60000]/25 dark:bg-[#E60000]/35 text-white border border-[#E60000]/50 shadow-md shadow-[#E60000]/20 backdrop-blur-md transition-transform duration-75"
            >
              <div className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
              <div className="flex flex-col">
                <span className="text-[10px] font-black tracking-wider leading-none text-white">
                  {loc.name}
                </span>
                <span className="text-[7.5px] font-mono text-[#E60000] dark:text-white/80 leading-none mt-0.5">
                  {loc.code}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Outer Orbit Hologram Ring */}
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
              <div className="w-1.5 h-1.5 rounded-full bg-[#E60000] animate-pulse" />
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
