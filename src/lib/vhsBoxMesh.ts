/**
 * 用展开图 folds 给参数化盒体贴 UV。顶 / 底 / 开口侧面保持深色塑料，不取样 spread。
 */

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { vhsBoxDimensionsFromSpread, type VhsSpreadFolds } from './vhsBoxGeometry';

const PLASTIC = {
  color: 0x333333,
  roughness: 0.55,
  metalness: 0.05,
  clearcoat: 0.5,
  clearcoatRoughness: 0.3,
};

/**
 * 按顶点位置把 rounded-box UV 映射到展开图的 back / spine / front。
 * 顶 / 底 / 开口侧面保持原 UV，材质不取样 spread。
 *
 * @param geometry 已生成的圆角盒
 * @param folds 书脊左右折线
 */
export function applyVhsSpreadUvs(geometry: THREE.BufferGeometry, folds: VhsSpreadFolds): void {
  const pos = geometry.getAttribute('position');
  const nrm = geometry.getAttribute('normal');
  const uv = geometry.getAttribute('uv');
  if (!pos || !nrm || !uv) return;

  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  if (!box) return;
  const width = Math.max(1e-6, box.max.x - box.min.x);
  const height = Math.max(1e-6, box.max.y - box.min.y);
  const depth = Math.max(1e-6, box.max.z - box.min.z);

  for (let i = 0; i < pos.count; i += 1) {
    const nx = nrm.getX(i);
    const ny = nrm.getY(i);
    const nz = nrm.getZ(i);
    const ax = Math.abs(nx);
    const ay = Math.abs(ny);
    const az = Math.abs(nz);
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const v = (y - box.min.y) / height;

    if (ay >= ax && ay >= az) {
      continue;
    }

    if (az >= ax) {
      if (nz >= 0) {
        const uFront = (x - box.min.x) / width;
        uv.setXY(i, folds.right + uFront * (1 - folds.right), v);
      } else {
        const uBack = (box.max.x - x) / width;
        uv.setXY(i, uBack * folds.left, v);
      }
      continue;
    }

    if (nx < 0) {
      const uSpine = (z - box.min.z) / depth;
      uv.setXY(i, folds.left + uSpine * (folds.right - folds.left), v);
    }
  }

  uv.needsUpdate = true;
}

/**
 * 创建贴好展开图的 VHS 盒。调用方负责 dispose geometry / material / map。
 *
 * @param texture 展开图纹理
 * @param imageWidth 图像素宽
 * @param imageHeight 图像素高
 * @param folds 折线
 */
export function createVhsBoxMesh(
  texture: THREE.Texture,
  imageWidth: number,
  imageHeight: number,
  folds: VhsSpreadFolds,
): THREE.Mesh {
  const dims = vhsBoxDimensionsFromSpread(imageWidth, imageHeight, folds);
  const geometry = new RoundedBoxGeometry(dims.width, dims.height, dims.depth, 3, 0.02);
  applyVhsSpreadUvs(geometry, folds);

  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  texture.needsUpdate = true;

  const printed = new THREE.MeshPhysicalMaterial({
    map: texture,
    roughness: 0.48,
    metalness: 0.02,
    clearcoat: 0.35,
    clearcoatRoughness: 0.4,
  });
  const plastic = new THREE.MeshPhysicalMaterial(PLASTIC);

  const materials = [
    plastic, // +X 开口侧面
    printed, // -X 书脊
    plastic, // +Y 顶
    plastic, // -Y 底
    printed, // +Z 正面
    printed, // -Z 背面
  ];

  const mesh = new THREE.Mesh(geometry, materials);
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  return mesh;
}

/**
 * 释放盒体占用的 GPU 资源。
 *
 * @param mesh `createVhsBoxMesh` 的返回值
 */
export function disposeVhsBoxMesh(mesh: THREE.Mesh): void {
  mesh.geometry.dispose();
  const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  for (const material of materials) {
    if (material instanceof THREE.MeshPhysicalMaterial && material.map) {
      material.map.dispose();
    }
    material.dispose();
  }
}
