import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { ComputeNode, NetworkLink, ResourceHealth } from '@infralab/domain-models';

interface Topology3DCanvasProps {
  nodes: ComputeNode[];
  links: NetworkLink[];
  selectedNodeId: string | null;
  onSelectNode: (nodeId: string) => void;
}

const HEALTH_COLOR_HEX: Record<ResourceHealth, number> = {
  healthy: 0x10b981,
  degraded: 0xf59e0b,
  critical: 0xef4444,
  offline: 0x64748b,
};

const _vec3A = new THREE.Vector3();
const _vec3B = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3(1, 1, 1);

function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 60);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.55)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.22)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createFloorGridTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#0c121b';
  ctx.fillRect(0, 0, 512, 512);

  ctx.strokeStyle = 'rgba(56, 189, 248, 0.08)';
  ctx.lineWidth = 1;
  for (let i = 0; i <= 512; i += 32) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 512);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(512, i);
    ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(56, 189, 248, 0.16)';
  ctx.lineWidth = 2;
  ctx.strokeRect(0, 0, 512, 512);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(16, 16);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

function buildCompositeNodeAssembly(
  node: ComputeNode,
  shadowTex: THREE.CanvasTexture
): {
  root: THREE.Group;
  capGroup: THREE.Group;
  statusMat: THREE.MeshStandardMaterial;
  hitProxy: THREE.Mesh;
} {
  const root = new THREE.Group();
  root.position.set(node.position3d[0], 0, node.position3d[2]);

  // 1. Grounded radial contact shadow plane slightly above floor to eliminate floating look
  const shadowGeo = new THREE.PlaneGeometry(2.3, 2.3);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.52,
  });
  const shadowPlane = new THREE.Mesh(shadowGeo, shadowMat);
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = 0.01;
  root.add(shadowPlane);

  // 2. Stepped Extruded Beveled Base Plinth (Primary foundation)
  const plinthShape = new THREE.Shape();
  plinthShape.moveTo(-0.72, -0.72);
  plinthShape.lineTo(0.72, -0.72);
  plinthShape.lineTo(0.72, 0.72);
  plinthShape.lineTo(-0.72, 0.72);
  plinthShape.closePath();

  const plinthGeo = new THREE.ExtrudeGeometry(plinthShape, {
    depth: 0.14,
    bevelEnabled: true,
    bevelThickness: 0.03,
    bevelSize: 0.03,
    bevelSegments: 2,
  });
  plinthGeo.rotateX(-Math.PI / 2);
  const plinthMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.72,
    metalness: 0.25,
  });
  const plinthMesh = new THREE.Mesh(plinthGeo, plinthMat);
  plinthMesh.position.y = 0.03;
  plinthMesh.castShadow = true;
  plinthMesh.receiveShadow = true;
  root.add(plinthMesh);

  // 3. Primary Chassis Core (varied metalness/roughness >= 0.25 delta vs plinth)
  const isNetworkAppliance = node.role === 'firewall' || node.role === 'router';
  const bodyHeight = node.role === 'k8s-control' ? 1.55 : isNetworkAppliance ? 0.95 : 1.35;
  const bodyColor =
    node.role === 'firewall'
      ? 0x2a1b24
      : node.role === 'router'
      ? 0x16293d
      : node.role === 'database'
      ? 0x1d263b
      : 0x172030;

  const chassisGeo = new THREE.BoxGeometry(1.12, bodyHeight, 1.06);
  const chassisMat = new THREE.MeshStandardMaterial({
    color: bodyColor,
    roughness: 0.36,
    metalness: 0.68,
  });
  const chassis = new THREE.Mesh(chassisGeo, chassisMat);
  chassis.position.y = 0.17 + bodyHeight / 2;
  chassis.castShadow = true;
  chassis.receiveShadow = true;
  root.add(chassis);

  // 4. Secondary Brushed Metal Rack Rails + Louver Faceplate
  const railMat = new THREE.MeshPhysicalMaterial({
    color: 0x94a3b8,
    roughness: 0.18,
    metalness: 0.92,
    clearcoat: 0.4,
  });
  const railGeo = new THREE.BoxGeometry(0.06, bodyHeight * 0.92, 0.06);
  const leftRail = new THREE.Mesh(railGeo, railMat);
  leftRail.position.set(-0.54, 0.17 + bodyHeight / 2, 0.54);
  const rightRail = new THREE.Mesh(railGeo, railMat);
  rightRail.position.set(0.54, 0.17 + bodyHeight / 2, 0.54);
  root.add(leftRail, rightRail);

  // 5. Recessed Server Blades / Firewall Port Bank (Secondary read)
  const bayMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.85,
    metalness: 0.15,
  });
  const bladeGeo = new THREE.BoxGeometry(0.88, 0.12, 0.05);
  const bladeCount = isNetworkAppliance ? 3 : 4;
  for (let b = 0; b < bladeCount; b++) {
    const blade = new THREE.Mesh(bladeGeo, bayMat);
    blade.position.set(0, 0.35 + b * 0.24, 0.54);
    root.add(blade);
  }

  // 6. Accent Status Telemetry Light Bar
  const statusMat = new THREE.MeshStandardMaterial({
    color: HEALTH_COLOR_HEX[node.health],
    emissive: HEALTH_COLOR_HEX[node.health],
    emissiveIntensity: 0.85,
    roughness: 0.25,
    metalness: 0.1,
  });
  const statusBar = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.07, 0.06), statusMat);
  statusBar.position.set(0, 0.17 + bodyHeight - 0.12, 0.55);
  root.add(statusBar);

  // 7. Explodable Upper Hood / Role-Specific Top Assembly (LatheGeometry / Antenna / Storage)
  const capGroup = new THREE.Group();
  capGroup.position.set(0, 0.17 + bodyHeight, 0);

  const topPlate = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.08, 1.1), railMat);
  topPlate.position.y = 0.04;
  topPlate.castShadow = true;
  capGroup.add(topPlate);

  if (node.role === 'router' || node.role === 'firewall') {
    const lathePts = [
      new THREE.Vector2(0.01, 0),
      new THREE.Vector2(0.16, 0.03),
      new THREE.Vector2(0.11, 0.16),
      new THREE.Vector2(0.05, 0.36),
      new THREE.Vector2(0.02, 0.42),
    ];
    const mastGeo = new THREE.LatheGeometry(lathePts, 16);
    const mast = new THREE.Mesh(mastGeo, railMat);
    mast.position.set(0, 0.08, 0);
    capGroup.add(mast);
  } else if (node.role === 'database') {
    const drumPts = [
      new THREE.Vector2(0.01, 0),
      new THREE.Vector2(0.32, 0.02),
      new THREE.Vector2(0.32, 0.28),
      new THREE.Vector2(0.01, 0.3),
    ];
    const drumGeo = new THREE.LatheGeometry(drumPts, 24);
    const drum = new THREE.Mesh(drumGeo, chassisMat);
    drum.position.set(0, 0.08, 0);
    capGroup.add(drum);
  } else {
    const podCap = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.18, 0.72), chassisMat);
    podCap.position.y = 0.17;
    capGroup.add(podCap);
  }
  root.add(capGroup);

  // 8. Invisible Proxy Collision Box on Layer 1 for fast Raycasting
  const hitProxy = new THREE.Mesh(
    new THREE.BoxGeometry(1.5, 2.2, 1.5),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  hitProxy.position.y = 1.1;
  hitProxy.layers.set(1);
  hitProxy.userData.nodeId = node.id;
  root.add(hitProxy);

  return { root, capGroup, statusMat, hitProxy };
}

export const Topology3DCanvas: React.FC<Topology3DCanvasProps> = ({
  nodes,
  links,
  selectedNodeId,
  onSelectNode,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const nodesRef = useRef(nodes);
  const linksRef = useRef(links);
  const selectedIdRef = useRef(selectedNodeId);
  const onSelectRef = useRef(onSelectNode);

  nodesRef.current = nodes;
  linksRef.current = links;
  selectedIdRef.current = selectedNodeId;
  onSelectRef.current = onSelectNode;

  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [explodeRatio, setExplodeRatio] = useState(0);
  const [cameraPreset, setCameraPreset] = useState<'overview' | 'perimeter' | 'cluster'>('overview');
  const [contextLost, setContextLost] = useState(false);

  const explodeTargetRef = useRef(0);
  const cameraTargetPresetRef = useRef<{
    active: boolean;
    pos: THREE.Vector3;
    lookAt: THREE.Vector3;
  }>({
    active: false,
    pos: new THREE.Vector3(0, 8.2, 11.5),
    lookAt: new THREE.Vector3(0, 0.7, 0),
  });

  useEffect(() => {
    explodeTargetRef.current = explodeRatio;
  }, [explodeRatio]);

  const applyCameraPreset = (preset: 'overview' | 'perimeter' | 'cluster') => {
    setCameraPreset(preset);
    if (preset === 'overview') {
      cameraTargetPresetRef.current = {
        active: true,
        pos: new THREE.Vector3(0, 8.2, 11.5),
        lookAt: new THREE.Vector3(0, 0.7, 0),
      };
    } else if (preset === 'perimeter') {
      cameraTargetPresetRef.current = {
        active: true,
        pos: new THREE.Vector3(-8.5, 4.6, 6.2),
        lookAt: new THREE.Vector3(-4, 0.8, 0),
      };
    } else {
      cameraTargetPresetRef.current = {
        active: true,
        pos: new THREE.Vector3(7.5, 5.4, 7.6),
        lookAt: new THREE.Vector3(3.8, 0.8, -0.5),
      };
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key.toLowerCase() === 'h' &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA'
      ) {
        setDockCollapsed((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = (() => {
      const probeCanvas = document.createElement('canvas');
      const gl = probeCanvas.getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    const width = container.clientWidth || 960;
    const height = container.clientHeight || 520;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b1018);
    scene.fog = new THREE.FogExp2(0x0b1018, 0.032);

    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 120);
    camera.position.set(0, 8.2, 11.5);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const handleContextRestored = () => {
      setContextLost(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    pmremGenerator.dispose();

    // 3-point Warm/Cool Lighting Rig
    const hemiLight = new THREE.HemisphereLight(0x9ec5ff, 0x161f2c, 0.75);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff1dc, 1.85);
    keyLight.position.set(9, 14, 10);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.left = -12;
    keyLight.shadow.camera.right = 12;
    keyLight.shadow.camera.top = 12;
    keyLight.shadow.camera.bottom = -12;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.65);
    rimLight.position.set(-10, 8, -10);
    scene.add(rimLight);

    // Ground floor + procedural grid
    const shadowTex = createContactShadowTexture();
    const gridTex = createFloorGridTexture(renderer.capabilities.getMaxAnisotropy());
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(60, 60),
      new THREE.MeshStandardMaterial({
        map: gridTex,
        roughness: 0.82,
        metalness: 0.15,
      })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0;
    floor.receiveShadow = true;
    scene.add(floor);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.maxPolarAngle = Math.PI * 0.46;
    controls.minDistance = 4;
    controls.maxDistance = 26;
    controls.target.set(0, 0.7, 0);
    controls.addEventListener('start', () => {
      cameraTargetPresetRef.current.active = false;
    });

    // Assemble procedural nodes
    const nodeAssemblies: Record<
      string,
      {
        root: THREE.Group;
        capGroup: THREE.Group;
        statusMat: THREE.MeshStandardMaterial;
        baseCapY: number;
      }
    > = {};
    const raycastTargets: THREE.Mesh[] = [];

    for (const node of nodesRef.current) {
      const built = buildCompositeNodeAssembly(node, shadowTex);
      scene.add(built.root);
      nodeAssemblies[node.id] = {
        root: built.root,
        capGroup: built.capGroup,
        statusMat: built.statusMat,
        baseCapY: built.capGroup.position.y,
      };
      raycastTargets.push(built.hitProxy);
    }

    // Selection ring on floor
    const ringGeo = new THREE.RingGeometry(0.95, 1.08, 36);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
    });
    const selectionRing = new THREE.Mesh(ringGeo, ringMat);
    selectionRing.position.y = 0.025;
    selectionRing.visible = false;
    scene.add(selectionRing);

    // Network links using TubeGeometry
    const linkMeshes: Record<string, { mat: THREE.MeshStandardMaterial; curve: THREE.LineCurve3 }> = {};
    for (const link of linksRef.current) {
      const src = nodesRef.current.find((n) => n.id === link.sourceId);
      const dst = nodesRef.current.find((n) => n.id === link.targetId);
      if (!src || !dst) continue;
      const curve = new THREE.LineCurve3(
        new THREE.Vector3(src.position3d[0], 0.25, src.position3d[2]),
        new THREE.Vector3(dst.position3d[0], 0.25, dst.position3d[2])
      );
      const tubeGeo = new THREE.TubeGeometry(curve, 8, 0.045, 8, false);
      const mat = new THREE.MeshStandardMaterial({
        color: link.partitioned ? 0xef4444 : 0x0284c7,
        emissive: link.partitioned ? 0x7f1d1d : 0x075985,
        emissiveIntensity: 0.65,
        roughness: 0.35,
        metalness: 0.6,
      });
      const mesh = new THREE.Mesh(tubeGeo, mat);
      scene.add(mesh);
      linkMeshes[link.id] = { mat, curve };
    }

    // InstancedMesh traffic packets (>20 repeated dynamic items)
    const packetCount = Math.max(24, linksRef.current.length * 6);
    const packetGeo = new THREE.BoxGeometry(0.14, 0.14, 0.14);
    const packetMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.9,
      roughness: 0.2,
      metalness: 0.3,
    });
    const packetInstances = new THREE.InstancedMesh(packetGeo, packetMat, packetCount);
    packetInstances.frustumCulled = false;
    scene.add(packetInstances);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Raycasting pointer selection
    const raycaster = new THREE.Raycaster();
    raycaster.layers.set(1);
    const pointer = new THREE.Vector2();
    let downX = 0;
    let downY = 0;

    const handlePointerDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
    };

    const handlePointerUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(raycastTargets, false);
      if (hits.length > 0) {
        const hitNodeId = hits[0].object.userData.nodeId as string | undefined;
        if (hitNodeId) {
          onSelectRef.current(hitNodeId);
        }
      }
    };

    renderer.domElement.addEventListener('pointerdown', handlePointerDown);
    renderer.domElement.addEventListener('pointerup', handlePointerUp);

    const handleResize = () => {
      if (!container) return;
      const w = container.clientWidth || 960;
      const h = container.clientHeight || 520;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(container);

    let frameId = 0;
    let disposed = false;
    let lastTime = performance.now();
    let currentExplode = 0;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const status = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (status === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    const tick = () => {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min(0.1, (now - lastTime) / 1000);
      lastTime = now;

      // Update node health visuals & smoothly damp exploded caps
      currentExplode = THREE.MathUtils.damp(currentExplode, explodeTargetRef.current, 6, dt);
      for (const node of nodesRef.current) {
        const assembly = nodeAssemblies[node.id];
        if (!assembly) continue;
        const targetColor = HEALTH_COLOR_HEX[node.health];
        assembly.statusMat.color.setHex(targetColor);
        assembly.statusMat.emissive.setHex(targetColor);
        assembly.capGroup.position.y = assembly.baseCapY + currentExplode * 0.75;
      }

      // Selection ring positioning
      const selected = nodesRef.current.find((n) => n.id === selectedIdRef.current);
      if (selected) {
        selectionRing.visible = true;
        selectionRing.position.set(selected.position3d[0], 0.025, selected.position3d[2]);
      } else {
        selectionRing.visible = false;
      }

      // Update link materials & instanced packet positions
      const activeLinks = linksRef.current;
      for (let i = 0; i < packetCount; i++) {
        const link = activeLinks[i % Math.max(1, activeLinks.length)];
        const entry = link ? linkMeshes[link.id] : undefined;
        if (!link || !entry) continue;

        entry.mat.color.setHex(link.partitioned ? 0xef4444 : 0x0284c7);
        entry.mat.emissive.setHex(link.partitioned ? 0x991b1b : 0x075985);

        if (link.partitioned || link.throughputMbps <= 0) {
          _scale.set(0.001, 0.001, 0.001);
          _vec3A.set(0, -10, 0);
        } else {
          const speed = 0.25 + (link.throughputMbps / Math.max(1, link.bandwidthMbps)) * 0.6;
          const phase = ((now * 0.001 * speed + i * 0.17) % 1 + 1) % 1;
          entry.curve.getPoint(phase, _vec3A);
          _vec3A.y += 0.08;
          _scale.set(1, 1, 1);
        }
        _mat4.compose(_vec3A, _quat, _scale);
        packetInstances.setMatrixAt(i, _mat4);
      }
      packetInstances.instanceMatrix.needsUpdate = true;

      // Damped camera presets
      if (cameraTargetPresetRef.current.active) {
        const target = cameraTargetPresetRef.current;
        camera.position.x = THREE.MathUtils.damp(camera.position.x, target.pos.x, 5, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, target.pos.y, 5, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, target.pos.z, 5, dt);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, target.lookAt.x, 5, dt);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, target.lookAt.y, 5, dt);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, target.lookAt.z, 5, dt);
        if (_vec3B.copy(camera.position).distanceTo(target.pos) < 0.05) {
          target.active = false;
        }
      }

      controls.update();
      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('pointerdown', handlePointerDown);
      renderer.domElement.removeEventListener('pointerup', handlePointerUp);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);
      controls.dispose();
      shadowTex.dispose();
      gridTex.dispose();
      scene.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.geometry?.dispose();
          if (Array.isArray(m.material)) m.material.forEach((mat) => mat.dispose());
          else m.material?.dispose();
        }
      });
      renderer.dispose();
      if (renderer.domElement.parentElement === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div className="relative w-full h-[520px] rounded-xl overflow-hidden border border-slate-800 bg-[#0b1018]">
      {/* Isolated WebGL canvas mount container */}
      <div ref={mountRef} className="w-full h-full" />

      {contextLost && (
        <div className="absolute inset-0 flex items-center justify-center bg-slate-950/95 text-slate-200 text-sm">
          WebGL rendering context suspended. Restoring simulated topology viewport...
        </div>
      )}

      {/* Minimal top-left title */}
      <div className="pointer-events-none absolute top-3 left-3 px-3 py-1.5 rounded-lg bg-slate-950/90 border border-slate-800 text-xs text-slate-200">
        <span className="font-semibold">Simulated Infrastructure Topology</span>
        <span className="mx-2 text-slate-600">·</span>
        <span className="text-slate-400">Click node to inspect</span>
      </div>

      {/* Collapsible Bottom Control Dock (solid/rgba surface, no backdrop-filter, <= 15% height) */}
      <div
        className="absolute bottom-3 left-1/2 -translate-x-1/2 max-w-[94%] flex flex-col items-center z-10 transition-transform duration-200"
        style={{ transform: dockCollapsed ? 'translate(-50%, calc(100% - 28px))' : 'translate(-50%, 0)' }}
      >
        <button
          type="button"
          onClick={() => setDockCollapsed((p) => !p)}
          className="px-3 py-1 text-[11px] font-medium rounded-t-lg bg-slate-900 border border-b-0 border-slate-700 text-slate-200 hover:bg-slate-800 whitespace-nowrap"
        >
          {dockCollapsed ? 'Show Controls (H)' : 'Hide Controls (H)'}
        </button>

        <div className="flex flex-wrap items-center gap-4 px-4 py-2 rounded-lg bg-slate-950/95 border border-slate-800 text-xs text-slate-200">
          <div className="flex items-center gap-1.5">
            <span className="text-slate-400 whitespace-nowrap">Camera:</span>
            {(['overview', 'perimeter', 'cluster'] as const).map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => applyCameraPreset(preset)}
                className={`px-2.5 py-1 rounded text-xs font-medium capitalize whitespace-nowrap ${
                  cameraPreset === preset
                    ? 'bg-cyan-600 text-white'
                    : 'bg-slate-900 text-slate-300 hover:bg-slate-800'
                }`}
              >
                {preset}
              </button>
            ))}
          </div>

          <label className="flex items-center gap-2 whitespace-nowrap">
            <span className="text-slate-400">Chassis Inspect:</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={explodeRatio}
              onChange={(e) => setExplodeRatio(Number(e.target.value))}
              className="w-24 accent-cyan-500"
            />
            <span className="font-mono tabular-nums w-8 text-right">
              {Math.round(explodeRatio * 100)}%
            </span>
          </label>
        </div>
      </div>
    </div>
  );
};
