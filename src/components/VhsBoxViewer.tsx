/**
 * Three.js VHS 盒查看器。舞台模式可拖拽 / 滚轮缩放 / 入场自转；侧栏缩小盒只展示 3/4 侧面。
 * WebGL 创建失败、上下文丢失、纹理加载失败或渲染异常时回调 onFallback，绝不抛错导致整页黑屏。
 */

import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { createVhsBoxMesh, disposeVhsBoxMesh } from '../lib/vhsBoxMesh';
import type { VhsSleeveRecord } from '../lib/vhsSleeveCatalog';
import { vhsSpreadTextureUrl } from '../lib/vhsSleeveCatalog';
import {
  applyVhsDrag,
  applyVhsWheelZoom,
  VHS_CAMERA_FOV_DEG,
  VHS_CAMERA_POSITION,
  stepVhsAutoSpin,
} from '../lib/vhsViewerControls';

export type VhsBoxViewerProps = {
  sleeve: VhsSleeveRecord;
  /** `stage` 可把玩；`sidebar` 固定 3/4 侧面且不自转。 */
  mode: 'stage' | 'sidebar';
  /** 舞台入场自转。拖拽后由内部关掉，不自动恢复。 */
  autoSpin?: boolean;
  /** WebGL 不可用、上下文丢失或纹理加载失败时通知父级降级回普通 Preview。 */
  onFallback?: () => void;
};

const SIDEBAR_YAW = -0.55;
const STAGE_ENTRY_YAW = -0.38;

/**
 * 挂载一块透明 canvas，按 sleeve 外链加载展开图。
 *
 * @param props 封套与交互模式
 */
export default function VhsBoxViewer({
  sleeve,
  mode,
  autoSpin = false,
  onFallback,
}: VhsBoxViewerProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const autoSpinRef = useRef(autoSpin);
  autoSpinRef.current = autoSpin && mode === 'stage';
  const onFallbackRef = useRef(onFallback);
  onFallbackRef.current = onFallback;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let renderer: THREE.WebGLRenderer | null = null;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      onFallbackRef.current?.();
      return;
    }

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(VHS_CAMERA_FOV_DEG, 1, 0.05, 50);
    camera.position.set(VHS_CAMERA_POSITION.x, VHS_CAMERA_POSITION.y, VHS_CAMERA_POSITION.z);

    let boxObject: THREE.Object3D | null = null;
    let disposed = false;
    let frame = 0;
    let lastTs = performance.now();
    let yaw = mode === 'sidebar' ? SIDEBAR_YAW : STAGE_ENTRY_YAW;
    let pitch = 0;
    let distance = camera.position.z;
    let dragging = false;
    let lastX = 0;
    let lastY = 0;
    let spinning = autoSpinRef.current;

    const triggerFallback = () => {
      if (disposed) return;
      disposed = true;
      if (frame) {
        window.cancelAnimationFrame(frame);
        frame = 0;
      }
      onFallbackRef.current?.();
    };

    try {
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.domElement.style.display = 'block';
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      renderer.domElement.style.touchAction = 'none';
      host.appendChild(renderer.domElement);
    } catch {
      try {
        renderer.dispose();
        renderer.domElement.remove();
      } catch {
        // 清理失败不再抛出
      }
      triggerFallback();
      return;
    }

    scene.add(new THREE.AmbientLight(0xffffff, 1.5));
    const key = new THREE.DirectionalLight(0xffffff, 2.4);
    key.position.set(2, 3, 4);
    scene.add(key);
    const fill = new THREE.DirectionalLight(0x8899ff, 1);
    fill.position.set(-3, 1, -2);
    scene.add(fill);

    const group = new THREE.Group();
    group.rotation.y = yaw;
    scene.add(group);

    const resize = () => {
      if (disposed || !renderer) return;
      const width = Math.max(1, host.clientWidth);
      const height = Math.max(1, host.clientHeight);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height, false);
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(host);

    const onContextLost = (event: Event) => {
      event.preventDefault();
      triggerFallback();
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost, false);

    const loader = new THREE.TextureLoader();
    loader.setCrossOrigin('anonymous');
    loader.load(
      vhsSpreadTextureUrl(sleeve.spreadUrl),
      (texture) => {
        if (disposed) {
          texture.dispose();
          return;
        }
        try {
          const image = texture.image as { width?: number; height?: number };
          boxObject = createVhsBoxMesh(
            texture,
            image.width || sleeve.width,
            image.height || sleeve.height,
            sleeve.folds,
            {
              caseType: sleeve.caseType,
              maxAnisotropy: renderer?.capabilities.getMaxAnisotropy() ?? 8,
            },
          );
          group.add(boxObject);
        } catch {
          texture.dispose();
          triggerFallback();
        }
      },
      undefined,
      () => {
        triggerFallback();
      },
    );

    const onPointerDown = (event: PointerEvent) => {
      if (mode !== 'stage' || event.button !== 0 || !renderer) return;
      dragging = true;
      spinning = false;
      lastX = event.clientX;
      lastY = event.clientY;
      renderer.domElement.setPointerCapture(event.pointerId);
    };
    const onPointerMove = (event: PointerEvent) => {
      if (!dragging) return;
      const next = applyVhsDrag(yaw, pitch, event.clientX - lastX, event.clientY - lastY);
      yaw = next.yawRad;
      pitch = next.pitchRad;
      lastX = event.clientX;
      lastY = event.clientY;
    };
    const onPointerUp = (event: PointerEvent) => {
      dragging = false;
      if (renderer && renderer.domElement.hasPointerCapture(event.pointerId)) {
        renderer.domElement.releasePointerCapture(event.pointerId);
      }
    };
    const onWheel = (event: WheelEvent) => {
      if (mode !== 'stage') return;
      event.preventDefault();
      event.stopPropagation();
      distance = applyVhsWheelZoom(distance, event.deltaY);
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('pointercancel', onPointerUp);
    renderer.domElement.addEventListener('wheel', onWheel, { passive: false });

    const tick = (ts: number) => {
      if (disposed || !renderer) return;
      const dt = Math.min(0.05, (ts - lastTs) / 1000);
      lastTs = ts;
      if (mode === 'stage' && spinning && autoSpinRef.current && !dragging) {
        yaw = stepVhsAutoSpin(yaw, dt);
      }
      group.rotation.y = yaw;
      group.rotation.x = pitch;
      camera.position.set(VHS_CAMERA_POSITION.x, VHS_CAMERA_POSITION.y, distance);
      camera.lookAt(0, 0, 0);
      try {
        renderer.render(scene, camera);
      } catch {
        triggerFallback();
        return;
      }
      frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);

    return () => {
      disposed = true;
      if (frame) window.cancelAnimationFrame(frame);
      observer.disconnect();
      if (renderer) {
        renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
        renderer.domElement.removeEventListener('pointerdown', onPointerDown);
        renderer.domElement.removeEventListener('pointermove', onPointerMove);
        renderer.domElement.removeEventListener('pointerup', onPointerUp);
        renderer.domElement.removeEventListener('pointercancel', onPointerUp);
        renderer.domElement.removeEventListener('wheel', onWheel);
      }
      if (boxObject) {
        group.remove(boxObject);
        disposeVhsBoxMesh(boxObject);
      }
      try {
        renderer?.dispose();
        renderer?.domElement.remove();
      } catch {
        // 忽略上下文已丢失时的清理报错
      }
    };
  }, [mode, sleeve]);

  return <div ref={hostRef} className="h-full w-full" />;
}
