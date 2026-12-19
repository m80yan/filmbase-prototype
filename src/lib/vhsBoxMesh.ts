/**
 * VHS 3D 盒子装配体（按 videotapes.io 源码参数与 GLB 解析规格自行重建，不使用对方 GLB）：
 * - Clamshell：外层透明塑料壳（124.7×204×29.4 mm，右 5 mm、上下各 4 mm 透明边缘、书脊侧齐平）
 *   + 纸封套 Sleeve（120×196×30 mm，UV 停靠点 [0, 0.45, 0.55, 1] 重映射到 folds）
 *   + 盒内四部件录像带 Tape（104×188×25 mm）。
 * - Slipcase：内芯盒 + 左侧标签 + 三面外扩封套 Plane（+0.004 / 偏移 0.002）+ 透明壳。
 */

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import {
  remapVhsSleeveU,
  resolveVhsCaseType,
  VHS_CLAMSHELL_NATIVE_M,
  vhsBoxDimensionsFromSpread,
  type VhsCaseType,
  type VhsSpreadFolds,
} from './vhsBoxGeometry';

export type VhsBoxMeshOptions = {
  caseType?: VhsCaseType;
  /** 渲染器支持的最高各向异性过滤级别（默认 8）。 */
  maxAnisotropy?: number;
  /** Clamshell 透明壳材质模式：默认 `transmission`；若性能/透明画布异常可退回 `opacity`。 */
  clamshellShellMode?: 'transmission' | 'opacity';
};

/** 源码提取的 Sleeve 纸封套材质参数（贴图后 color 为白，roughness 0.55 / clearcoat 0.5 / clearcoatRoughness 0.3）。 */
function createSleevePrintedMaterial(texture: THREE.Texture): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    map: texture,
    color: 0xffffff,
    roughness: 0.55,
    metalness: 0,
    clearcoat: 0.5,
    clearcoatRoughness: 0.3,
    side: THREE.FrontSide,
  });
}

/** 源码提取的 slipcase / 降级透明壳材质参数（opacity 0.22 + clearcoat 1）。 */
function createOpacityShellMaterial(): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color: 0xe8ecf2,
    transparent: true,
    opacity: 0.22,
    roughness: 0.35,
    metalness: 0,
    clearcoat: 1,
    clearcoatRoughness: 0.25,
    depthWrite: false,
  });
}

/** 源码提取的 Clamshell 透明塑料壳材质参数（GLB Case_Frosted_Plastic）。 */
function createClamshellShellMaterial(
  mode: 'transmission' | 'opacity',
  thicknessWorld: number,
): THREE.MeshPhysicalMaterial {
  if (mode === 'opacity') {
    return createOpacityShellMaterial();
  }
  return new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(0.93, 0.95, 0.96),
    roughness: 0.25,
    metalness: 0,
    transmission: 1.0,
    ior: 1.49,
    thickness: thicknessWorld,
    transparent: true,
    clearcoat: 0.4,
    clearcoatRoughness: 0.25,
  });
}

/**
 * 生成 Clamshell U 形纸封套几何（背 -Z → 书脊 -X → 正 +Z），
 * 源 UV 停靠点 `[0, 0.45, 0.55, 1]` 经 `remapVhsSleeveU` 映射到 `[0, foldLeft, foldRight, 1]`。
 */
function createClamshellSleeveGeometry(folds: VhsSpreadFolds): THREE.BufferGeometry {
  const { width, height, depth, centerX } = VHS_CLAMSHELL_NATIVE_M.sleeve;
  const xMin = centerX - width / 2; // -0.0625 m
  const xMax = centerX + width / 2; // +0.0575 m
  const zHalf = depth / 2; // 0.015 m
  const yHalf = height / 2; // 0.098 m
  const r = 0.0018; // 书脊折角小圆角（1.8 mm）
  const cornerSteps = 4;

  // XZ 剖面按外法线逆时针展开：背面 (+X → -X) → 书脊 (-Z → +Z) → 正面 (-X → +X)
  const profile: Array<{ x: number; z: number; sourceU: number }> = [];

  // 背面（sourceU: 0 .. 0.45）
  profile.push({ x: xMax, z: -zHalf, sourceU: 0 });
  profile.push({ x: xMin + r, z: -zHalf, sourceU: 0.445 });

  // 背-书脊折角（sourceU: 0.445 .. 0.455）
  for (let i = 1; i <= cornerSteps; i += 1) {
    const t = i / cornerSteps;
    const angle = -Math.PI / 2 - t * (Math.PI / 2); // -90° → -180°
    profile.push({
      x: xMin + r + Math.cos(angle) * r,
      z: -zHalf + r + Math.sin(angle) * r,
      sourceU: 0.445 + t * 0.01,
    });
  }

  // 书脊中段（sourceU: 0.455 .. 0.545）
  profile.push({ x: xMin, z: zHalf - r, sourceU: 0.545 });

  // 书脊-正面折角（sourceU: 0.545 .. 0.555）
  for (let i = 1; i <= cornerSteps; i += 1) {
    const t = i / cornerSteps;
    const angle = Math.PI - t * (Math.PI / 2); // 180° → 90°
    profile.push({
      x: xMin + r + Math.cos(angle) * r,
      z: zHalf - r + Math.sin(angle) * r,
      sourceU: 0.545 + t * 0.01,
    });
  }

  // 正面（sourceU: 0.555 .. 1）
  profile.push({ x: xMax, z: zHalf, sourceU: 1 });

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < profile.length; i += 1) {
    const p = profile[i];
    const u = remapVhsSleeveU(p.sourceU, folds);
    positions.push(p.x, -yHalf, p.z);
    uvs.push(u, 0);
    positions.push(p.x, yHalf, p.z);
    uvs.push(u, 1);

    if (i < profile.length - 1) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, c, d, a, d, b);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * 构建 Clamshell 盒内 VHS 录像带（104×188×25 mm，四部件材质取自 GLB 解析）。
 */
function createClamshellTapeGroup(): THREE.Group {
  const { width, height, depth, centerX } = VHS_CLAMSHELL_NATIVE_M.tape;
  const tapeGroup = new THREE.Group();
  tapeGroup.name = 'Tape';
  tapeGroup.position.set(centerX, 0, 0);

  // 1. Tape_Shell（Tape_Plastic: 0.02, 0.02, 0.022 / roughness 0.5）
  const shellGeo = new RoundedBoxGeometry(width, height, depth, 2, 0.002);
  const shellMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0.02, 0.02, 0.022),
    roughness: 0.5,
  });
  const shellMesh = new THREE.Mesh(shellGeo, shellMat);
  shellMesh.name = 'Tape_Shell';
  tapeGroup.add(shellMesh);

  // 2. Tape_Labels（Tape_Label: 0.9, 0.88, 0.82 / roughness 0.8）
  const labelMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0.9, 0.88, 0.82),
    roughness: 0.8,
  });
  const spineLabel = new THREE.Mesh(new THREE.PlaneGeometry(depth * 0.72, height * 0.78), labelMat);
  spineLabel.name = 'Tape_SpineLabel';
  spineLabel.position.set(width / 2 + 0.0003, 0, 0);
  spineLabel.rotation.y = Math.PI / 2;
  tapeGroup.add(spineLabel);

  const faceLabel = new THREE.Mesh(new THREE.PlaneGeometry(width * 0.44, height * 0.36), labelMat);
  faceLabel.name = 'Tape_FaceLabel';
  faceLabel.position.set(-width * 0.14, 0, depth / 2 + 0.0003);
  tapeGroup.add(faceLabel);

  // 3. Tape_Windows（Tape_Window: 0.1, 0.11, 0.13 / roughness 0.15）
  const windowMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0.1, 0.11, 0.13),
    roughness: 0.15,
  });
  for (const sign of [-1, 1]) {
    const win = new THREE.Mesh(new THREE.PlaneGeometry(0.036, 0.044), windowMat);
    win.name = sign < 0 ? 'Tape_Window_Bottom' : 'Tape_Window_Top';
    win.position.set(0.018, sign * 0.046, depth / 2 + 0.0003);
    tapeGroup.add(win);
  }

  // 4. Tape_Reels（Tape_Reel: 0.92, 0.92, 0.9 / roughness 0.4）
  const reelMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0.92, 0.92, 0.9),
    roughness: 0.4,
  });
  for (const sign of [-1, 1]) {
    const reel = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.018, 20), reelMat);
    reel.name = sign < 0 ? 'Tape_Reel_Bottom' : 'Tape_Reel_Top';
    reel.rotation.x = Math.PI / 2;
    reel.position.set(0.018, sign * 0.046, 0.004);
    tapeGroup.add(reel);
  }

  return tapeGroup;
}

/**
 * 构建 Clamshell 装配体：GLB 原生尺寸重建并按 (width/0.12, height/0.196, depth/0.03) 缩放、x 偏移 0.0025*scaleX。
 */
function createClamshellGroup(
  texture: THREE.Texture,
  dims: { width: number; height: number; depth: number },
  folds: VhsSpreadFolds,
  shellMode: 'transmission' | 'opacity',
): THREE.Group {
  const root = new THREE.Group();
  root.name = 'VHS_Clamshell';

  const scaleX = dims.width / VHS_CLAMSHELL_NATIVE_M.sleeve.width;
  const scaleY = dims.height / VHS_CLAMSHELL_NATIVE_M.sleeve.height;
  const scaleZ = dims.depth / VHS_CLAMSHELL_NATIVE_M.sleeve.depth;

  const assembly = new THREE.Group();
  assembly.scale.set(scaleX, scaleY, scaleZ);
  assembly.position.set(VHS_CLAMSHELL_NATIVE_M.xOffsetNative * scaleX, 0, 0);
  root.add(assembly);

  // 1. 盒内录像带 Tape（104×188×25 mm）
  assembly.add(createClamshellTapeGroup());

  // 2. 纸封套 Sleeve（120×196×30 mm，x -62.5..57.5 mm）
  const sleeveGeo = createClamshellSleeveGeometry(folds);
  const sleeveOuter = new THREE.Mesh(sleeveGeo, createSleevePrintedMaterial(texture));
  sleeveOuter.name = 'Sleeve';
  assembly.add(sleeveOuter);

  const sleeveInner = new THREE.Mesh(
    sleeveGeo,
    new THREE.MeshStandardMaterial({
      color: 0xd9d6cc,
      roughness: 0.9,
      side: THREE.BackSide,
    }),
  );
  sleeveInner.name = 'Sleeve_Backside';
  assembly.add(sleeveInner);

  // 3. 透明塑料壳 Case_Body（124.7×204×29.4 mm，x -62.2..62.5 mm，右 rim 5mm、上下各 4mm）
  const { width, height, depth, centerX, bevelRadius } = VHS_CLAMSHELL_NATIVE_M.caseBody;
  const caseGeo = new RoundedBoxGeometry(width, height, depth, 3, bevelRadius);
  const caseMat = createClamshellShellMaterial(
    shellMode,
    VHS_CLAMSHELL_NATIVE_M.shellThicknessM * scaleZ,
  );
  const caseMesh = new THREE.Mesh(caseGeo, caseMat);
  caseMesh.name = 'Case_Body';
  caseMesh.position.set(centerX, 0, 0);
  caseMesh.renderOrder = 1;
  assembly.add(caseMesh);

  return root;
}

/**
 * 为单面 PlaneGeometry 设定水平 UV 区间 `[uStart, uEnd]`。
 */
function setPlaneHorizontalUv(geometry: THREE.PlaneGeometry, uStart: number, uEnd: number): void {
  const uv = geometry.getAttribute('uv');
  if (!uv) return;
  for (let i = 0; i < uv.count; i += 1) {
    const rawU = uv.getX(i);
    uv.setX(i, uStart + rawU * (uEnd - uStart));
  }
  uv.needsUpdate = true;
}

/**
 * 构建 Slipcase 装配体（严格按源码提取参数）：
 * 内芯盒 + 左侧标签 + 三面外扩 Plane（+0.004、偏移 0.002）+ 透明壳。
 */
function createSlipcaseGroup(
  texture: THREE.Texture,
  dims: { width: number; height: number; depth: number },
  folds: VhsSpreadFolds,
): THREE.Group {
  const { width, height, depth } = dims;
  const root = new THREE.Group();
  root.name = 'VHS_Slipcase';

  // 1. 内芯盒（录像带）
  const coreGeo = new RoundedBoxGeometry(
    0.93,
    0.955 * height,
    Math.min(0.82 * depth, 0.25),
    2,
    0.08 * Math.min(depth, width),
  );
  const coreMesh = new THREE.Mesh(
    coreGeo,
    new THREE.MeshStandardMaterial({ color: 0x111314, roughness: 0.45 }),
  );
  coreMesh.name = 'Slipcase_CoreTape';
  root.add(coreMesh);

  // 左侧标签面
  const labelMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(0.75 * depth, 0.8 * height),
    new THREE.MeshStandardMaterial({ color: 0xf2efe6, roughness: 0.8 }),
  );
  labelMesh.name = 'Slipcase_CoreLabel';
  labelMesh.position.set(-width / 2 - 0.001, 0, 0);
  labelMesh.rotation.y = -Math.PI / 2;
  root.add(labelMesh);

  // 2. 封套三面 Plane（外扩 +0.004，偏移 0.002；外层贴展开图，内侧纸背 0xd9d6cc）
  const printedMat = createSleevePrintedMaterial(texture);
  const innerPaperMat = new THREE.MeshStandardMaterial({
    color: 0xd9d6cc,
    roughness: 0.9,
    side: THREE.DoubleSide,
  });

  const frontGeo = new THREE.PlaneGeometry(width + 0.004, height);
  setPlaneHorizontalUv(frontGeo, folds.right, 1);
  const frontMesh = new THREE.Mesh(frontGeo, printedMat);
  frontMesh.position.set(0, 0, depth / 2 + 0.002);
  root.add(frontMesh);
  const frontBack = new THREE.Mesh(frontGeo, innerPaperMat);
  frontBack.position.set(0, 0, depth / 2 + 0.0016);
  root.add(frontBack);

  const spineGeo = new THREE.PlaneGeometry(depth + 0.004, height);
  setPlaneHorizontalUv(spineGeo, folds.left, folds.right);
  const spineMesh = new THREE.Mesh(spineGeo, printedMat);
  spineMesh.position.set(-width / 2 - 0.002, 0, 0);
  spineMesh.rotation.y = -Math.PI / 2;
  root.add(spineMesh);
  const spineBack = new THREE.Mesh(spineGeo, innerPaperMat);
  spineBack.position.set(-width / 2 - 0.0016, 0, 0);
  spineBack.rotation.y = -Math.PI / 2;
  root.add(spineBack);

  const backGeo = new THREE.PlaneGeometry(width + 0.004, height);
  setPlaneHorizontalUv(backGeo, 0, folds.left);
  const backMesh = new THREE.Mesh(backGeo, printedMat);
  backMesh.position.set(0, 0, -depth / 2 - 0.002);
  backMesh.rotation.y = Math.PI;
  root.add(backMesh);
  const backInner = new THREE.Mesh(backGeo, innerPaperMat);
  backInner.position.set(0, 0, -depth / 2 - 0.0016);
  backInner.rotation.y = Math.PI;
  root.add(backInner);

  // 3. 透明壳
  const shellMesh = new THREE.Mesh(
    new RoundedBoxGeometry(width, height, depth, 3, 0.02),
    createOpacityShellMaterial(),
  );
  shellMesh.name = 'Slipcase_Shell';
  shellMesh.renderOrder = 1;
  root.add(shellMesh);

  return root;
}

/**
 * 创建贴好展开图的 VHS 3D 盒子装配体（侧栏小盒与舞台大盒共用同一造型）。
 * 调用方负责通过 `disposeVhsBoxMesh` 释放 GPU 资源。
 *
 * @param texture 展开图纹理
 * @param imageWidth 图像素宽
 * @param imageHeight 图像素高
 * @param folds 折线
 * @param options 盒型与渲染选项
 */
export function createVhsBoxMesh(
  texture: THREE.Texture,
  imageWidth: number,
  imageHeight: number,
  folds: VhsSpreadFolds,
  options: VhsBoxMeshOptions = {},
): THREE.Group {
  const dims = vhsBoxDimensionsFromSpread(imageWidth, imageHeight, folds);
  const caseType = resolveVhsCaseType(options.caseType);

  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.max(1, options.maxAnisotropy ?? 8);
  texture.needsUpdate = true;

  const group =
    caseType === 'slipcase'
      ? createSlipcaseGroup(texture, dims, folds)
      : createClamshellGroup(texture, dims, folds, options.clamshellShellMode ?? 'transmission');

  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.castShadow = false;
      obj.receiveShadow = false;
    }
  });

  return group;
}

/**
 * 释放盒体装配体占用的全部几何体、材质与贴图 GPU 资源。
 *
 * @param root `createVhsBoxMesh` 的返回值
 */
export function disposeVhsBoxMesh(root: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    geometries.add(obj.geometry);
    const list = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of list) {
      materials.add(mat);
      if ('map' in mat && mat.map instanceof THREE.Texture) {
        textures.add(mat.map);
      }
    }
  });

  for (const tex of textures) tex.dispose();
  for (const mat of materials) mat.dispose();
  for (const geo of geometries) geo.dispose();
}
