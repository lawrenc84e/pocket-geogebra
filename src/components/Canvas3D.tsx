import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { AppSettings, MathObject, Object3D, Viewport3D } from '../types/math';
import { createBaseScope, make2VarEvaluator, makeScalarEvaluator } from '../engine/expression';

interface Canvas3DProps {
  objects: MathObject[];
  viewport: Viewport3D;
  settings: AppSettings;
  onChangeViewport: (vp: Viewport3D) => void;
  onQuickAdd3D?: (expr: string) => void;
}

function disposeObject3D(obj: THREE.Object3D) {
  obj.traverse((child) => {
    const renderable = child as THREE.Mesh | THREE.Line;
    if (renderable.geometry) {
      renderable.geometry.dispose();
    }
    const mat = renderable.material;
    if (Array.isArray(mat)) {
      mat.forEach((m) => m.dispose());
    } else if (mat) {
      mat.dispose();
    }
  });
}

export const Canvas3D: React.FC<Canvas3DProps> = ({
  objects,
  viewport,
  settings,
  onChangeViewport,
  onQuickAdd3D,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const dynamicGroupRef = useRef<THREE.Group | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);

  // Initialize Three.js once
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        preserveDrawingBuffer: true,
      });
    } catch {
      setWebglError('이 브라우저 환경에서 WebGL 3D 렌더링을 시작할 수 없습니다.');
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(container.clientWidth || 600, container.clientHeight || 400);
    container.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    const scene = new THREE.Scene();
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(
      45,
      (container.clientWidth || 600) / Math.max(1, container.clientHeight || 400),
      0.1,
      200,
    );
    camera.up.set(0, 0, 1); // Mathematical Z-up like GeoGebra
    cameraRef.current = camera;

    // Lights
    scene.add(new THREE.AmbientLight(0xffffff, 0.7));
    const dir1 = new THREE.DirectionalLight(0xffffff, 0.85);
    dir1.position.set(8, 10, 14);
    scene.add(dir1);
    const dir2 = new THREE.DirectionalLight(0x93c5fd, 0.35);
    dir2.position.set(-10, -8, -6);
    scene.add(dir2);

    // XY plane grid (rotated from XZ to XY)
    const grid = new THREE.GridHelper(16, 16, 0x64748b, 0x334155);
    grid.rotation.x = Math.PI / 2;
    (grid.material as THREE.Material).transparent = true;
    (grid.material as THREE.Material).opacity = 0.45;
    scene.add(grid);

    // Coordinate Axes (X: Red, Y: Green, Z: Blue)
    const makeAxis = (dir: [number, number, number], color: number) => {
      const pts = [
        new THREE.Vector3(-dir[0] * 8, -dir[1] * 8, -dir[2] * 8),
        new THREE.Vector3(dir[0] * 8, dir[1] * 8, dir[2] * 8),
      ];
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      return new THREE.Line(geo, new THREE.LineBasicMaterial({ color }));
    };
    scene.add(makeAxis([1, 0, 0], 0xef4444));
    scene.add(makeAxis([0, 1, 0], 0x10b981));
    scene.add(makeAxis([0, 0, 1], 0x3b82f6));

    const dynGroup = new THREE.Group();
    scene.add(dynGroup);
    dynamicGroupRef.current = dynGroup;

    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        if (width > 0 && height > 0) {
          camera.aspect = width / height;
          camera.updateProjectionMatrix();
          renderer.setSize(width, height);
          renderer.render(scene, camera);
        }
      }
    });
    ro.observe(container);

    return () => {
      ro.disconnect();
      disposeObject3D(scene);
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  // Rebuild 3D meshes when objects change
  useEffect(() => {
    const group = dynamicGroupRef.current;
    const renderer = rendererRef.current;
    const scene = sceneRef.current;
    const camera = cameraRef.current;
    if (!group || !renderer || !scene || !camera) return;

    // Clear previous meshes cleanly
    while (group.children.length > 0) {
      const child = group.children[0];
      group.remove(child);
      disposeObject3D(child);
    }

    const vars: Record<string, number> = {};
    for (const o of objects) if (o.kind === 'slider') vars[o.name] = o.value;
    const scope = createBaseScope(vars);

    const objects3d = objects.filter((o): o is Object3D => o.kind === 'object3d' && o.visible);

    for (const obj of objects3d) {
      const color = new THREE.Color(obj.color);

      if (obj.subKind === 'surface' && obj.expr) {
        const fn = make2VarEvaluator(obj.expr, 'x', 'y', scope);
        const seg = 48;
        const span = 10;
        const half = span / 2;
        const geo = new THREE.BufferGeometry();
        const positions: number[] = [];
        const colors: number[] = [];
        const indices: number[] = [];

        const vals: number[][] = [];
        let zMin = Infinity;
        let zMax = -Infinity;
        for (let i = 0; i <= seg; i++) {
          const row: number[] = [];
          const x = -half + (span * i) / seg;
          for (let j = 0; j <= seg; j++) {
            const y = -half + (span * j) / seg;
            let z = fn(x, y);
            if (!Number.isFinite(z) || Math.abs(z) > 25) z = NaN;
            else {
              zMin = Math.min(zMin, z);
              zMax = Math.max(zMax, z);
            }
            row.push(z);
          }
          vals.push(row);
        }

        const range = Math.max(1e-4, zMax - zMin);
        for (let i = 0; i <= seg; i++) {
          const x = -half + (span * i) / seg;
          for (let j = 0; j <= seg; j++) {
            const y = -half + (span * j) / seg;
            const z = vals[i][j];
            positions.push(x, y, Number.isFinite(z) ? z : 0);
            const t = Number.isFinite(z) ? (z - zMin) / range : 0.5;
            const c = new THREE.Color().setHSL(0.62 - t * 0.52, 0.78, 0.54);
            colors.push(c.r, c.g, c.b);
          }
        }

        for (let i = 0; i < seg; i++) {
          for (let j = 0; j < seg; j++) {
            if (
              !Number.isFinite(vals[i][j]) ||
              !Number.isFinite(vals[i + 1][j]) ||
              !Number.isFinite(vals[i][j + 1]) ||
              !Number.isFinite(vals[i + 1][j + 1])
            )
              continue;
            const a = i * (seg + 1) + j;
            const b = (i + 1) * (seg + 1) + j;
            const c = (i + 1) * (seg + 1) + (j + 1);
            const d = i * (seg + 1) + (j + 1);
            indices.push(a, b, d, b, c, d);
          }
        }

        geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
        geo.setIndex(indices);
        geo.computeVertexNormals();

        const mat = new THREE.MeshPhongMaterial({
          vertexColors: true,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.88,
          shininess: 38,
        });
        group.add(new THREE.Mesh(geo, mat));
      }

      if (obj.subKind === 'parametricSurface' && obj.xExpr && obj.yExpr && obj.zExpr) {
        const fx = make2VarEvaluator(obj.xExpr, 'u', 'v', scope);
        const fy = make2VarEvaluator(obj.yExpr, 'u', 'v', scope);
        const fz = make2VarEvaluator(obj.zExpr, 'u', 'v', scope);
        const uMin = obj.uMin ?? 0;
        const uMax = obj.uMax ?? 2;
        const vMin = obj.vMin ?? 0;
        const vMax = obj.vMax ?? Math.PI * 2;
        const seg = 36;
        const positions: number[] = [];
        const indices: number[] = [];

        for (let i = 0; i <= seg; i++) {
          const u = uMin + ((uMax - uMin) * i) / seg;
          for (let j = 0; j <= seg; j++) {
            const v = vMin + ((vMax - vMin) * j) / seg;
            positions.push(fx(u, v) || 0, fy(u, v) || 0, fz(u, v) || 0);
          }
        }
        for (let i = 0; i < seg; i++) {
          for (let j = 0; j < seg; j++) {
            const a = i * (seg + 1) + j;
            const b = (i + 1) * (seg + 1) + j;
            const c = (i + 1) * (seg + 1) + (j + 1);
            const d = i * (seg + 1) + (j + 1);
            indices.push(a, b, d, b, c, d);
          }
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geo.setIndex(indices);
        geo.computeVertexNormals();
        group.add(
          new THREE.Mesh(
            geo,
            new THREE.MeshPhongMaterial({
              color,
              side: THREE.DoubleSide,
              transparent: true,
              opacity: 0.82,
            }),
          ),
        );
      }

      if (obj.subKind === 'curve3d' && obj.xExpr && obj.yExpr && obj.zExpr) {
        const fx = makeScalarEvaluator(obj.xExpr, 't', scope);
        const fy = makeScalarEvaluator(obj.yExpr, 't', scope);
        const fz = makeScalarEvaluator(obj.zExpr, 't', scope);
        const t0 = obj.uMin ?? 0;
        const t1 = obj.uMax ?? Math.PI * 4;
        const pts: THREE.Vector3[] = [];
        for (let i = 0; i <= 200; i++) {
          const t = t0 + ((t1 - t0) * i) / 200;
          const x = fx(t);
          const y = fy(t);
          const z = fz(t);
          if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
            pts.push(new THREE.Vector3(x, y, z));
          }
        }
        if (pts.length > 1) {
          const geo = new THREE.BufferGeometry().setFromPoints(pts);
          group.add(new THREE.Line(geo, new THREE.LineBasicMaterial({ color, linewidth: 2 })));
        }
      }

      if (obj.subKind === 'point3d' && obj.coords) {
        const mesh = new THREE.Mesh(
          new THREE.SphereGeometry(0.18, 20, 20),
          new THREE.MeshPhongMaterial({ color }),
        );
        mesh.position.set(obj.coords[0], obj.coords[1], obj.coords[2]);
        group.add(mesh);
      }

      if (obj.subKind === 'sphere' && obj.coords && obj.radius) {
        const mesh = new THREE.Mesh(
          new THREE.SphereGeometry(obj.radius, 32, 24),
          new THREE.MeshPhongMaterial({ color, transparent: true, opacity: 0.55, side: THREE.DoubleSide }),
        );
        mesh.position.set(obj.coords[0], obj.coords[1], obj.coords[2]);
        group.add(mesh);
      }

      if ((obj.subKind === 'cylinder' || obj.subKind === 'cone') && obj.coords && obj.toCoords && obj.radius) {
        const p1 = new THREE.Vector3(...obj.coords);
        const p2 = new THREE.Vector3(...obj.toCoords);
        const diff = p2.clone().sub(p1);
        const len = diff.length();
        if (len > 1e-4) {
          const geo =
            obj.subKind === 'cone'
              ? new THREE.ConeGeometry(obj.radius, len, 32)
              : new THREE.CylinderGeometry(obj.radius, obj.radius, len, 32);
          const mesh = new THREE.Mesh(
            geo,
            new THREE.MeshPhongMaterial({ color, transparent: true, opacity: 0.65 }),
          );
          mesh.position.copy(p1.clone().add(p2).multiplyScalar(0.5));
          mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), diff.normalize());
          group.add(mesh);
        }
      }

      if (obj.subKind === 'plane' && obj.planeCoeffs) {
        const [a, b, c, d] = obj.planeCoeffs;
        const normal = new THREE.Vector3(a, b, c);
        const len = normal.length();
        if (len > 1e-5) {
          normal.divideScalar(len);
          const geo = new THREE.PlaneGeometry(10, 10);
          const mesh = new THREE.Mesh(
            geo,
            new THREE.MeshPhongMaterial({ color, transparent: true, opacity: 0.42, side: THREE.DoubleSide }),
          );
          const dist = d / Math.hypot(a, b, c);
          mesh.position.copy(normal.clone().multiplyScalar(dist));
          mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
          group.add(mesh);
        }
      }
    }

    renderer.render(scene, camera);
  }, [objects, settings.theme]);

  // Update Camera from spherical viewport
  useEffect(() => {
    const renderer = rendererRef.current;
    const scene = sceneRef.current;
    const camera = cameraRef.current;
    if (!renderer || !scene || !camera) return;

    const { theta, phi, distance, target } = viewport;
    const sinPhi = Math.sin(phi);
    camera.position.set(
      target[0] + distance * sinPhi * Math.cos(theta),
      target[1] + distance * sinPhi * Math.sin(theta),
      target[2] + distance * Math.cos(phi),
    );
    camera.lookAt(target[0], target[1], target[2]);
    renderer.render(scene, camera);
  }, [viewport]);

  // Touch & Pointer orbit + pinch zoom
  const pointersRef = useRef(new Map<number, { x: number; y: number }>());
  const dragRef = useRef<{
    mode: 'none' | 'orbit' | 'pinch';
    startX: number;
    startY: number;
    startTheta: number;
    startPhi: number;
    startPinchDist: number;
    startDist: number;
  }>({
    mode: 'none',
    startX: 0,
    startY: 0,
    startTheta: viewport.theta,
    startPhi: viewport.phi,
    startPinchDist: 0,
    startDist: viewport.distance,
  });

  const onPointerDown = (e: React.PointerEvent) => {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointersRef.current.size === 2) {
      const [p1, p2] = Array.from(pointersRef.current.values());
      dragRef.current = {
        ...dragRef.current,
        mode: 'pinch',
        startPinchDist: Math.hypot(p2.x - p1.x, p2.y - p1.y),
        startDist: viewport.distance,
      };
      return;
    }
    dragRef.current = {
      ...dragRef.current,
      mode: 'orbit',
      startX: e.clientX,
      startY: e.clientY,
      startTheta: viewport.theta,
      startPhi: viewport.phi,
    };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const d = dragRef.current;

    if (d.mode === 'pinch' && pointersRef.current.size >= 2) {
      const [p1, p2] = Array.from(pointersRef.current.values());
      const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      const nextDist = Math.max(4, Math.min(45, d.startDist * (d.startPinchDist / Math.max(10, dist))));
      onChangeViewport({ ...viewport, distance: nextDist });
      return;
    }

    if (d.mode === 'orbit') {
      const dx = e.clientX - d.startX;
      const dy = e.clientY - d.startY;
      onChangeViewport({
        ...viewport,
        theta: d.startTheta - dx * 0.008,
        phi: Math.max(0.08, Math.min(Math.PI - 0.08, d.startPhi - dy * 0.008)),
      });
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size === 0) dragRef.current.mode = 'none';
  };

  const onWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const factor = e.deltaY > 0 ? 1.1 : 0.9;
    onChangeViewport({
      ...viewport,
      distance: Math.max(4, Math.min(45, viewport.distance * factor)),
    });
  };

  const has3DObjects = objects.some((o) => o.kind === 'object3d');

  return (
    <div className="canvas3d-wrapper">
      {webglError ? (
        <div className="empty-state-box">{webglError}</div>
      ) : (
        <div
          ref={mountRef}
          className="canvas3d-surface"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onWheel={onWheel}
        />
      )}

      {/* 3D Camera Quick Bar */}
      <div className="camera3d-bar">
        <button
          type="button"
          className="cam-pill"
          onClick={() => onChangeViewport({ theta: Math.PI / 4, phi: Math.PI / 3, distance: 15, target: [0, 0, 0] })}
        >
          등각
        </button>
        <button
          type="button"
          className="cam-pill"
          onClick={() => onChangeViewport({ theta: 0, phi: 0.05, distance: 15, target: [0, 0, 0] })}
        >
          XY
        </button>
        <button
          type="button"
          className="cam-pill"
          onClick={() => onChangeViewport({ theta: -Math.PI / 2, phi: Math.PI / 2, distance: 15, target: [0, 0, 0] })}
        >
          XZ
        </button>
        <button
          type="button"
          className="cam-pill"
          onClick={() => onChangeViewport({ theta: 0, phi: Math.PI / 2, distance: 15, target: [0, 0, 0] })}
        >
          YZ
        </button>
        <button
          type="button"
          className="cam-pill"
          onClick={() => onChangeViewport({ ...viewport, distance: Math.max(4, viewport.distance * 0.82) })}
        >
          +
        </button>
        <button
          type="button"
          className="cam-pill"
          onClick={() => onChangeViewport({ ...viewport, distance: Math.min(45, viewport.distance * 1.2) })}
        >
          −
        </button>
      </div>

      {/* Quick 3D Starter Pills when empty */}
      {!has3DObjects && onQuickAdd3D && (
        <div className="quick3d-banner">
          <div className="quick3d-title">3D 공간 그래프 · 도형 빠른 추가</div>
          <div className="quick3d-chips">
            <button type="button" className="chip-btn" onClick={() => onQuickAdd3D('z = sin(x)*cos(y)')}>
              파동 곡면 z=sin(x)cos(y)
            </button>
            <button type="button" className="chip-btn" onClick={() => onQuickAdd3D('z = (x^2 - y^2)/4')}>
              안장면 z=(x²−y²)/4
            </button>
            <button type="button" className="chip-btn" onClick={() => onQuickAdd3D('Sphere((0,0,0), 2.5)')}>
              구 Sphere
            </button>
            <button type="button" className="chip-btn" onClick={() => onQuickAdd3D('Curve(2*cos(t), 2*sin(t), t/3, t, 0, 4*pi)')}>
              나선 곡선 Helix
            </button>
            <button type="button" className="chip-btn" onClick={() => onQuickAdd3D('Cone((0,0,0), (0,0,3.5), 1.8)')}>
              원뿔 Cone
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
