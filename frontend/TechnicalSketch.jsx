import { Suspense, useMemo } from "react";
import { Canvas } from "@react-three/fiber";
import { Html, Line, OrbitControls, useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { clone as cloneSkeleton } from "three/examples/jsm/utils/SkeletonUtils.js";
import "./TechnicalSketch.css";

const GENERIC_NAMES = /^(mesh|object|node|group|model|primitive|default|root)[_ .-]*\d*$/i;

function readableName(value) {
  return String(value || "")
    .replace(/[_-]+/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/\s+/g, " ")
    .trim();
}

function buildTechnicalMaterial(object) {
  object.traverse((node) => {
    if (!node.isMesh) return;
    node.material = new THREE.MeshBasicMaterial({
      color: "#247f83",
      wireframe: true,
      transparent: true,
      opacity: 0.88,
      depthWrite: false
    });
    node.castShadow = false;
    node.receiveShadow = false;
  });
}

function ExternalTechnicalDrawing({ url, selectedPart, onSelectPart }) {
  const { scene } = useGLTF(url);

  const { object, callouts, center } = useMemo(() => {
    const clone = cloneSkeleton(scene);
    clone.updateMatrixWorld(true);

    const bounds = new THREE.Box3().setFromObject(clone);
    const size = new THREE.Vector3();
    const midpoint = new THREE.Vector3();
    bounds.getSize(size);
    bounds.getCenter(midpoint);

    const maxDimension = Math.max(size.x, size.y, size.z, 0.001);
    const fitScale = 2.8 / maxDimension;

    clone.position.sub(midpoint);
    clone.scale.setScalar(fitScale);
    clone.updateMatrixWorld(true);

    const found = [];
    clone.traverse((node) => {
      if (!node.isMesh) return;
      const label = readableName(node.name);
      if (!label || GENERIC_NAMES.test(label)) return;

      const box = new THREE.Box3().setFromObject(node);
      if (box.isEmpty()) return;
      const point = new THREE.Vector3();
      box.getCenter(point);
      found.push({ id: node.uuid, label, point: point.toArray() });
    });

    // Keep the callouts useful and avoid a wall of labels on dense models.
    const unique = [];
    const seen = new Set();
    for (const item of found) {
      const key = item.label.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      unique.push(item);
      if (unique.length === 6) break;
    }

    buildTechnicalMaterial(clone);
    return {
      object: clone,
      callouts: unique,
      center: [0, 0, 0],
    };
  }, [scene]);

  return (
    <group position={center}>
      <primitive object={object} />
      {callouts.map((item, index) => {
        const direction = index % 2 === 0 ? 1 : -1;
        const anchor = new THREE.Vector3(...item.point);
        const labelPoint = [
          anchor.x + direction * (0.55 + (index % 3) * 0.12),
          anchor.y + (index % 2 === 0 ? 0.22 : -0.22),
          anchor.z
        ];
        const active = false;
        return (
          <group key={item.id}>
            <Line
              points={[item.point, labelPoint]}
              color={active ? "#d28b35" : "#168f89"}
              lineWidth={1.4}
            />
            <mesh position={item.point}>
              <sphereGeometry args={[0.025, 10, 10]} />
              <meshBasicMaterial color={active ? "#d28b35" : "#168f89"} />
            </mesh>
            <Html position={labelPoint} center distanceFactor={7}>
              <span
                className={`technical-callout ${active ? "is-active" : ""}`}
                title={item.label}
              >
                {item.label}
              </span>
            </Html>
          </group>
        );
      })}
    </group>
  );
}

function TechnicalScene({ url, selectedPart, onSelectPart }) {
  return (
    <>
      <color attach="background" args={["#fbfefe"]} />
      <ambientLight intensity={1.2} />
      <directionalLight position={[4, 6, 5]} intensity={0.7} />
      <Suspense fallback={null}>
        <ExternalTechnicalDrawing
          url={url}
          selectedPart={selectedPart}
          onSelectPart={onSelectPart}
        />
      </Suspense>
      <OrbitControls
        makeDefault
        enableDamping
        dampingFactor={0.08}
        enablePan={false}
        minDistance={2.5}
        maxDistance={9}
      />
    </>
  );
}

export default function TechnicalSketch({
  sceneData,
  selectedPart,
  onSelectPart,
  language = "en"
}) {
  const url = sceneData?.external_model?.model_url;
const technicalSketch = sceneData?.technical_sketch;
  const isArabic = language === "ar";

  return (
    <section className="technical-sketch-card" dir={isArabic ? "rtl" : "ltr"}>
      <header className="technical-sketch-header">
        <div>
          <p className="technical-sketch-kicker">EDULENS · ENGINEERING VIEW</p>
          <h3>{isArabic ? "الرسم التقني" : "Technical Sketch"}</h3>
          <p className="technical-sketch-subtitle">
            {isArabic
              ? "رسم خطّي مستخرج من نفس المجسم ثلاثي الأبعاد"
              : "Line drawing generated from the same 3D model"}
          </p>
        </div>
        <span className="technical-sketch-tag">{isArabic ? "نفس المجسم" : "SAME MODEL"}</span>
      </header>

      {technicalSketch ? (
  <div className="technical-sketch-image">
    <img
      src={technicalSketch}
      alt={isArabic ? "رسم تقني توضيحي" : "AI technical illustration"}
    />
  </div>
) : url ? (
  <div className="technical-sketch-canvas">
          <Canvas camera={{ position: [3.8, 2.8, 4.2], fov: 38 }} dpr={[1, 1.7]}>
            <TechnicalScene
              url={url}
              selectedPart={selectedPart}
              onSelectPart={onSelectPart}
            />
          </Canvas>
        </div>
      ) : (
        <div className="technical-sketch-empty">
          {isArabic
            ? "لا يتوفر ملف مجسم خارجي لإنشاء الرسم التقني المطابق."
            : "A matching external 3D model is not available for this sketch."}
        </div>
      )}
      <footer className="technical-sketch-footer">
        {isArabic
          ? "اسحب لتدوير الرسم، واستخدم التكبير لفحص التفاصيل. تظهر التسميات فقط للأجزاء المسماة داخل ملف المجسم."
          : "Drag to rotate and zoom to inspect. Labels appear only for parts named in the model file."}
      </footer>
    </section>
  );
}
