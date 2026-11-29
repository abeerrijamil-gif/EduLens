import { useMemo } from "react";

const clamp = (value, min, max) => Math.min(Math.max(value, min), max);
const safePosition = (value, fallback = [0, 0, 0]) =>
  Array.isArray(value) && value.length >= 3 && value.slice(0, 3).every((n) => Number.isFinite(Number(n)))
    ? value.slice(0, 3).map(Number)
    : fallback;

/** A lightweight SVG technical/exploded drawing generated from the same scene3d JSON as the 3D view. */
export default function TechnicalSketch({ sceneData, exploded, selectedPart, onSelectPart, language = "en" }) {
  const components = Array.isArray(sceneData?.components) ? sceneData.components : [];
  const ar = language === "ar";

  const layout = useMemo(() => {
    if (!components.length) return [];
    const positions = components.map((part) => safePosition(exploded ? part.exploded_position : part.position, safePosition(part.position)));
    const xs = positions.map((p) => p[0] + p[2] * 0.28);
    const ys = positions.map((p) => p[1] - p[2] * 0.18);
    const minX = Math.min(...xs), maxX = Math.max(...xs);
    const minY = Math.min(...ys), maxY = Math.max(...ys);
    const spanX = Math.max(maxX - minX, 1.4), spanY = Math.max(maxY - minY, 1.4);
    const scale = Math.min(520 / spanX, 270 / spanY);
    return components.map((part, index) => {
      const id = part.id || `${part.name || "part"}-${index}`;
      const x = 360 + (xs[index] - (minX + maxX) / 2) * scale;
      const y = 190 - (ys[index] - (minY + maxY) / 2) * scale;
      const dims = part.geometry?.dimensions || [0.8, 0.8, 0.8];
      const radius = clamp(Math.max(Number(dims[0]) || 0.8, Number(dims[1]) || 0.8) * scale * 0.23, 13, 39);
      return { part, id, x, y, radius };
    });
  }, [components, exploded]);

  if (!components.length) return null;

  return (
    <section className="edulens-visual-panel" aria-label={ar ? "الرسم الهندسي" : "Technical sketch"}>
      <div className="edulens-visual-heading">
        <div>
          <span className="edulens-visual-kicker">EDULENS / 2D</span>
          <h3>{ar ? "الرسم الهندسي التوضيحي" : "Technical Sketch"}</h3>
          <p>{ar ? "اختر أي جزء لعرض وظيفته وتحديده في المجسم ثلاثي الأبعاد." : "Select a component to highlight it in the 3D model."}</p>
        </div>
        <span className="edulens-view-state">{exploded ? (ar ? "منفصل" : "EXPLODED") : (ar ? "مجمّع" : "ASSEMBLED")}</span>
      </div>
      <div className="edulens-sketch-canvas">
        <svg viewBox="0 0 720 380" role="img" aria-label={ar ? "رسم مكونات الجسم" : "Object component drawing"}>
          <defs>
            <pattern id="edulens-grid" width="24" height="24" patternUnits="userSpaceOnUse">
              <path d="M 24 0 L 0 0 0 24" fill="none" stroke="#dcebed" strokeWidth="0.8" />
            </pattern>
            <marker id="edulens-arrow" markerWidth="7" markerHeight="7" refX="5" refY="3" orient="auto">
              <path d="M0,0 L6,3 L0,6" fill="none" stroke="#269f9a" strokeWidth="1" />
            </marker>
          </defs>
          <rect width="720" height="380" fill="url(#edulens-grid)" />
          <path d="M35 330 H685" stroke="#b8d2d5" strokeDasharray="4 6" />
          {layout.map(({ part, id, x, y, radius }, index) => {
            const active = selectedPart === id;
            const assembled = safePosition(part.position);
            const separated = safePosition(part.exploded_position, assembled);
            const isSeparated = separated.some((v, i) => Math.abs(v - assembled[i]) > 0.02);
            const label = part.name || `${ar ? "مكوّن" : "Component"} ${index + 1}`;
            return (
              <g key={id} className={`edulens-sketch-part ${active ? "is-selected" : ""}`} onClick={() => onSelectPart?.(id)} role="button" tabIndex="0" aria-label={label} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") onSelectPart?.(id); }}>
                {exploded && isSeparated && <path d={`M360 190 L${x} ${y}`} className="edulens-sketch-leader" markerEnd="url(#edulens-arrow)" />}
                <circle cx={x} cy={y} r={radius + 5} className="edulens-sketch-halo" />
                <circle cx={x} cy={y} r={radius} className="edulens-sketch-shape" />
                <path d={`M${x - radius * .62} ${y} H${x + radius * .62} M${x} ${y - radius * .62} V${y + radius * .62}`} className="edulens-sketch-detail" />
                <path d={`M${x} ${y - radius - 7} L${x} ${y - radius - 20}`} className="edulens-sketch-label-line" />
                <text x={x} y={y - radius - 25} textAnchor="middle" className="edulens-sketch-label">{label.length > 22 ? `${label.slice(0, 20)}…` : label}</text>
                <circle cx={x + radius * .72} cy={y - radius * .72} r="10" className="edulens-sketch-number" />
                <text x={x + radius * .72} y={y - radius * .72 + 3.5} textAnchor="middle" className="edulens-sketch-number-text">{index + 1}</text>
              </g>
            );
          })}
          <text x="24" y="358" className="edulens-sketch-caption">{sceneData.model_name || "EDULENS OBJECT STUDY"}</text>
          <text x="696" y="358" textAnchor="end" className="edulens-sketch-caption">{ar ? "رسم توضيحي مبسّط" : "SCHEMATIC / NOT TO SCALE"}</text>
        </svg>
      </div>
      <div className="edulens-sketch-legend">{ar ? "اضغط على أي مكوّن لتحديده" : "Select a numbered component to explore it"}</div>
    </section>
  );
}
