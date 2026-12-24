import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  Box,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  Eye,
  Grid,
  PackagePlus,
  RotateCcw,
  Search,
  Sparkles,
  Wrench,
} from 'lucide-react';
import type { ProjectRecord } from '../../shared/types.ts';
import { api, type AssetToolItem, type Model3dBlueprint, type ModelPartSpec } from '../lib/api.ts';
import { downloadFile } from '../lib/download.ts';

interface Props {
  activeProject: ProjectRecord | null;
  onRefreshOverview: () => void;
}

interface PresetMeta {
  id: string;
  name: string;
  category: string;
  description: string;
  partCount: number;
  accentColor: string;
}

interface GeneratedExportInfo {
  blueprint: Model3dBlueprint;
  glbPath: string;
  objPath: string;
  mtlPath: string;
  tscnPath: string | null;
  glbSizeBytes: number;
  vertices: number;
  triangles: number;
  providerUsed: 'gemini' | 'procedural-sculptor';
  notice: string | null;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, size * 0.05, size / 2, size / 2, size * 0.5);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.62)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.24)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function buildGeometryForPart(part: ModelPartSpec): THREE.BufferGeometry {
  const seg = Math.max(8, Math.min(40, part.segments ?? 20));
  switch (part.shape) {
    case 'cylinder':
      return new THREE.CylinderGeometry(1, 1, 1, seg, 1);
    case 'cone':
      return new THREE.ConeGeometry(1, 1, seg, 1);
    case 'pyramid':
      return new THREE.ConeGeometry(1, 1, 4, 1);
    case 'sphere':
      return new THREE.SphereGeometry(0.5, seg, Math.max(10, Math.floor(seg * 0.75)));
    case 'icosphere':
      return new THREE.IcosahedronGeometry(0.5, 1);
    case 'capsule':
      return new THREE.CapsuleGeometry(0.35, 0.6, 6, Math.max(12, seg));
    case 'torus':
      return new THREE.TorusGeometry(0.5, 0.16, 14, Math.max(20, seg));
    case 'box':
    default:
      return new THREE.BoxGeometry(1, 1, 1, 1, 1, 1);
  }
}

function computeBlueprintStats(blueprint: Model3dBlueprint | null): { parts: number; estTris: number } {
  if (!blueprint) return { parts: 0, estTris: 0 };
  let estTris = 0;
  for (const p of blueprint.parts) {
    const seg = p.segments ?? 20;
    if (p.shape === 'box') estTris += 12;
    else if (p.shape === 'pyramid') estTris += 6;
    else if (p.shape === 'cylinder') estTris += seg * 4;
    else if (p.shape === 'cone') estTris += seg * 2;
    else if (p.shape === 'sphere' || p.shape === 'capsule') estTris += seg * 18;
    else if (p.shape === 'torus') estTris += seg * 24;
    else estTris += 80;
  }
  return { parts: blueprint.parts.length, estTris };
}

function disposeGroup(group: THREE.Group) {
  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose();
      if (Array.isArray(obj.material)) {
        obj.material.forEach((m) => m.dispose());
      } else {
        obj.material.dispose();
      }
    }
  });
  group.clear();
}

export function Model3dStudioView({ activeProject, onRefreshOverview }: Props) {
  const [subTab, setSubTab] = useState<'studio' | 'assets'>('studio');

  // 3D Studio state
  const [presets, setPresets] = useState<PresetMeta[]>([]);
  const [blueprints, setBlueprints] = useState<Model3dBlueprint[]>([]);
  const [selectedPresetId, setSelectedPresetId] = useState<string>('tactical-rover');
  const [activeBlueprint, setActiveBlueprint] = useState<Model3dBlueprint | null>(null);
  const [prompt, setPrompt] = useState('');
  const [useAi3d, setUseAi3d] = useState(true);
  const [wireframe, setWireframe] = useState(false);
  const [turntable, setTurntable] = useState(false);
  const [dockOpen, setDockOpen] = useState(true);
  const [busy3d, setBusy3d] = useState(false);
  const [lastExport, setLastExport] = useState<GeneratedExportInfo | null>(null);

  // 100 Asset Tools state
  const [tools, setTools] = useState<AssetToolItem[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [activeCategory, setActiveCategory] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedToolIds, setSelectedToolIds] = useState<number[]>([]);
  const [runningToolId, setRunningToolId] = useState<number | null>(null);
  const [batchBusy, setBatchBusy] = useState(false);
  const [completedTools, setCompletedTools] = useState<Record<number, string>>({});

  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Three.js refs
  const mountRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const modelGroupRef = useRef<THREE.Group | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const contactPlaneRef = useRef<THREE.Mesh | null>(null);
  const isSoftwareGlRef = useRef(false);
  const turntableRef = useRef(false);
  const wireframeRef = useRef(false);
  const requestRenderRef = useRef<(() => void) | null>(null);
  const resetCameraRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    turntableRef.current = turntable;
    if (turntable) requestRenderRef.current?.();
  }, [turntable]);

  useEffect(() => {
    wireframeRef.current = wireframe;
    const grp = modelGroupRef.current;
    if (grp) {
      grp.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial) {
          obj.material.wireframe = wireframe;
        }
      });
      requestRenderRef.current?.();
    }
  }, [wireframe]);

  // Fetch presets & 100 asset tools once
  useEffect(() => {
    void api
      .get3dPresets()
      .then((res) => {
        const safePresets = Array.isArray(res?.presets) ? res.presets : [];
        const safeBlueprints = Array.isArray(res?.blueprints) ? res.blueprints : [];
        setPresets(safePresets);
        setBlueprints(safeBlueprints);
        if (safeBlueprints.length > 0) {
          setSelectedPresetId(safeBlueprints[0].id);
          setActiveBlueprint(safeBlueprints[0]);
        }
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load 3D presets.'));

    void api
      .getAssetTools()
      .then((res) => {
        setTools(Array.isArray(res?.items) ? res.items : []);
        setCategories(Array.isArray(res?.categories) ? res.categories : []);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load asset tools.'));
  }, []);

  // Helper to mount/update blueprint meshes in Three.js scene
  const applyBlueprintToScene = useCallback((bp: Model3dBlueprint | null, recenterCamera = true) => {
    const group = modelGroupRef.current;
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    const contactPlane = contactPlaneRef.current;
    if (!group || !bp) return;

    disposeGroup(group);

    for (const part of bp.parts) {
      const geo = buildGeometryForPart(part);
      const isGlossy = part.roughness < 0.25 && part.metalness > 0.55;
      const mat = isGlossy
        ? new THREE.MeshPhysicalMaterial({
            color: new THREE.Color(part.color),
            metalness: part.metalness,
            roughness: Math.max(0.05, part.roughness),
            clearcoat: 0.75,
            clearcoatRoughness: 0.12,
            wireframe: wireframeRef.current,
            emissive: part.emissive ? new THREE.Color(part.emissive) : new THREE.Color(0x000000),
            emissiveIntensity: part.emissive ? (part.emissiveIntensity ?? 1) : 0,
          })
        : new THREE.MeshStandardMaterial({
            color: new THREE.Color(part.color),
            metalness: part.metalness,
            roughness: Math.max(0.05, part.roughness),
            wireframe: wireframeRef.current,
            emissive: part.emissive ? new THREE.Color(part.emissive) : new THREE.Color(0x000000),
            emissiveIntensity: part.emissive ? (part.emissiveIntensity ?? 1) : 0,
          });

      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = part.name;
      mesh.position.set(part.position[0], part.position[1], part.position[2]);
      if (part.rotation) {
        mesh.rotation.set(
          THREE.MathUtils.degToRad(part.rotation[0]),
          THREE.MathUtils.degToRad(part.rotation[1]),
          THREE.MathUtils.degToRad(part.rotation[2])
        );
      }
      mesh.scale.set(part.scale[0], part.scale[1], part.scale[2]);
      mesh.castShadow = !isSoftwareGlRef.current;
      mesh.receiveShadow = !isSoftwareGlRef.current;
      group.add(mesh);
    }

    // Ground strictly at y = 0 and center horizontally
    group.position.set(0, 0, 0);
    const box = new THREE.Box3().setFromObject(group);
    if (!box.isEmpty()) {
      const center = box.getCenter(new THREE.Vector3());
      group.position.set(-center.x, -box.min.y, -center.z);
      const size = box.getSize(new THREE.Vector3());
      const radius = Math.max(size.x, size.y, size.z) * 0.65;

      if (contactPlane) {
        const foot = Math.max(size.x, size.z) * 1.65;
        contactPlane.scale.set(foot, foot, 1);
      }

      if (recenterCamera && camera && controls) {
        const dist = Math.max(2.6, radius * 2.55);
        camera.position.set(dist * 0.85, Math.max(1.2, size.y * 0.72), dist * 0.92);
        controls.target.set(0, Math.max(0.35, size.y * 0.44), 0);
        controls.update();
      }
    }

    requestRenderRef.current?.();
  }, []);

  // Initialize Three.js WebGL Studio when on studio tab
  useEffect(() => {
    if (subTab !== 'studio') return;
    const container = mountRef.current;
    if (!container) return;

    const width = Math.max(300, container.clientWidth);
    const height = Math.max(300, container.clientHeight);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        powerPreference: 'high-performance',
      });
    } catch {
      container.innerHTML =
        '<div style="height:100%;display:flex;align-items:center;justify-content:center;padding:24px;text-align:center;color:#ABA396;font-size:13px;">3D WebGL preview is unavailable on this device, but you can still export .OBJ &amp; .TSCN models below.</div>';
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;

    // Detect software WebGL renderer (e.g. SwiftShader/llvmpipe) to adapt shadow cost
    let isSoftwareGl = false;
    try {
      const gl = renderer.getContext();
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      if (dbg) {
        const r = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL));
        isSoftwareGl = /swiftshader|llvmpipe|software/i.test(r);
      }
    } catch {
      isSoftwareGl = false;
    }
    isSoftwareGlRef.current = isSoftwareGl;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0c1017');
    scene.fog = new THREE.Fog('#0c1017', 14, 34);
    sceneRef.current = scene;

    // Procedural PBR Environment map via RoomEnvironment
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmrem.dispose();

    // Camera & OrbitControls
    const camera = new THREE.PerspectiveCamera(40, width / height, 0.05, 100);
    camera.position.set(3.8, 2.2, 4.1);
    cameraRef.current = camera;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 1.2;
    controls.maxDistance = 18;
    controls.maxPolarAngle = Math.PI * 0.495;
    controls.target.set(0, 0.7, 0);
    controlsRef.current = controls;

    // Balanced studio lighting: warm key + cool fill hemisphere + rim light
    const hemiLight = new THREE.HemisphereLight('#c8dcff', '#27231e', 0.85);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight('#fff2d6', 2.4);
    keyLight.position.set(5, 8, 5);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.near = 1;
      keyLight.shadow.camera.far = 26;
      const d = 6;
      keyLight.shadow.camera.left = -d;
      keyLight.shadow.camera.right = d;
      keyLight.shadow.camera.top = d;
      keyLight.shadow.camera.bottom = -d;
      keyLight.shadow.bias = -0.0005;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight('#8ab4f8', 1.15);
    rimLight.position.set(-5, 4, -6);
    scene.add(rimLight);

    // Subtle studio floor disk with polygonOffset + contact shadow plane
    const floorGeo = new THREE.CircleGeometry(14, 48);
    const floorMat = new THREE.MeshStandardMaterial({
      color: '#111622',
      metalness: 0.12,
      roughness: 0.86,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.004;
    floor.receiveShadow = !isSoftwareGl;
    scene.add(floor);

    const grid = new THREE.GridHelper(12, 24, '#273244', '#18202c');
    grid.position.y = -0.001;
    scene.add(grid);

    const shadowTex = createContactShadowTexture();
    const shadowGeo = new THREE.PlaneGeometry(1, 1);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
    });
    const contactPlane = new THREE.Mesh(shadowGeo, shadowMat);
    contactPlane.rotation.x = -Math.PI / 2;
    contactPlane.position.y = 0.002;
    scene.add(contactPlane);
    contactPlaneRef.current = contactPlane;

    const modelGroup = new THREE.Group();
    scene.add(modelGroup);
    modelGroupRef.current = modelGroup;

    // Coalesced on-demand rendering loop
    let rafId = 0;
    let disposed = false;
    let lastTime = performance.now();

    const draw = () => {
      rafId = 0;
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      if (turntableRef.current) {
        modelGroup.rotation.y += dt * 0.55;
      }
      controls.update();
      renderer.render(scene, camera);

      if (turntableRef.current) {
        scheduleRender();
      }
    };

    const scheduleRender = () => {
      if (disposed || rafId !== 0) return;
      rafId = requestAnimationFrame(draw);
    };
    requestRenderRef.current = scheduleRender;

    controls.addEventListener('change', scheduleRender);

    const resetCamera = () => {
      modelGroup.rotation.y = 0;
      const box = new THREE.Box3().setFromObject(modelGroup);
      if (!box.isEmpty()) {
        const size = box.getSize(new THREE.Vector3());
        const radius = Math.max(size.x, size.y, size.z) * 0.65;
        const dist = Math.max(2.6, radius * 2.55);
        camera.position.set(dist * 0.85, Math.max(1.2, size.y * 0.72), dist * 0.92);
        controls.target.set(0, Math.max(0.35, size.y * 0.44), 0);
        controls.update();
      }
      scheduleRender();
    };
    resetCameraRef.current = resetCamera;

    const handleResize = () => {
      if (!container || disposed) return;
      const w = Math.max(260, container.clientWidth);
      const h = Math.max(260, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      scheduleRender();
    };
    const ro = new ResizeObserver(handleResize);
    ro.observe(container);

    // Paint initial model if already loaded
    if (activeBlueprint) {
      applyBlueprintToScene(activeBlueprint, true);
    } else {
      scheduleRender();
    }

    return () => {
      disposed = true;
      ro.disconnect();
      if (rafId) cancelAnimationFrame(rafId);
      controls.removeEventListener('change', scheduleRender);
      controls.dispose();
      disposeGroup(modelGroup);
      floorGeo.dispose();
      floorMat.dispose();
      shadowGeo.dispose();
      shadowMat.dispose();
      shadowTex.dispose();
      envTarget.dispose();
      renderer.dispose();
      requestRenderRef.current = null;
      resetCameraRef.current = null;
      modelGroupRef.current = null;
      sceneRef.current = null;
      rendererRef.current = null;
    };
    // Intentionally mount WebGL once per tab activation; blueprint updates run in separate effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subTab]);

  // Apply updated blueprint without recreating renderer
  useEffect(() => {
    if (subTab === 'studio' && activeBlueprint) {
      applyBlueprintToScene(activeBlueprint, true);
    }
  }, [subTab, activeBlueprint, applyBlueprintToScene]);

  const handleSelectPreset = (id: string) => {
    setSelectedPresetId(id);
    const bp = blueprints.find((b) => b.id === id);
    if (bp) {
      setActiveBlueprint(bp);
      setLastExport(null);
      setNotice(null);
      setError(null);
    }
  };

  const handleGenerateAndExport = async (mode: 'preset' | 'prompt') => {
    if (!activeProject) {
      setError('Select or create a project first to save exported 3D files.');
      return;
    }
    if (mode === 'prompt' && prompt.trim().length < 3) {
      setError('Describe the 3D model you want to generate (at least 3 characters).');
      return;
    }
    setBusy3d(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.generate3dModel(
        activeProject.id,
        mode === 'preset'
          ? { presetId: selectedPresetId, useAi: false }
          : { prompt: prompt.trim(), useAi: useAi3d }
      );
      setActiveBlueprint(res.blueprint);
      setLastExport(res);
      setNotice(
        res.notice ??
          `Exported "${res.blueprint.name}" (${res.vertices} verts, ${res.triangles} tris, ${(res.glbSizeBytes / 1024).toFixed(1)} KB GLB) to ${res.glbPath}.`
      );
      onRefreshOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate 3D model.');
    } finally {
      setBusy3d(false);
    }
  };

  const filteredTools = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tools.filter((t) => {
      if (activeCategory !== 'All' && t.category !== activeCategory) return false;
      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q) ||
        t.format.toLowerCase().includes(q) ||
        String(t.id) === q
      );
    });
  }, [tools, activeCategory, searchQuery]);

  const toggleToolSelect = (id: number) => {
    setSelectedToolIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : prev.length < 12 ? [...prev, id] : prev
    );
  };

  const handleRunTool = async (tool: AssetToolItem) => {
    if (!activeProject) {
      setError('Select or create a project first to save generated assets.');
      return;
    }
    setRunningToolId(tool.id);
    setError(null);
    setNotice(null);
    try {
      const res = await api.runAssetTool(activeProject.id, tool.id);
      setCompletedTools((prev) => ({ ...prev, [tool.id]: res.filePath }));
      setNotice(res.summary);
      onRefreshOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Asset generation failed.');
    } finally {
      setRunningToolId(null);
    }
  };

  const handleBatchTools = async () => {
    if (!activeProject || selectedToolIds.length === 0) return;
    setBatchBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.runAssetToolsBatch(activeProject.id, selectedToolIds);
      const nextMap: Record<number, string> = {};
      for (const r of res.results) nextMap[r.tool.id] = r.filePath;
      setCompletedTools((prev) => ({ ...prev, ...nextMap }));
      setSelectedToolIds([]);
      setNotice(`Generated ${res.results.length} assets into ${activeProject.name}.`);
      onRefreshOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Batch asset generation failed.');
    } finally {
      setBatchBusy(false);
    }
  };

  const openPresetIn3d = (presetId?: string) => {
    if (presetId && blueprints.some((b) => b.id === presetId)) {
      setSelectedPresetId(presetId);
      setActiveBlueprint(blueprints.find((b) => b.id === presetId)!);
    }
    setSubTab('studio');
  };

  const liveStats = computeBlueprintStats(activeBlueprint);
  const handleDownloadAsset = async (relPath: string) => {
    if (!activeProject) return;
    setError(null);
    try {
      const url = `/api/projects/${encodeURIComponent(activeProject.id)}/3d/file?path=${encodeURIComponent(relPath)}`;
      const saved = await downloadFile(url, relPath.split('/').pop() || 'asset.bin');
      setNotice(`Saved ${saved}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Download failed.');
    }
  };

  return (
    <div className="space-y-5">
      {/* Header & Sub-tab Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-editorial text-2xl font-normal tracking-tight text-[#F2EEE6]">3D Studio &amp; 100 Asset Tools</h1>
          <p className="text-sm text-[#ABA396] mt-1">
            Generate real multi-part PBR 3D models (.glb, .obj, .mtl, Godot .tscn) and browse 100 ready-to-run game asset generators.
          </p>
        </div>

        <div className="inline-flex p-1 bg-[#171614] border border-[#F2EEE6]/[0.07] rounded-2xl shrink-0">
          <button
            type="button"
            onClick={() => setSubTab('studio')}
            className={`min-h-[36px] px-4 rounded-xl text-xs font-medium flex items-center gap-2 transition-colors ${
              subTab === 'studio' ? 'bg-[#D97757] text-[#1F1E1C]' : 'text-[#ABA396] hover:text-[#F2EEE6]'
            }`}
          >
            <Box className="w-3.5 h-3.5" />
            <span>3D Model Studio</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('assets')}
            className={`min-h-[36px] px-4 rounded-xl text-xs font-medium flex items-center gap-2 transition-colors ${
              subTab === 'assets' ? 'bg-[#D97757] text-[#1F1E1C]' : 'text-[#ABA396] hover:text-[#F2EEE6]'
            }`}
          >
            <Wrench className="w-3.5 h-3.5" />
            <span>100 Asset Tools</span>
          </button>
        </div>
      </div>

      {notice && (
        <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-2xl px-4 py-3 text-xs text-emerald-300 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span className="truncate">{notice}</span>
          </div>
          <button type="button" onClick={() => setNotice(null)} className="text-emerald-200 hover:underline shrink-0">
            Dismiss
          </button>
        </div>
      )}

      {error && (
        <div className="bg-red-500/10 border border-red-500/30 rounded-2xl px-4 py-3 text-xs text-red-300 flex items-center justify-between gap-3">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="text-red-200 hover:underline shrink-0">
            Dismiss
          </button>
        </div>
      )}

      {subTab === 'studio' && (
        <div className="space-y-4">
          {/* AI Prompt Sculpt Bar (outside canvas so WebGL remains completely unobstructed) */}
          <div className="bg-[#272522] border border-[#F2EEE6]/[0.07] rounded-2xl p-3.5 flex flex-col md:flex-row gap-3 items-stretch md:items-center">
            <input
              type="text"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Describe a custom 3D model (e.g. armored desert scout mech with radar pack and visor)..."
              className="flex-1 min-h-[40px] px-3.5 bg-[#1F1E1C] border border-[#F2EEE6]/[0.08] rounded-xl text-sm text-[#F2EEE6] placeholder-[#7D766B] focus:outline-none focus:border-[#D97757]/50"
            />
            <label className="inline-flex items-center gap-2 text-xs text-[#ABA396] whitespace-nowrap cursor-pointer select-none px-1">
              <input
                type="checkbox"
                checked={useAi3d}
                onChange={(e) => setUseAi3d(e.target.checked)}
                className="accent-[#D97757] w-3.5 h-3.5 rounded"
              />
              <span>AI Sculpt</span>
            </label>
            <button
              type="button"
              disabled={busy3d || !activeProject}
              onClick={() => void handleGenerateAndExport('prompt')}
              className="min-h-[40px] px-4 rounded-xl bg-[#D97757] hover:bg-[#C46345] disabled:opacity-50 text-[#1F1E1C] text-xs font-semibold flex items-center justify-center gap-2 whitespace-nowrap transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{busy3d ? 'Sculpting...' : 'Generate 3D Model'}</span>
            </button>
          </div>

          {/* Unobstructed Three.js PBR Stage (NO backdrop-filter overlays) */}
          <div className="rounded-2xl overflow-hidden border border-white/[0.08] bg-[#0c1017]">
            <div className="relative h-[440px] lg:h-[500px] w-full">
              <div ref={mountRef} className="w-full h-full cursor-grab active:cursor-grabbing" />

              {/* Quiet top-left model readout (solid dark chip, no blur) */}
              {activeBlueprint && (
                <div className="pointer-events-none absolute top-3.5 left-3.5 bg-[#090C11]/90 border border-white/[0.08] rounded-xl px-3 py-2">
                  <div className="text-xs font-semibold text-[#F1F5F9]">{activeBlueprint.name}</div>
                  <div className="text-[11px] font-mono text-[#94A3B8] mt-0.5">
                    {lastExport ? `${lastExport.vertices} verts · ${lastExport.triangles} tris` : `${liveStats.parts} parts · ~${liveStats.estTris} tris`}
                    {lastExport ? ` · ${(lastExport.glbSizeBytes / 1024).toFixed(1)} KB GLB` : ''}
                  </div>
                </div>
              )}

              {/* Quiet top-right camera & shading quick tools */}
              <div className="absolute top-3.5 right-3.5 flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setWireframe((v) => !v)}
                  title="Toggle wireframe"
                  className={`min-h-[34px] px-2.5 rounded-lg border text-[11px] font-medium flex items-center gap-1.5 ${
                    wireframe
                      ? 'bg-amber-500 text-[#090C11] border-amber-400'
                      : 'bg-[#090C11]/90 text-[#CBD5E1] border-white/[0.1] hover:text-white'
                  }`}
                >
                  <Grid className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Wire</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTurntable((v) => !v)}
                  title="Toggle turntable spin"
                  className={`min-h-[34px] px-2.5 rounded-lg border text-[11px] font-medium ${
                    turntable
                      ? 'bg-amber-500 text-[#090C11] border-amber-400'
                      : 'bg-[#090C11]/90 text-[#CBD5E1] border-white/[0.1] hover:text-white'
                  }`}
                >
                  Spin
                </button>
                <button
                  type="button"
                  onClick={() => resetCameraRef.current?.()}
                  title="Reset camera"
                  aria-label="Reset camera"
                  className="min-h-[34px] w-[34px] rounded-lg border bg-[#090C11]/90 text-[#CBD5E1] border-white/[0.1] hover:text-white flex items-center justify-center"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Collapsible Bottom Control Dock (solid opaque surface below canvas) */}
            <div className="border-t border-[#F2EEE6]/[0.06] bg-[#171614]">
              <div className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setDockOpen((o) => !o)}
                  className="text-xs font-medium text-[#F2EEE6] hover:text-white flex items-center gap-1.5"
                >
                  {dockOpen ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
                  <span>Hero Presets ({presets.length}) &amp; Export</span>
                </button>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={busy3d || !activeProject}
                    onClick={() => void handleGenerateAndExport('preset')}
                    className="min-h-[32px] px-3 rounded-lg bg-[#272522] hover:bg-[#2E2C28] border border-[#F2EEE6]/[0.08] disabled:opacity-50 text-[#F2EEE6] text-xs font-medium flex items-center gap-1.5"
                  >
                    <PackagePlus className="w-3.5 h-3.5" />
                    <span>Save &amp; Export Preset</span>
                  </button>

                  {lastExport && activeProject && (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleDownloadAsset(lastExport.glbPath)}
                        className="min-h-[32px] px-3 rounded-lg bg-[#D97757] hover:bg-[#C46345] text-[#1F1E1C] text-xs font-semibold flex items-center gap-1.5"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>.GLB</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDownloadAsset(lastExport.objPath)}
                        className="min-h-[32px] px-3 rounded-lg bg-[#272522] hover:bg-[#2E2C28] text-[#F2EEE6] text-xs font-medium flex items-center gap-1.5"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>.OBJ</span>
                      </button>
                      {lastExport.tscnPath && (
                        <button
                          type="button"
                          onClick={() => void handleDownloadAsset(lastExport.tscnPath!)}
                          className="min-h-[32px] px-3 rounded-lg bg-[#272522] hover:bg-[#2E2C28] text-[#F2EEE6] text-xs font-medium flex items-center gap-1.5"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>.TSCN</span>
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>

              {dockOpen && (
                <div className="px-4 pb-4 pt-1 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
                  {presets.map((p) => {
                    const active = selectedPresetId === p.id && activeBlueprint?.id === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => handleSelectPreset(p.id)}
                        className={`text-left p-2.5 rounded-xl border transition-colors ${
                          active
                            ? 'bg-[#D97757]/15 border-[#D97757]/50 text-[#F2EEE6]'
                            : 'bg-[#1F1E1C] border-[#F2EEE6]/[0.06] text-[#ABA396] hover:text-[#F2EEE6] hover:border-[#F2EEE6]/[0.14]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-medium truncate text-[#F2EEE6]">{p.name}</span>
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: p.accentColor }}
                            aria-hidden="true"
                          />
                        </div>
                        <div className="text-[11px] text-[#7D766B] mt-1 font-mono">
                          {p.category} · {p.partCount} parts
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {activeBlueprint && (
            <div className="text-xs text-[#94A3B8] flex flex-wrap items-center justify-between gap-2 px-1">
              <span>{activeBlueprint.description}</span>
              <span className="font-mono text-[#64748B]">Drag to orbit · Scroll to zoom · Right-drag to pan</span>
            </div>
          )}
        </div>
      )}

      {subTab === 'assets' && (
        <div className="space-y-4">
          {/* Search + Batch Action Bar */}
          <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search 100 asset tools (e.g. rover, sword, shader, sky)..."
                className="w-full min-h-[40px] pl-9 pr-3 bg-[#0E121A] border border-white/[0.08] rounded-xl text-sm text-[#F1F5F9] placeholder-[#64748B] focus:outline-none focus:border-amber-500/50"
              />
            </div>

            <div className="flex items-center gap-2">
              <span className="text-xs font-mono text-[#64748B]">
                {filteredTools.length} / {tools.length} tools
              </span>
              {selectedToolIds.length > 0 && (
                <button
                  type="button"
                  disabled={batchBusy || !activeProject}
                  onClick={() => void handleBatchTools()}
                  className="min-h-[38px] px-3.5 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-[#090C11] text-xs font-semibold flex items-center gap-2"
                >
                  <PackagePlus className="w-3.5 h-3.5" />
                  <span>{batchBusy ? 'Generating...' : `Generate Selected (${selectedToolIds.length})`}</span>
                </button>
              )}
            </div>
          </div>

          {/* 10 Category Filter Tabs */}
          <div className="flex flex-wrap gap-1.5">
            {['All', ...categories].map((cat) => {
              const active = activeCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setActiveCategory(cat)}
                  className={`min-h-[32px] px-3 rounded-lg text-xs font-medium border transition-colors ${
                    active
                      ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                      : 'bg-[#0E121A] border-white/[0.06] text-[#94A3B8] hover:text-[#F1F5F9]'
                  }`}
                >
                  {cat}
                </button>
              );
            })}
          </div>

          {/* Asset Tools Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {filteredTools.map((tool) => {
              const donePath = completedTools[tool.id];
              const checked = selectedToolIds.includes(tool.id);
              const isRunning = runningToolId === tool.id;
              return (
                <div
                  key={tool.id}
                  className={`bg-[#0E121A] border rounded-2xl p-4 flex flex-col justify-between gap-3 transition-colors ${
                    checked ? 'border-amber-500/40' : 'border-white/[0.06]'
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <label className="flex items-center gap-2 min-w-0 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleToolSelect(tool.id)}
                          className="accent-amber-500 w-3.5 h-3.5 rounded shrink-0"
                        />
                        <span className="text-[11px] font-mono text-[#64748B] shrink-0">#{String(tool.id).padStart(2, '0')}</span>
                        <span className="text-sm font-medium text-[#F1F5F9] truncate">{tool.name}</span>
                      </label>
                      <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-white/[0.05] text-[#CBD5E1] shrink-0">
                        {tool.format}
                      </span>
                    </div>
                    <p className="text-xs text-[#94A3B8] leading-relaxed">{tool.description}</p>
                    <div className="text-[11px] text-[#64748B]">{tool.category}</div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/[0.05]">
                    <div className="flex items-center gap-1.5 min-w-0">
                      {tool.format === 'glb' && (
                        <button
                          type="button"
                          onClick={() => openPresetIn3d(tool.preset3dId)}
                          className="min-h-[30px] px-2.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.09] text-[#CBD5E1] text-[11px] font-medium flex items-center gap-1"
                        >
                          <Eye className="w-3 h-3" />
                          <span>View 3D</span>
                        </button>
                      )}
                      {donePath && activeProject && (
                        <button
                          type="button"
                          onClick={() => void handleDownloadAsset(donePath)}
                          className="min-h-[30px] px-2.5 rounded-lg bg-emerald-500/10 text-emerald-300 text-[11px] font-medium flex items-center gap-1"
                        >
                          <Download className="w-3 h-3" />
                          <span>Saved</span>
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      disabled={isRunning || !activeProject}
                      onClick={() => void handleRunTool(tool)}
                      className="min-h-[30px] px-3 rounded-lg bg-amber-500/15 hover:bg-amber-500 hover:text-[#090C11] disabled:opacity-50 text-amber-300 text-[11px] font-semibold transition-colors"
                    >
                      {isRunning ? 'Building...' : 'Generate'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
