import { Suspense, useMemo, useState, useEffect } from "react";
import { Canvas } from "@react-three/fiber";
import { OrbitControls, useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { clone as cloneSkeleton } from "three/examples/jsm/utils/SkeletonUtils.js";
import "./TechnicalSketch.css";

const GENERIC_NAMES =
  /^(mesh|object|node|group|model|primitive|default|root)[_ .-]*\d*$/i;
const MAX_PARTS = 12;

function readableName(value) {
  return String(value || "")
    .replace(/[_-]+/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/\s+/g, " ")
    .trim();
}

function prepareModel(scene) {
  const clone = cloneSkeleton(scene);
  clone.updateMatrixWorld(true);

  const bounds = new THREE.Box3().setFromObject(clone);
  const size = new THREE.Vector3();
  const midpoint = new THREE.Vector3();
  bounds.getSize(size);
  bounds.getCenter(midpoint);

  const maxDimension = Math.max(size.x, size.y, size.z, 0.001);
  clone.position.sub(midpoint);
  clone.scale.setScalar(2.15 / maxDimension);
  clone.updateMatrixWorld(true);

  const parts = [];
  const seen = new Set();

  clone.traverse((node) => {
    if (!node.isMesh) return;
    const label = readableName(node.name);

    if (
      !label ||
      GENERIC_NAMES.test(label) ||
      /^laptop convertible flip \d+$/i.test(label)
    ) return;

    const key = label.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);

    const box = new THREE.Box3().setFromObject(node);
    if (box.isEmpty()) return;
    const center = new THREE.Vector3();
    box.getCenter(center);

    parts.push({ id: node.uuid, label, point: center.toArray(), node });
  });

  parts.splice(MAX_PARTS);

  clone.traverse((node) => {
    if (!node.isMesh) return;
    const original = Array.isArray(node.material) ? node.material : [node.material];
    node.material = original.map(() =>
      new THREE.MeshBasicMaterial({
        color: "#247f83",
        wireframe: true,
        transparent: true,
        opacity: 0.82,
        depthWrite: false
      })
    );
  });

  return { clone, parts };
}

function ModelDrawing({ model, selected }) {
  const { clone, parts } = model;
  return (
    <group>
      <primitive object={clone} />
      {parts.map((part) => {
        const active = selected === part.id;
        return (
          <mesh key={part.id} position={part.point}>
            <sphereGeometry args={[active ? 0.055 : 0.035, 10, 10]} />
            <meshBasicMaterial color={active ? "#d99a35" : "#168f89"} />
          </mesh>
        );
      })}
    </group>
  );
}

function Scene({ model, selected }) {
  return (
    <>
      <color attach="background" args={["#fbfefe"]} />
      <ambientLight intensity={1.2} />
      <Suspense fallback={null}>
        <ModelDrawing model={model} selected={selected} />
      </Suspense>
      <OrbitControls
        makeDefault
        enableDamping
        dampingFactor={0.08}
        enablePan={false}
        minDistance={2.4}
        maxDistance={8}
      />
    </>
  );
}

function PartsLegend({ parts, selected, onSelect, language }) {
  const isArabic = language === "ar";
  return (
    <aside className="technical-parts-legend">
      <div className="technical-parts-legend-heading">
        <h4>{isArabic ? "أجزاء المجسم" : "Model components"}</h4>
        <span>{parts.length}</span>
      </div>
      {parts.length ? (
        <div className="technical-parts-grid">
          {parts.map((part, index) => (
            <button
              key={part.id}
              type="button"
              className={`technical-part-item ${selected === part.id ? "active" : ""}`}
              onClick={() => onSelect(part.id)}
              aria-pressed={selected === part.id}
            >
              <span className="technical-part-number">{index + 1}</span>
              <span className="technical-part-name">{part.label}</span>
              <span className="technical-part-select">
                {selected === part.id
                  ? (isArabic ? "محدد" : "Selected")
                  : (isArabic ? "تحديد" : "Select")}
              </span>
            </button>
          ))}
        </div>
      ) : (
        <p className="technical-parts-empty">
          {isArabic ? "لم يتم العثور على أسماء أجزاء واضحة." : "No named components were found."}
        </p>
      )}
    </aside>
  );
}

function LoadedTechnicalSketch({ url, language }) {
  const isArabic = language === "ar";
  const { scene } = useGLTF(url);
  const [selected, setSelected] = useState(null);

  const model = useMemo(() => (scene ? prepareModel(scene) : null), [scene]);

  useEffect(() => {
    if (!model) return;
    model.clone.traverse((node) => {
      if (!node.isMesh) return;
      const materials = Array.isArray(node.material) ? node.material : [node.material];
      materials.forEach((material) => {
        material.color.set("#247f83");
        material.wireframe = true;
      });
    });

    const selectedPart = model.parts.find((part) => part.id === selected);
    if (selectedPart) {
      const mats = Array.isArray(selectedPart.node.material)
        ? selectedPart.node.material
        : [selectedPart.node.material];
      mats.forEach((material) => material.color.set("#d99a35"));
    }
  }, [model, selected]);

  if (!model) return null;

  return (
    <section className="technical-sketch-card" dir={isArabic ? "rtl" : "ltr"}>
      <header className="technical-sketch-header">
        <div>
          <p className="technical-sketch-kicker">EDULENS · ENGINEERING VIEW</p>
          <h3>{isArabic ? "الرسم التقني" : "Technical Sketch"}</h3>
          <p className="technical-sketch-subtitle">
            {isArabic
              ? "اختاري اسم قطعة من القائمة لتحديدها في المجسم"
              : "Choose a component from the list to highlight it"}
          </p>
        </div>
        <span className="technical-sketch-badge">
          {isArabic ? "عرض ثلاثي الأبعاد" : "3D VIEW"}
        </span>
      </header>

      <div className="technical-sketch-content">
        <div className="technical-sketch-canvas">
          <Canvas
            camera={{ position: [3.4, 2.45, 4.1], fov: 34 }}
            dpr={[1, 1.5]}
            gl={{ antialias: true }}
          >
            <Scene model={model} selected={selected} />
          </Canvas>
          <div className="technical-canvas-hint">
            {isArabic ? "اسحبي للتدوير · استخدمي التكبير" : "Drag to rotate · Pinch to zoom"}
          </div>
        </div>
        <PartsLegend
          parts={model.parts}
          selected={selected}
          onSelect={setSelected}
          language={language}
        />
      </div>

      <footer className="technical-sketch-footer">
        {isArabic
          ? "يمكنك تدوير المجسم واستعراض أجزائه من القائمة."
          : "Rotate the model and inspect components using the list."}
      </footer>
    </section>
  );
}

export default function TechnicalSketch({ sceneData, language = "en" }) {
  const url = sceneData?.external_model?.model_url;
  const isArabic = language === "ar";

  if (!url) {
    return (
      <section className="technical-sketch-card">
        {isArabic ? "لا يتوفر مجسم ثلاثي الأبعاد." : "3D model unavailable."}
      </section>
    );
  }

  return <LoadedTechnicalSketch url={url} language={language} />;
}
