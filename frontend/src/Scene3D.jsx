
import { Suspense, useRef, useState, useEffect, useMemo } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import {
  OrbitControls,
  Environment,
  ContactShadows,
  Html,
  Line,
  useGLTF
} from "@react-three/drei";
import * as THREE from "three";

const DEFAULT_COLOR = "#28b8b0";

const clamp = (value, min, max) =>
  Math.min(Math.max(value, min), max);

function getPosition(value, fallback = [0, 0, 0]) {
  if (
    Array.isArray(value) &&
    value.length >= 3 &&
    value.every((n) => Number.isFinite(Number(n)))
  ) {
    return value.slice(0, 3).map(Number);
  }

  return [...fallback];
}

function getDimensions(component) {
  const geometry = component.geometry || {};
  const dimensions = Array.isArray(geometry.dimensions)
    ? geometry.dimensions
    : [0.8, 0.8, 0.8];

  return [
    clamp(Number(dimensions[0]) || 0.8, 0.05, 5),
    clamp(Number(dimensions[1]) || 0.8, 0.05, 5),
    clamp(Number(dimensions[2]) || 0.8, 0.05, 5)
  ];
}

function getGeometry(component) {
  const geometry = component.geometry || {};
  const type = String(geometry.type || "box").toLowerCase();
  const [x, y, z] = getDimensions(component);

  switch (type) {
    case "sphere":
      return <sphereGeometry args={[x, 40, 32]} />;

    case "cylinder":
      return (
        <cylinderGeometry
          args={[x, y, z, 40, 1]}
        />
      );

    case "cone":
      return <coneGeometry args={[x, y, 40]} />;

    case "torus":
      return (
        <torusGeometry
          args={[x, y, 20, 64]}
        />
      );

    case "box":
    default:
      return <boxGeometry args={[x, y, z]} />;
  }
}

function AnimatedComponent({
  component,
  exploded,
  selected,
  onSelect
}) {
  const groupRef = useRef();

  const material = component.material || {};
  const animation = component.animation || {};

  const position = getPosition(component.position);
  const explodedPosition = getPosition(
    component.exploded_position,
    position
  );

  const targetPosition = exploded
    ? explodedPosition
    : position;

  const rotation = getPosition(component.rotation);
  const dimensions = getDimensions(component);

  const color = material.color || DEFAULT_COLOR;

  useEffect(() => {
    if (!groupRef.current) return;

    groupRef.current.position.set(...position);
    groupRef.current.rotation.set(...rotation);
  }, []);

  useFrame((state, delta) => {
    const group = groupRef.current;
    if (!group) return;

    const smoothness = 1 - Math.exp(-5 * delta);

    group.position.x = THREE.MathUtils.lerp(
      group.position.x,
      targetPosition[0],
      smoothness
    );

    group.position.y = THREE.MathUtils.lerp(
      group.position.y,
      targetPosition[1],
      smoothness
    );

    group.position.z = THREE.MathUtils.lerp(
      group.position.z,
      targetPosition[2],
      smoothness
    );

    const axis = ["x", "y", "z"].includes(animation.axis)
      ? animation.axis
      : "y";

    const speed = Number(animation.speed) || 0;
    const amplitude = clamp(
      Number(animation.amplitude) || 0,
      0,
      2
    );

    if (animation.type === "rotation") {
      group.rotation[axis] += speed * delta;
    }

    if (animation.type === "oscillation") {
      const axisIndex = axis === "x" ? 0 : axis === "y" ? 1 : 2;
      const base = targetPosition[axisIndex];
      group.position[axis] = THREE.MathUtils.lerp(
        group.position[axis],
        base + Math.sin(state.clock.elapsedTime * speed) * amplitude,
        smoothness
      );
    }
  });

  return (
    <group
      ref={groupRef}
      onClick={(event) => {
        event.stopPropagation();
        onSelect(component);
      }}
    >
      <mesh
        castShadow
        receiveShadow
      >
        {getGeometry(component)}

        <meshStandardMaterial
          color={selected ? "#ffb84d" : color}
          metalness={clamp(Number(material.metalness ?? 0.4), 0, 1)}
          roughness={clamp(Number(material.roughness ?? 0.35), 0, 1)}
          emissive={selected ? "#5c3210" : "#000000"}
          emissiveIntensity={selected ? 0.18 : 0}
        />
      </mesh>

      {selected && (
        <Html
          position={[0, dimensions[1] / 2 + 0.25, 0]}
          center
          distanceFactor={8}
          style={{
            color: "#173b50",
            fontSize: "13px",
            fontWeight: "700",
            whiteSpace: "nowrap",
            background: "white",
            padding: "6px 10px",
            borderRadius: "7px",
            boxShadow: "0 3px 12px rgba(0,0,0,0.15)",
            pointerEvents: "none"
          }}
        >
          {component.name || "Component"}
        </Html>
      )}
    </group>
  );
}


// Load and normalize a real GLB model.
// This model is displayed as a complete object; its internal parts are
// not assumed to be separable unless the asset actually provides that data.
function ExternalGLBModel({ url, exploded }) {
  const { scene } = useGLTF(url);

  const { model, position, scale, rotatingParts, movableParts, modelSize } = useMemo(() => {
    const clonedModel = scene.clone(true);
    const bounds = new THREE.Box3().setFromObject(clonedModel);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();

    bounds.getSize(size);
    bounds.getCenter(center);

    const largestDimension = Math.max(size.x, size.y, size.z, 0.001);
    const normalizedScale = 3.5 / largestDimension;
    const rotatingNodes = [];
    const movableNodes = [];

    // Each actual mesh in the downloaded GLB is treated as geometry from
    // the source asset. No substitute/procedural model is generated here.
    clonedModel.updateMatrixWorld(true);
    clonedModel.traverse((node) => {
      if (!node.isMesh) return;

      const nodeName = String(node.name || "")
        .toLowerCase()
        .replace(/[\s.-]+/g, "_");

      if (/(fan_?blade|blade|propeller|rotor)/i.test(nodeName)) {
        rotatingNodes.push({ node });
      }

      const meshBounds = new THREE.Box3().setFromObject(node);
      const meshCenter = new THREE.Vector3();
      meshBounds.getCenter(meshCenter);

      // Move each mesh away from the object's center. Convert the world
      // direction into its parent's local coordinate system so nested GLB
      // transforms remain intact.
      const worldDirection = meshCenter.clone().sub(center);
      if (worldDirection.lengthSq() < 0.000001) {
        worldDirection.set(
          node.id % 3 === 0 ? 1 : node.id % 3 === 1 ? -1 : 0,
          node.id % 2 === 0 ? 0.65 : -0.65,
          node.id % 4 < 2 ? 0.7 : -0.7
        );
      }
      worldDirection.normalize();

      const parent = node.parent;
      const parentWorldQuaternion = new THREE.Quaternion();
      if (parent) parent.getWorldQuaternion(parentWorldQuaternion);
      worldDirection.applyQuaternion(parentWorldQuaternion.invert()).normalize();

      const meshSize = new THREE.Vector3();
      meshBounds.getSize(meshSize);
      const partWeight = THREE.MathUtils.clamp(
        meshSize.length() / largestDimension,
        0.12,
        1
      );
      const distance = largestDimension * (0.22 + 0.16 * (1 - partWeight));

      movableNodes.push({
        node,
        basePosition: node.position.clone(),
        explodedPosition: node.position.clone().add(
          worldDirection.multiplyScalar(distance)
        )
      });
    });

    return {
      model: clonedModel,
      position: [
        -center.x * normalizedScale,
        -center.y * normalizedScale,
        -center.z * normalizedScale
      ],
      scale: normalizedScale,
      rotatingParts: rotatingNodes,
      movableParts: movableNodes,
      modelSize: largestDimension
    };
  }, [scene]);

  useFrame((_, delta) => {
    const smoothness = 1 - Math.exp(-4.5 * delta);

    // Slow continuous rotation only for clearly named moving parts.
    rotatingParts.forEach(({ node }) => {
      node.rotation.y += 0.35 * delta;
    });

    // Explode/reassemble the downloaded model's own meshes. If the asset
    // is a single mesh, there are no real sub-parts to separate.
    movableParts.forEach(({ node, basePosition, explodedPosition }) => {
      const target = exploded ? explodedPosition : basePosition;
      node.position.lerp(target, smoothness);
    });
  });

  return (
    <primitive
      object={model}
      position={position}
      scale={scale}
    />
  );
}

function ExternalModelScene({ modelUrl, exploded }) {
  const controlsRef = useRef();

  return (
    <>
      <ambientLight intensity={0.9} />
      <hemisphereLight
        skyColor="#ffffff"
        groundColor="#a9c4c8"
        intensity={0.8}
      />
      <directionalLight
        position={[6, 8, 6]}
        intensity={2}
        castShadow
      />
      <directionalLight position={[-5, 3, -4]} intensity={0.7} />

      <Suspense fallback={null}>
        <ExternalGLBModel url={modelUrl} exploded={exploded} />
      </Suspense>

      <ContactShadows
        position={[0, -1.5, 0]}
        opacity={0.3}
        scale={10}
        blur={2.5}
        far={5}
      />
      <Environment preset="city" />

      <OrbitControls
        ref={controlsRef}
        makeDefault
        enableDamping
        dampingFactor={0.06}
        enableZoom
        enablePan
        minDistance={1}
        maxDistance={50}
      />
    </>
  );
}

function CameraController({ components, controlsRef }) {
  const { camera, size } = useThree();

  const bounds = useMemo(() => {
    const box = new THREE.Box3();

    components.forEach((component) => {
      const dimensions = getDimensions(component);
      const half = new THREE.Vector3(
        dimensions[0] / 2,
        dimensions[1] / 2,
        dimensions[2] / 2
      );
      const assembled = getPosition(component.position);
      const separated = getPosition(component.exploded_position, assembled);

      [assembled, separated].forEach((position) => {
        const center = new THREE.Vector3(...position);
        box.expandByPoint(center.clone().sub(half));
        box.expandByPoint(center.clone().add(half));
      });
    });

    if (box.isEmpty()) {
      box.setFromCenterAndSize(
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(2, 2, 2)
      );
    }

    return box;
  }, [components]);

  useEffect(() => {
    const center = new THREE.Vector3();
    const dimensions = new THREE.Vector3();

    bounds.getCenter(center);
    bounds.getSize(dimensions);

    const maxDimension = Math.max(
      dimensions.x,
      dimensions.y,
      dimensions.z,
      1
    );

    const distance = maxDimension * 2.3;

    const direction = new THREE.Vector3(1, 0.8, 1).normalize();

    camera.position.copy(
      center.clone().add(direction.multiplyScalar(distance))
    );

    camera.near = Math.max(0.01, distance / 100);
    camera.far = Math.max(100, distance * 20);
    camera.updateProjectionMatrix();

    camera.lookAt(center);

    if (controlsRef.current) {
      controlsRef.current.target.copy(center);
      controlsRef.current.update();
    }
  }, [bounds, camera, controlsRef, size.width, size.height]);

  return null;
}

function ModelScene({
  sceneData,
  exploded,
  selectedId,
  onSelect
}) {
  const controlsRef = useRef();

  const components = Array.isArray(sceneData?.components)
    ? sceneData.components
    : [];

  return (
    <>
      <ambientLight intensity={0.8} />

      <hemisphereLight
        skyColor="#ffffff"
        groundColor="#a9c4c8"
        intensity={0.8}
      />

      <directionalLight
        position={[6, 8, 6]}
        intensity={2}
        castShadow
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
      />

      <directionalLight
        position={[-5, 3, -4]}
        intensity={0.7}
      />

      {components.map((component, index) => {
        const assembled = getPosition(component.position);

        const separated = getPosition(
          component.exploded_position,
          assembled
        );

        const hasSeparation = separated.some(
          (value, i) =>
            Math.abs(value - assembled[i]) > 0.02
        );

        const id = component.id || `${component.name}-${index}`;

        return (
          <group key={id}>
            {exploded && hasSeparation && (
              <Line
                points={[assembled, separated]}
                color="#269f9a"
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
        opacity={0.3}
        scale={10}
        blur={2.5}
        far={5}
      />

      <Environment preset="city" />

      <CameraController
        components={components}
        controlsRef={controlsRef}
      />

      <OrbitControls
        ref={controlsRef}
        makeDefault
        enableDamping
        dampingFactor={0.06}
        enableZoom
        enablePan
        minDistance={1}
        maxDistance={50}
      />
    </>
  );
}

export default function Scene3D({
  sceneData,
  exploded: explodedProp,
  onExplodedChange,
  selectedPart: selectedPartProp,
  onSelectPart,
}) {
  const [localExploded, setLocalExploded] = useState(false);
  const [localSelectedPart, setLocalSelectedPart] = useState(null);
  const exploded = typeof explodedProp === "boolean" ? explodedProp : localExploded;
  const selectedPart = selectedPartProp !== undefined ? selectedPartProp : localSelectedPart;
  const setExploded = (value) => {
    if (onExplodedChange) onExplodedChange(value);
    else setLocalExploded(value);
  };
  const setSelectedPart = (value) => {
    if (onSelectPart) onSelectPart(value);
    else setLocalSelectedPart(value);
  };

  const components = Array.isArray(sceneData?.components)
    ? sceneData.components
    : [];
  const externalModel = sceneData?.external_model;
  const externalModelUrl = externalModel?.model_url;
  const showExternalModel = Boolean(externalModelUrl);

  if (components.length === 0 && !externalModelUrl) return null;

  const selectedIndex = selectedPart
    ? components.findIndex((component, index) =>
        (component.id || `${component.name}-${index}`) === selectedPart
      )
    : -1;

  const selectedComponent =
    selectedIndex >= 0 ? components[selectedIndex] : null;

  function selectComponent(component) {
    const index = components.indexOf(component);
    const id = component.id || `${component.name}-${index}`;

    setSelectedPart((previous) => previous === id ? null : id);
  }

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
            {externalModel?.model_name || sceneData.model_name || "3D Model"}
          </div>

          <div
            style={{
              fontSize: "12px",
              color: "#78909c",
              marginTop: "4px"
            }}
          >
            {showExternalModel
              ? (exploded
                  ? "Separating the original 3D asset meshes"
                  : "Original 3D asset · Assembled view")
              : "Educational component breakdown · Select a part to explore it"}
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
              color: !exploded ? "#ffffff" : "#31566a",
              fontWeight: "600"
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
              color: exploded ? "#ffffff" : "#31566a",
              fontWeight: "600"
            }}
          >
            Exploded
          </button>
        </div>
      </div>

      <div style={{ width: "100%", height: "440px" }}>
        <Canvas
          camera={{
            position: [4, 4, 6],
            fov: 40
          }}
          shadows
          dpr={[1, 2]}
          gl={{
            antialias: true,
            alpha: false
          }}
        >
          <color attach="background" args={["#edf7f8"]} />

          {showExternalModel ? (
            <ExternalModelScene modelUrl={externalModelUrl} exploded={exploded} />
          ) : (
            <ModelScene
              sceneData={sceneData}
              exploded={exploded}
              selectedId={selectedPart}
              onSelect={selectComponent}
            />
          )}
        </Canvas>
      </div>

      <div
        style={{
          background: "#ffffff",
          padding: "14px 16px",
          borderTop: "1px solid #d8e9e9"
        }}
      >
        <div
          style={{
            fontSize: "13px",
            fontWeight: "700",
            color: "#173b50",
            marginBottom: "10px"
          }}
        >
          Educational components ({components.length})
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(135px, 1fr))",
            gap: "8px"
          }}
        >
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
                <span
                  style={{
                    color: "#28a9a3",
                    marginRight: "7px"
                  }}
                >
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
          <div
            style={{
              fontWeight: "700",
              color: "#173b50",
              marginBottom: "6px"
            }}
          >
            {selectedComponent.name}
          </div>

          <div
            style={{
              color: "#607d8b",
              fontSize: "14px",
              lineHeight: "1.6"
            }}
          >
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

      {showExternalModel && (
        <div
          style={{
            padding: "12px 16px",
            fontSize: "12px",
            color: "#607d8b",
            background: "#ffffff",
            borderTop: "1px solid #d8e9e9"
          }}
        >
          Exploded view uses the meshes contained in this same downloaded 3D asset. If the source file is a single mesh, it cannot be separated into real individual parts.
        </div>
      )}

      {sceneData.visualization_notes && (
        <div
          style={{
            padding: "12px 16px",
            fontSize: "12px",
            color: "#607d8b",
            background: "#ffffff"
          }}
        >
          {sceneData.visualization_notes}
        </div>
      )}
    </div>
  );
}
