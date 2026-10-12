// The Surface mode: one BufferGeometry whose heights are rewritten in place as the ring advances (react-three-fiber).
// Monochrome, lit from the top left. Drag turns and tilts, the wheel zooms, a double-click resets. It never turns by itself.
import { useEffect, useMemo, useRef } from "react";
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import * as THREE from "three";
import { ROWS, SURFACE, SpectrumRing, surfaceIndex, surfacePositions, updateSurface, type Hover, hoverAt } from "./model.ts";

export type View = { yaw: number; tilt: number; zoom: number };
export const HOME: View = { yaw: 0, tilt: 0.75, zoom: 3.1 };

type SceneProps = { ring: SpectrumRing; view: { current: View }; paused: boolean; onCost?: (ms: number) => void; onHover: (h: Hover | undefined) => void };

function Scene({ ring, view, paused, onCost, onHover }: SceneProps) {
  const geometry = useMemo(() => {
    const g = new THREE.BufferGeometry();
    const pos = new THREE.BufferAttribute(surfacePositions(), 3);
    pos.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute("position", pos);
    g.setIndex(new THREE.BufferAttribute(surfaceIndex(), 1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, SURFACE.height / 2, 0), 3);
    return g;
  }, []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const since = useRef(-1);
  const group = useRef<THREE.Group>(null);
  const { camera } = useThree();
  useFrame(() => {
    const t0 = performance.now();
    if (!paused) {
      const r = updateSurface((geometry.attributes.position as THREE.BufferAttribute).array as Float32Array, ring, since.current);
      if (r.rows > 0) { since.current = r.since; (geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true; }
    }
    const v = view.current;
    if (group.current) { group.current.rotation.set(v.tilt, v.yaw, 0, "YXZ"); }
    camera.position.set(0, 0.2, v.zoom); camera.lookAt(0, 0, 0);
    onCost?.(performance.now() - t0);
  });
  return <>
    <ambientLight intensity={0.35} />
    <directionalLight position={[-2.5, 3.5, 2]} intensity={2.2} />
    <group ref={group}>
      <mesh geometry={geometry} frustumCulled={false}
        onPointerMove={(e: ThreeEvent<PointerEvent>) => {
          const local = e.object.worldToLocal(e.point.clone());
          const f = local.x / SURFACE.width + 0.5, age = Math.round((0.5 - local.z / SURFACE.depth) * (ROWS - 1));
          onHover(hoverAt(ring, f, Math.min(ROWS - 1, Math.max(0, age))));
        }}
        onPointerOut={() => onHover(undefined)}>
        <meshStandardMaterial color="#bcc4c7" flatShading side={THREE.DoubleSide} roughness={0.85} metalness={0} />
      </mesh>
    </group>
  </>;
}

export default function Surface(props: SceneProps & { frozen: boolean }) {
  const { view, frozen } = props;
  const drag = useRef<{ x: number; y: number } | undefined>(undefined);
  const wake = useRef<() => void>(() => {});
  return <div className="history-3d"
    onPointerDown={(e) => { drag.current = { x: e.clientX, y: e.clientY }; e.currentTarget.setPointerCapture(e.pointerId); }}
    onPointerUp={() => { drag.current = undefined; }}
    onPointerMove={(e) => {
      const d = drag.current;
      if (!d) return;
      view.current.yaw += (e.clientX - d.x) * 0.008;
      view.current.tilt = Math.min(1.45, Math.max(0.05, view.current.tilt + (e.clientY - d.y) * 0.008));
      drag.current = { x: e.clientX, y: e.clientY };
      wake.current();
    }}
    onWheel={(e) => { view.current.zoom = Math.min(8, Math.max(1.6, view.current.zoom * (e.deltaY > 0 ? 1.08 : 0.92))); wake.current(); }}
    onDoubleClick={() => { view.current = { ...HOME }; wake.current(); }}>
    <Canvas frameloop={frozen ? "demand" : "always"} dpr={[1, 2]} camera={{ fov: 40, near: 0.1, far: 30 }} gl={{ antialias: true, powerPreference: "low-power" }}>
      <Waker wake={wake} />
      <Scene {...props} />
    </Canvas>
  </div>;
}

function Waker({ wake }: { wake: { current: () => void } }) {
  const invalidate = useThree((s) => s.invalidate);
  wake.current = invalidate;
  return null;
}

