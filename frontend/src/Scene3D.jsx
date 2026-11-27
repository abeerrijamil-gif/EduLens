
import { useRef, useState } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import {
  OrbitControls,
  Environment,
  ContactShadows,
  Html,
  Line
} from "@react-three/drei";

const DEFAULT_COLOR = "#28b8b0";

function getPosition(value, fallback = [0, 0, 0]) {
  if (
    Array.isArray(value) &&
    value.length >= 3 &&
    value.every((n) => Number.isFinite(Number(n)))
  ) {
    return value.map(Number);
  }
  return fallback;
}

function AnimatedComponent({
  component,
  exploded,
  selected,
  onSelect
}) {
  const groupRef = useRef();

  const geometry = component.geometry || {};
  const material = component.material || {};
  const animation = component.animation || {};

  const type = String(geometry.type || "box").toLowerCase();

  const dimensions = Array.isArray(geometry.dimensions)
    ? geometry.dimensions
    : [0.8, 0.8, 0.8];

  const position = getPosition(component.position);
  const explodedPosition = getPosition(
    component.exploded_position,
    position
  );

  const targetPosition = exploded
    ? explodedPosition
    : position;

  const rotation = getPosition(component.rotation);
  const color = material.color || DEFAULT_COLOR;

  const size = (index, fallback) => {
    const value = Number(dimensions[index]);
    return Number.isFinite(value) && value > 0
      ? Math.min(value, 5)
      : fallback;
  };

  useFrame((state, delta) => {
    if (!groupRef.current) return;

    const group = groupRef.current;

    group.position.lerp(
      {
        x: targetPosition[0],
        y: targetPosition[1],
        z: targetPosition[2]
      },
      Math.min(1, delta * 4)
    );

    const axis = ["x", "y", "z"].includes(animation.axis)
      ? animation.axis
      : "y";

    const speed = Number(animation.speed) || 0;
    const amplitude = Number(animation.amplitude) || 0;

    if (animation.type === "rotation") {
      group.rotation[axis] += speed * delta;
    }

    if (animation.type === "oscillation") {
      const index = axis === "x" ? 0 : axis === "y" ? 1 : 2;

      group.position[axis] =
        targetPosition[index] +
        Math.sin(state.clock.elapsedTime * speed) * amplitude;
    }
  });

  function Geometry() {
    switch (type) {
      case "sphere":
        return (
          <sphereGeometry args={[size(0, 0.5), 32, 32]} />
        );

      case "cylinder":
        return (
          <cylinderGeometry
            args={[
              size(0, 0.5),
              size(1, 0.5),
              size(2, 1),
              32
            ]}
          />
        );

      case "cone":
        return (
          <coneGeometry
            args={[size(0, 0.5), size(1, 1), 32]}
          />
        );

      case "torus":
        return (
          <torusGeometry
            args={[
              size(0, 0.5),
              size(1, 0.12),
              16,
              48
            ]}
          />
        );

      case "box":
      default:
        return (
          <boxGeometry
            args={[
              size(0, 0.8),
              size(1, 0.8),
              size(2, 0.8)
            ]}
          />
        );
    }
  }

  return (
    <group
      ref={groupRef}
      position={targetPosition}
      rotation={rotation}
      onClick={(event) => {
        event.stopPropagation();
        onSelect(component);
      }}
    >
      <mesh castShadow receiveShadow>
        <Geometry />
        <meshStandardMaterial
          color={selected ? "#f0a94b" : color}
          metalness={material.metalness ?? 0.4}
          roughness={material.roughness ?? 0.35}
        />
      </mesh>

      {selected && component.name && (
        <Html
          position={[0, size(1, 0.8) / 2 + 0.3, 0]}
          center
          distanceFactor={8}
          style={{
            color: "#173b50",
            fontSize: "13px",
            fontWeight: "700",
            whiteSpace: "nowrap",
            background: "white",
            padding: "5px 9px",
            borderRadius: "6px",
            boxShadow: "0 2px 8px rgba(0,0,0,0.12)",
            pointerEvents: "none"
          }}
        >
          {component.name}
        </Html>
      )}
    </group>
  );
}

function ModelScene({
  sceneData,
  exploded,
  selectedId,
  onSelect
}) {
  const components = Array.isArray(sceneData?.components)
    ? sceneData.components
    : [];

  return (
    <>
      <ambientLight intensity={1.5} />

      <directionalLight
        position={[5, 7, 5]}
        intensity={2}
        castShadow
      />

      <pointLight
        position={[-4, 3, -4]}
        intensity={0.6}
      />

      {components.map((component, index) => {
        const assembled = getPosition(component.position);
        const separated = getPosition(
          component.exploded_position,
          assembled
        );

        const hasSeparation = separated.some(
          (value, i) => Math.abs(value - assembled[i]) > 0.02
        );

        const id = component.id || `${component.name}-${index}`;

        return (
          <group key={id}>
            {exploded && hasSeparation && (
              <Line
                points={[assembled, separated]}
                color="#48a9a5"
                lineWidth={1.5}
                dashed
                dashSize={0.08}
                gapSize={0.04}
              />
            )}

            <AnimatedComponent
              component={component}
              exploded={exploded}
              selected={selectedId === id}
              onSelect={onSelect}
            />
          </group>
        );
      })}

      <ContactShadows
        position={[0, -1.5, 0]}
        opacity={0.25}
        scale={8}
        blur={2}
      />

      <Environment preset="city" />

      <OrbitControls
        enableZoom
        enablePan
        minDistance={2}
        maxDistance={15}
      />
    </>
  );
}

export default function Scene3D({ sceneData }) {
  const [exploded, setExploded] = useState(true);
  const [selectedPart, setSelectedPart] = useState(null);

  const components = Array.isArray(sceneData?.components)
    ? sceneData.components
    : [];

  if (components.length === 0) return null;

  const selectedIndex = selectedPart
    ? components.findIndex((component, index) =>
        (component.id || `${component.name}-${index}`) === selectedPart
      )
    : -1;

  const selectedComponent =
    selectedIndex >= 0 ? components[selectedIndex] : null;

  return (
    <div
      style={{
        width: "100%",
        marginTop: "20px",
        borderRadius: "16px",
        overflow: "hidden",
        background: "#edf7f8",
        border: "1px solid #d8e9e9"
      }}
    >
      <div
        style={{
          padding: "14px 16px",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "10px",
          flexWrap: "wrap",
          background: "#ffffff"
        }}
      >
        <div>
          <div style={{ fontWeight: "700", color: "#173b50" }}>
            {sceneData.model_name || "3D Model"}
          </div>
          <div style={{ fontSize: "12px", color: "#78909c", marginTop: "4px" }}>
            Select a component to explore it
          </div>
        </div>

        <div style={{ display: "flex", gap: "8px" }}>
          <button
            onClick={() => {
              setExploded(false);
              setSelectedPart(null);
            }}
            style={{
              padding: "9px 12px",
              border: "none",
              borderRadius: "8px",
              cursor: "pointer",
              background: !exploded ? "#28b8b0" : "#e8f1f2",
              color: !exploded ? "#ffffff" : "#31566a"
            }}
          >
            Assembled
          </button>

          <button
            onClick={() => {
              setExploded(true);
              setSelectedPart(null);
            }}
            style={{
              padding: "9px 12px",
              border: "none",
              borderRadius: "8px",
              cursor: "pointer",
              background: exploded ? "#28b8b0" : "#e8f1f2",
              color: exploded ? "#ffffff" : "#31566a"
            }}
          >
            Exploded
          </button>
        </div>
      </div>

      <div style={{ width: "100%", height: "420px" }}>
        <Canvas
          camera={{ position: [4, 4, 6], fov: 45 }}
          shadows
        >
          <color attach="background" args={["#edf7f8"]} />

          <ModelScene
            sceneData={sceneData}
            exploded={exploded}
            selectedId={selectedPart}
            onSelect={(component) => {
              const index = components.indexOf(component);
              setSelectedPart(
                component.id || `${component.name}-${index}`
              );
            }}
          />
        </Canvas>
      </div>

      <div
        style={{
          background: "#ffffff",
          padding: "14px 16px",
          borderTop: "1px solid #d8e9e9"
        }}
      >
        <div style={{
          fontSize: "13px",
          fontWeight: "700",
          color: "#173b50",
          marginBottom: "10px"
        }}>
          Components ({components.length})
        </div>

        <div style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(135px, 1fr))",
          gap: "8px"
        }}>
          {components.map((component, index) => {
            const id = component.id || `${component.name}-${index}`;
            const active = selectedPart === id;

            return (
              <button
                key={id}
                onClick={() => setSelectedPart(active ? null : id)}
                style={{
                  textAlign: "left",
                  padding: "10px",
                  borderRadius: "9px",
                  border: active
                    ? "1px solid #28b8b0"
                    : "1px solid #e1ebec",
                  background: active ? "#e8f8f6" : "#ffffff",
                  color: "#31566a",
                  cursor: "pointer",
                  fontSize: "13px",
                  fontWeight: active ? "700" : "500"
                }}
              >
                <span style={{ color: "#28a9a3", marginRight: "7px" }}>
                  {String(index + 1).padStart(2, "0")}
                </span>
                {component.name || `Component ${index + 1}`}
              </button>
            );
          })}
        </div>
      </div>

      {selectedComponent && (
        <div
          style={{
            padding: "15px",
            background: "#f7fbfb",
            borderTop: "1px solid #d8e9e9"
          }}
        >
          <div style={{
            fontWeight: "700",
            color: "#173b50",
            marginBottom: "6px"
          }}>
            {selectedComponent.name}
          </div>

          <div style={{
            color: "#607d8b",
            fontSize: "14px",
            lineHeight: "1.6"
          }}>
            {selectedComponent.function || "No description available."}
          </div>

          <button
            onClick={() => setSelectedPart(null)}
            style={{
              marginTop: "10px",
              border: "none",
              background: "#e8f1f2",
              color: "#31566a",
              padding: "7px 12px",
              borderRadius: "7px",
              cursor: "pointer"
            }}
          >
            Close
          </button>
        </div>
      )}

      {sceneData.visualization_notes && (
        <div style={{
          padding: "12px 16px",
          fontSize: "12px",
          color: "#607d8b",
          background: "#ffffff"
        }}>
          {sceneData.visualization_notes}
        </div>
      )}
    </div>
  );
}
