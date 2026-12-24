import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import type { ProjectRecord } from '../shared/types.ts';
import { recordProviderRequest, upsertAssetRecord } from './db.ts';
import { resolveSafeWorkspacePath } from './security.ts';
import { getProjectWorkspaceRoot, writeWorkspaceFile } from './workspace.ts';

export type ModelPartShape =
  | 'box'
  | 'cylinder'
  | 'sphere'
  | 'cone'
  | 'torus'
  | 'icosphere'
  | 'capsule'
  | 'pyramid';

export interface ModelPartSpec {
  name: string;
  shape: ModelPartShape;
  position: [number, number, number];
  rotation?: [number, number, number]; // degrees
  scale: [number, number, number];
  color: string; // hex #RRGGBB
  metalness: number; // 0..1
  roughness: number; // 0..1
  emissive?: string;
  emissiveIntensity?: number;
  segments?: number;
}

export interface Model3dBlueprint {
  id: string;
  name: string;
  category: string;
  description: string;
  parts: ModelPartSpec[];
}

export interface Model3dPresetMeta {
  id: string;
  name: string;
  category: string;
  description: string;
  partCount: number;
  accentColor: string;
}

export const MODEL_3D_PRESETS: Model3dBlueprint[] = [
  {
    id: 'tactical-rover',
    name: 'Cyber Tactical Rover',
    category: 'Vehicles',
    description: '6-wheel planetary exploration rover with armored chassis, suspension struts, tinted cockpit, roof radar, and LED lamps.',
    parts: [
      // Lower & main hull
      { name: 'ChassisBase', shape: 'box', position: [0, 0.56, 0], scale: [1.55, 0.34, 2.75], color: '#27303d', metalness: 0.72, roughness: 0.42 },
      { name: 'UpperHull', shape: 'box', position: [0, 0.88, -0.08], scale: [1.42, 0.42, 2.1], color: '#394659', metalness: 0.55, roughness: 0.48 },
      { name: 'FrontHood', shape: 'box', position: [0, 0.78, 1.08], rotation: [14, 0, 0], scale: [1.34, 0.24, 0.72], color: '#475569', metalness: 0.62, roughness: 0.36 },
      { name: 'Windshield', shape: 'box', position: [0, 1.08, 0.72], rotation: [-34, 0, 0], scale: [1.22, 0.44, 0.08], color: '#0ea5e9', metalness: 0.9, roughness: 0.1 },
      { name: 'RoofDeck', shape: 'box', position: [0, 1.16, -0.18], scale: [1.28, 0.12, 1.55], color: '#1e293b', metalness: 0.7, roughness: 0.38 },
      { name: 'RollBarL', shape: 'cylinder', position: [-0.6, 1.32, -0.78], scale: [0.06, 0.36, 0.06], color: '#f59e0b', metalness: 0.35, roughness: 0.5 },
      { name: 'RollBarR', shape: 'cylinder', position: [0.6, 1.32, -0.78], scale: [0.06, 0.36, 0.06], color: '#f59e0b', metalness: 0.35, roughness: 0.5 },
      { name: 'RollBarTop', shape: 'cylinder', position: [0, 1.48, -0.78], rotation: [0, 0, 90], scale: [0.06, 1.24, 0.06], color: '#f59e0b', metalness: 0.35, roughness: 0.5 },
      // Radar turret
      { name: 'RadarPedestal', shape: 'cylinder', position: [0, 1.32, -0.1], scale: [0.22, 0.28, 0.22], color: '#334155', metalness: 0.85, roughness: 0.28 },
      { name: 'RadarDish', shape: 'cone', position: [0, 1.58, -0.1], rotation: [70, 0, 0], scale: [0.46, 0.18, 0.46], color: '#e2e8f0', metalness: 0.45, roughness: 0.4 },
      { name: 'AntennaMast', shape: 'cylinder', position: [0.42, 1.58, -0.58], scale: [0.025, 0.78, 0.025], color: '#94a3b8', metalness: 0.9, roughness: 0.22 },
      // Bumpers & lights
      { name: 'FrontBumper', shape: 'box', position: [0, 0.5, 1.44], scale: [1.62, 0.18, 0.18], color: '#111827', metalness: 0.82, roughness: 0.45 },
      { name: 'HeadlightL', shape: 'box', position: [-0.46, 0.72, 1.42], scale: [0.24, 0.08, 0.06], color: '#fef08a', metalness: 0.1, roughness: 0.2, emissive: '#fef08a', emissiveIntensity: 1.6 },
      { name: 'HeadlightR', shape: 'box', position: [0.46, 0.72, 1.42], scale: [0.24, 0.08, 0.06], color: '#fef08a', metalness: 0.1, roughness: 0.2, emissive: '#fef08a', emissiveIntensity: 1.6 },
      { name: 'TailLightBar', shape: 'box', position: [0, 0.78, -1.39], scale: [1.18, 0.06, 0.05], color: '#f43f5e', metalness: 0.1, roughness: 0.25, emissive: '#f43f5e', emissiveIntensity: 1.4 },
      { name: 'CargoBox', shape: 'box', position: [0, 1.05, -1.16], scale: [0.96, 0.34, 0.42], color: '#b45309', metalness: 0.2, roughness: 0.68 },
      // 6 wheels + hubs
      ...([-1, 1] as const).flatMap((side) =>
        ([-0.92, 0.02, 0.96] as const).flatMap((z, idx) => [
          {
            name: `Tire_${side > 0 ? 'R' : 'L'}${idx}`,
            shape: 'cylinder' as ModelPartShape,
            position: [side * 0.92, 0.36, z] as [number, number, number],
            rotation: [0, 0, 90] as [number, number, number],
            scale: [0.36, 0.28, 0.36] as [number, number, number],
            color: '#111318',
            metalness: 0.06,
            roughness: 0.92,
            segments: 20,
          },
          {
            name: `Hub_${side > 0 ? 'R' : 'L'}${idx}`,
            shape: 'cylinder' as ModelPartShape,
            position: [side * 1.03, 0.36, z] as [number, number, number],
            rotation: [0, 0, 90] as [number, number, number],
            scale: [0.18, 0.12, 0.18] as [number, number, number],
            color: '#94a3b8',
            metalness: 0.92,
            roughness: 0.24,
            segments: 14,
          },
        ])
      ),
    ],
  },
  {
    id: 'watchtower-stone',
    name: 'Medieval Stone Watchtower',
    category: 'Architecture',
    description: 'Battered masonry keep with timber hoarding gallery, pitched slate spire, arched door, brazier beacon, and crenellated parapet.',
    parts: [
      { name: 'FoundationPlinth', shape: 'cylinder', position: [0, 0.25, 0], scale: [1.95, 0.5, 1.95], color: '#44403c', metalness: 0.04, roughness: 0.92, segments: 12 },
      { name: 'BatteredBase', shape: 'cone', position: [0, 1.1, 0], scale: [1.75, 1.8, 1.75], color: '#57534e', metalness: 0.04, roughness: 0.9, segments: 12 },
      { name: 'TowerShaft', shape: 'cylinder', position: [0, 2.55, 0], scale: [1.22, 3.1, 1.22], color: '#78716c', metalness: 0.03, roughness: 0.88, segments: 12 },
      { name: 'StoneBandMid', shape: 'torus', position: [0, 2.1, 0], rotation: [90, 0, 0], scale: [1.26, 1.26, 0.12], color: '#44403c', metalness: 0.05, roughness: 0.86 },
      { name: 'TimberGallery', shape: 'cylinder', position: [0, 4.18, 0], scale: [1.46, 0.62, 1.46], color: '#6b4226', metalness: 0.04, roughness: 0.82, segments: 12 },
      { name: 'ParapetRim', shape: 'cylinder', position: [0, 4.55, 0], scale: [1.56, 0.22, 1.56], color: '#57534e', metalness: 0.04, roughness: 0.88, segments: 12 },
      { name: 'SlateRoof', shape: 'cone', position: [0, 5.45, 0], scale: [1.62, 1.85, 1.62], color: '#1e3a5f', metalness: 0.22, roughness: 0.64, segments: 12 },
      { name: 'RoofFinial', shape: 'cone', position: [0, 6.55, 0], scale: [0.08, 0.6, 0.08], color: '#d97706', metalness: 0.85, roughness: 0.28 },
      { name: 'DoorFrame', shape: 'box', position: [0, 0.72, 1.38], scale: [0.76, 1.15, 0.34], color: '#44403c', metalness: 0.05, roughness: 0.9 },
      { name: 'OakDoor', shape: 'box', position: [0, 0.68, 1.52], scale: [0.54, 0.98, 0.1], color: '#5c3a21', metalness: 0.06, roughness: 0.82 },
      { name: 'BrazierBowl', shape: 'cylinder', position: [0.9, 1.05, 1.45], scale: [0.22, 0.18, 0.22], color: '#27272a', metalness: 0.88, roughness: 0.35 },
      { name: 'BrazierFlame', shape: 'icosphere', position: [0.9, 1.24, 1.45], scale: [0.16, 0.24, 0.16], color: '#f97316', metalness: 0.0, roughness: 0.4, emissive: '#f97316', emissiveIntensity: 2.0 },
      { name: 'BannerPole', shape: 'cylinder', position: [1.3, 4.95, 0], scale: [0.03, 1.2, 0.03], color: '#3f3f46', metalness: 0.8, roughness: 0.35 },
      { name: 'BannerCloth', shape: 'box', position: [1.56, 5.2, 0], scale: [0.48, 0.62, 0.04], color: '#b91c1c', metalness: 0.02, roughness: 0.9 },
      ...Array.from({ length: 8 }).map((_, i) => {
        const ang = (i / 8) * Math.PI * 2;
        return {
          name: `Merlon_${i}`,
          shape: 'box' as ModelPartShape,
          position: [Math.cos(ang) * 1.46, 4.74, Math.sin(ang) * 1.46] as [number, number, number],
          rotation: [0, (-ang * 180) / Math.PI, 0] as [number, number, number],
          scale: [0.26, 0.3, 0.38] as [number, number, number],
          color: '#78716c',
          metalness: 0.04,
          roughness: 0.88,
        };
      }),
    ],
  },
  {
    id: 'ancient-oak',
    name: 'Ancient Broadleaf Oak',
    category: 'Nature',
    description: 'Sculpted oak tree with flared root buttresses, twisted trunk, secondary boughs, and multi-layered organic canopy.',
    parts: [
      { name: 'TrunkBase', shape: 'cone', position: [0, 0.9, 0], scale: [0.76, 1.9, 0.72], color: '#4e3524', metalness: 0.02, roughness: 0.95, segments: 12 },
      { name: 'TrunkMid', shape: 'cylinder', position: [0.06, 2.0, -0.04], rotation: [4, 0, -5], scale: [0.42, 1.75, 0.42], color: '#5c3f2b', metalness: 0.02, roughness: 0.94, segments: 10 },
      { name: 'Root0', shape: 'cone', position: [0.45, 0.25, 0.2], rotation: [18, 0, -56], scale: [0.26, 0.88, 0.24], color: '#422c1d', metalness: 0.02, roughness: 0.96 },
      { name: 'Root1', shape: 'cone', position: [-0.42, 0.24, 0.26], rotation: [22, 0, 58], scale: [0.24, 0.82, 0.22], color: '#422c1d', metalness: 0.02, roughness: 0.96 },
      { name: 'Root2', shape: 'cone', position: [-0.08, 0.24, -0.46], rotation: [-58, 0, 6], scale: [0.24, 0.85, 0.22], color: '#422c1d', metalness: 0.02, roughness: 0.96 },
      { name: 'BranchA', shape: 'cylinder', position: [0.62, 2.72, 0.2], rotation: [14, 0, -44], scale: [0.18, 1.35, 0.18], color: '#5c3f2b', metalness: 0.02, roughness: 0.94 },
      { name: 'BranchB', shape: 'cylinder', position: [-0.58, 2.8, -0.18], rotation: [-16, 0, 42], scale: [0.17, 1.3, 0.17], color: '#5c3f2b', metalness: 0.02, roughness: 0.94 },
      { name: 'BranchC', shape: 'cylinder', position: [0.1, 2.95, 0.56], rotation: [42, 0, 6], scale: [0.15, 1.15, 0.15], color: '#5c3f2b', metalness: 0.02, roughness: 0.94 },
      { name: 'CanopyCore', shape: 'icosphere', position: [0, 3.85, 0], scale: [1.55, 1.18, 1.48], color: '#2f6a3b', metalness: 0.0, roughness: 0.88, segments: 2 },
      { name: 'CanopyTop', shape: 'icosphere', position: [0.18, 4.58, -0.14], scale: [1.18, 0.9, 1.1], color: '#438945', metalness: 0.0, roughness: 0.86, segments: 2 },
      { name: 'CanopyEast', shape: 'icosphere', position: [1.18, 3.45, 0.36], scale: [0.98, 0.78, 0.95], color: '#397841', metalness: 0.0, roughness: 0.88, segments: 2 },
      { name: 'CanopyWest', shape: 'icosphere', position: [-1.15, 3.55, -0.28], scale: [1.02, 0.8, 0.92], color: '#285a33', metalness: 0.0, roughness: 0.9, segments: 2 },
      { name: 'CanopyNorth', shape: 'icosphere', position: [0.22, 3.5, -1.06], scale: [0.92, 0.72, 0.88], color: '#265331', metalness: 0.0, roughness: 0.9, segments: 2 },
      { name: 'CanopySouth', shape: 'icosphere', position: [-0.28, 3.42, 1.05], scale: [0.96, 0.76, 0.9], color: '#4b9749', metalness: 0.0, roughness: 0.84, segments: 2 },
    ],
  },
  {
    id: 'scout-mech',
    name: 'Recon Scout Mech',
    category: 'Characters & Mechs',
    description: 'Articulated bipedal scout mech with reverse-joint legs, armored canopy torso, glowing visor, sensor array, and back reactor.',
    parts: [
      { name: 'TorsoCore', shape: 'box', position: [0, 2.38, 0.08], scale: [1.32, 0.96, 1.18], color: '#475569', metalness: 0.76, roughness: 0.34 },
      { name: 'ArmorChest', shape: 'box', position: [0, 2.48, 0.56], rotation: [-16, 0, 0], scale: [1.14, 0.72, 0.42], color: '#64748b', metalness: 0.65, roughness: 0.4 },
      { name: 'VisorStrip', shape: 'box', position: [0, 2.54, 0.78], scale: [0.78, 0.16, 0.08], color: '#22d3ee', metalness: 0.9, roughness: 0.1, emissive: '#22d3ee', emissiveIntensity: 1.8 },
      { name: 'ReactorPack', shape: 'cylinder', position: [0, 2.42, -0.74], rotation: [90, 0, 0], scale: [0.42, 0.46, 0.42], color: '#1e293b', metalness: 0.85, roughness: 0.3 },
      { name: 'ReactorCore', shape: 'sphere', position: [0, 2.42, -0.96], scale: [0.22, 0.22, 0.12], color: '#f59e0b', metalness: 0.2, roughness: 0.2, emissive: '#f59e0b', emissiveIntensity: 2.0 },
      { name: 'Pelvis', shape: 'box', position: [0, 1.72, 0], scale: [0.84, 0.34, 0.72], color: '#1e293b', metalness: 0.82, roughness: 0.38 },
      { name: 'AntennaL', shape: 'cylinder', position: [-0.52, 3.22, -0.18], scale: [0.03, 0.82, 0.03], color: '#cbd5e1', metalness: 0.92, roughness: 0.2 },
      { name: 'SensorPodR', shape: 'box', position: [0.86, 2.74, 0.16], scale: [0.44, 0.34, 0.62], color: '#f59e0b', metalness: 0.42, roughness: 0.48 },
      { name: 'SensorPodL', shape: 'box', position: [-0.86, 2.74, 0.16], scale: [0.44, 0.34, 0.62], color: '#334155', metalness: 0.7, roughness: 0.38 },
      ...([-1, 1] as const).flatMap((side) => [
        { name: `HipJoint_${side}`, shape: 'cylinder' as ModelPartShape, position: [side * 0.56, 1.72, 0] as [number, number, number], rotation: [0, 0, 90] as [number, number, number], scale: [0.2, 0.28, 0.2] as [number, number, number], color: '#334155', metalness: 0.88, roughness: 0.28 },
        { name: `Thigh_${side}`, shape: 'box' as ModelPartShape, position: [side * 0.68, 1.24, 0.16] as [number, number, number], rotation: [-22, 0, 0] as [number, number, number], scale: [0.28, 0.95, 0.32] as [number, number, number], color: '#64748b', metalness: 0.68, roughness: 0.36 },
        { name: `Shin_${side}`, shape: 'box' as ModelPartShape, position: [side * 0.68, 0.58, -0.06] as [number, number, number], rotation: [16, 0, 0] as [number, number, number], scale: [0.24, 0.92, 0.28] as [number, number, number], color: '#334155', metalness: 0.78, roughness: 0.36 },
        { name: `Foot_${side}`, shape: 'box' as ModelPartShape, position: [side * 0.68, 0.11, 0.12] as [number, number, number], scale: [0.46, 0.22, 0.82] as [number, number, number], color: '#1e293b', metalness: 0.82, roughness: 0.48 },
      ]),
    ],
  },
  {
    id: 'scifi-crate',
    name: 'Industrial Cargo Crate',
    category: 'Props',
    description: 'Hard-surface modular supply container with reinforced corner guards, locking ribs, latch handles, and status LED strips.',
    parts: [
      { name: 'MainBody', shape: 'box', position: [0, 0.65, 0], scale: [1.6, 1.18, 1.2], color: '#334155', metalness: 0.52, roughness: 0.54 },
      { name: 'TopLid', shape: 'box', position: [0, 1.3, 0], scale: [1.68, 0.14, 1.28], color: '#475569', metalness: 0.66, roughness: 0.4 },
      { name: 'BaseSkidL', shape: 'box', position: [-0.56, 0.06, 0], scale: [0.26, 0.12, 1.24], color: '#111827', metalness: 0.85, roughness: 0.42 },
      { name: 'BaseSkidR', shape: 'box', position: [0.56, 0.06, 0], scale: [0.26, 0.12, 1.24], color: '#111827', metalness: 0.85, roughness: 0.42 },
      { name: 'HazardBand', shape: 'box', position: [0, 0.92, 0], scale: [1.63, 0.14, 1.23], color: '#f59e0b', metalness: 0.25, roughness: 0.58 },
      { name: 'StatusLedF', shape: 'box', position: [0.46, 0.92, 0.63], scale: [0.26, 0.05, 0.04], color: '#10b981', metalness: 0.1, roughness: 0.2, emissive: '#10b981', emissiveIntensity: 1.8 },
      { name: 'HandleF', shape: 'box', position: [0, 0.56, 0.63], scale: [0.42, 0.08, 0.08], color: '#cbd5e1', metalness: 0.92, roughness: 0.22 },
      { name: 'HandleB', shape: 'box', position: [0, 0.56, -0.63], scale: [0.42, 0.08, 0.08], color: '#cbd5e1', metalness: 0.92, roughness: 0.22 },
      ...([-1, 1] as const).flatMap((sx) =>
        ([-1, 1] as const).map((sz) => ({
          name: `Corner_${sx}_${sz}`,
          shape: 'box' as ModelPartShape,
          position: [sx * 0.82, 0.66, sz * 0.62] as [number, number, number],
          scale: [0.14, 1.28, 0.14] as [number, number, number],
          color: '#1e293b',
          metalness: 0.86,
          roughness: 0.34,
        }))
      ),
    ],
  },
  {
    id: 'fantasy-sword',
    name: 'Ornate Broadsword & Plinth',
    category: 'Props',
    description: 'Sculpted steel broadsword mounted on a stone display plinth with winged brass guard, leather grip, and sapphire pommel.',
    parts: [
      { name: 'Plinth', shape: 'cylinder', position: [0, 0.18, 0], scale: [0.78, 0.36, 0.78], color: '#334155', metalness: 0.08, roughness: 0.88, segments: 12 },
      { name: 'PlinthGoldRing', shape: 'torus', position: [0, 0.36, 0], rotation: [90, 0, 0], scale: [0.68, 0.68, 0.04], color: '#d97706', metalness: 0.92, roughness: 0.22 },
      { name: 'BladeMain', shape: 'box', position: [0, 1.78, 0], scale: [0.22, 1.85, 0.055], color: '#e2e8f0', metalness: 0.96, roughness: 0.18 },
      { name: 'BladeFuller', shape: 'box', position: [0, 1.72, 0], scale: [0.06, 1.35, 0.068], color: '#94a3b8', metalness: 0.92, roughness: 0.26 },
      { name: 'BladeTip', shape: 'pyramid', position: [0, 2.94, 0], scale: [0.22, 0.48, 0.055], color: '#f1f5f9', metalness: 0.96, roughness: 0.16 },
      { name: 'Crossguard', shape: 'box', position: [0, 0.86, 0], scale: [0.84, 0.1, 0.14], color: '#d97706', metalness: 0.92, roughness: 0.24 },
      { name: 'GuardWingL', shape: 'cone', position: [-0.46, 0.94, 0], rotation: [0, 0, 65], scale: [0.09, 0.28, 0.09], color: '#f59e0b', metalness: 0.92, roughness: 0.22 },
      { name: 'GuardWingR', shape: 'cone', position: [0.46, 0.94, 0], rotation: [0, 0, -65], scale: [0.09, 0.28, 0.09], color: '#f59e0b', metalness: 0.92, roughness: 0.22 },
      { name: 'Grip', shape: 'cylinder', position: [0, 0.62, 0], scale: [0.058, 0.42, 0.058], color: '#451a03', metalness: 0.05, roughness: 0.86 },
      { name: 'PommelGem', shape: 'icosphere', position: [0, 0.4, 0], scale: [0.095, 0.095, 0.095], color: '#38bdf8', metalness: 0.4, roughness: 0.1, emissive: '#0ea5e9', emissiveIntensity: 1.2 },
    ],
  },
  {
    id: 'hover-drone',
    name: 'Autonomous Recon Drone',
    category: 'Vehicles',
    description: 'Quad-rotor surveillance drone with matte carbon fuselage, protective ducted shrouds, camera gimbal dome, and nav strobes.',
    parts: [
      { name: 'BodyCore', shape: 'sphere', position: [0, 0.95, 0], scale: [0.58, 0.26, 0.72], color: '#1e293b', metalness: 0.62, roughness: 0.36 },
      { name: 'TopShell', shape: 'sphere', position: [0, 1.06, -0.02], scale: [0.44, 0.18, 0.52], color: '#f8fafc', metalness: 0.25, roughness: 0.3 },
      { name: 'GimbalHousing', shape: 'sphere', position: [0, 0.7, 0.22], scale: [0.18, 0.18, 0.18], color: '#0f172a', metalness: 0.85, roughness: 0.24 },
      { name: 'CameraLens', shape: 'cylinder', position: [0, 0.7, 0.38], rotation: [90, 0, 0], scale: [0.09, 0.06, 0.09], color: '#38bdf8', metalness: 0.9, roughness: 0.06, emissive: '#0284c7', emissiveIntensity: 1.1 },
      { name: 'SkidL', shape: 'cylinder', position: [-0.36, 0.12, 0], rotation: [90, 0, 0], scale: [0.04, 1.15, 0.04], color: '#334155', metalness: 0.8, roughness: 0.38 },
      { name: 'SkidR', shape: 'cylinder', position: [0.36, 0.12, 0], rotation: [90, 0, 0], scale: [0.04, 1.15, 0.04], color: '#334155', metalness: 0.8, roughness: 0.38 },
      { name: 'LegFL', shape: 'cylinder', position: [-0.32, 0.48, 0.26], scale: [0.03, 0.72, 0.03], color: '#475569', metalness: 0.8, roughness: 0.35 },
      { name: 'LegFR', shape: 'cylinder', position: [0.32, 0.48, 0.26], scale: [0.03, 0.72, 0.03], color: '#475569', metalness: 0.8, roughness: 0.35 },
      { name: 'LegBL', shape: 'cylinder', position: [-0.32, 0.48, -0.26], scale: [0.03, 0.72, 0.03], color: '#475569', metalness: 0.8, roughness: 0.35 },
      { name: 'LegBR', shape: 'cylinder', position: [0.32, 0.48, -0.26], scale: [0.03, 0.72, 0.03], color: '#475569', metalness: 0.8, roughness: 0.35 },
      ...([-1, 1] as const).flatMap((sx) =>
        ([-1, 1] as const).flatMap((sz) => [
          { name: `Arm_${sx}_${sz}`, shape: 'box' as ModelPartShape, position: [sx * 0.62, 0.96, sz * 0.56] as [number, number, number], rotation: [0, sx * sz * -42, 0] as [number, number, number], scale: [0.9, 0.08, 0.1] as [number, number, number], color: '#334155', metalness: 0.78, roughness: 0.36 },
          { name: `Shroud_${sx}_${sz}`, shape: 'torus' as ModelPartShape, position: [sx * 0.94, 0.98, sz * 0.88] as [number, number, number], rotation: [90, 0, 0] as [number, number, number], scale: [0.42, 0.42, 0.06] as [number, number, number], color: '#0f172a', metalness: 0.75, roughness: 0.4 },
          { name: `Blade_${sx}_${sz}`, shape: 'box' as ModelPartShape, position: [sx * 0.94, 1.0, sz * 0.88] as [number, number, number], scale: [0.68, 0.02, 0.07] as [number, number, number], color: '#f59e0b', metalness: 0.3, roughness: 0.42 },
          { name: `Strobe_${sx}_${sz}`, shape: 'sphere' as ModelPartShape, position: [sx * 0.94, 0.92, sz * 1.24] as [number, number, number], scale: [0.045, 0.045, 0.045] as [number, number, number], color: sx > 0 ? '#10b981' : '#f43f5e', metalness: 0.1, roughness: 0.2, emissive: sx > 0 ? '#10b981' : '#f43f5e', emissiveIntensity: 2.0 },
        ])
      ),
    ],
  },
  {
    id: 'relic-altar',
    name: 'Ancient Relic Altar',
    category: 'Architecture',
    description: 'Stepped obsidian dais framed by fluted stone pillars, brass inlay ring, and a luminous floating crystal monolith.',
    parts: [
      { name: 'Step1', shape: 'cylinder', position: [0, 0.12, 0], scale: [2.25, 0.24, 2.25], color: '#27272a', metalness: 0.08, roughness: 0.86, segments: 8 },
      { name: 'Step2', shape: 'cylinder', position: [0, 0.36, 0], scale: [1.65, 0.24, 1.65], color: '#3f3f46', metalness: 0.08, roughness: 0.84, segments: 8 },
      { name: 'InlayRing', shape: 'torus', position: [0, 0.48, 0], rotation: [90, 0, 0], scale: [1.22, 1.22, 0.04], color: '#d97706', metalness: 0.92, roughness: 0.22 },
      { name: 'Pedestal', shape: 'cylinder', position: [0, 0.9, 0], scale: [0.56, 0.86, 0.56], color: '#52525b', metalness: 0.06, roughness: 0.82, segments: 8 },
      { name: 'CrystalCore', shape: 'icosphere', position: [0, 2.15, 0], scale: [0.36, 0.84, 0.36], color: '#38bdf8', metalness: 0.25, roughness: 0.08, emissive: '#0ea5e9', emissiveIntensity: 1.9, segments: 0 },
      { name: 'HaloRing', shape: 'torus', position: [0, 2.15, 0], rotation: [25, 18, 0], scale: [0.68, 0.68, 0.035], color: '#f59e0b', metalness: 0.94, roughness: 0.18 },
      ...Array.from({ length: 4 }).flatMap((_, i) => {
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
        const r = 1.52;
        return [
          { name: `Pillar_${i}`, shape: 'cylinder' as ModelPartShape, position: [Math.cos(a) * r, 1.55, Math.sin(a) * r] as [number, number, number], scale: [0.22, 2.35, 0.22] as [number, number, number], color: '#a8a29e', metalness: 0.04, roughness: 0.86, segments: 12 },
          { name: `PillarCap_${i}`, shape: 'box' as ModelPartShape, position: [Math.cos(a) * r, 2.78, Math.sin(a) * r] as [number, number, number], scale: [0.56, 0.18, 0.56] as [number, number, number], color: '#78716c', metalness: 0.05, roughness: 0.88 },
        ];
      }),
    ],
  },
  {
    id: 'desert-bunker',
    name: 'Modular Outpost Bunker',
    category: 'Architecture',
    description: 'Reinforced concrete habitat module with sloped armor walls, blast door, roof solar array, ventilation stacks, and radio dish.',
    parts: [
      { name: 'SlabBase', shape: 'box', position: [0, 0.12, 0], scale: [3.8, 0.24, 2.9], color: '#334155', metalness: 0.06, roughness: 0.92 },
      { name: 'HullMain', shape: 'box', position: [0, 1.04, 0], scale: [3.2, 1.6, 2.3], color: '#94a3b8', metalness: 0.08, roughness: 0.82 },
      { name: 'RoofLip', shape: 'box', position: [0, 1.9, 0], scale: [3.38, 0.18, 2.48], color: '#64748b', metalness: 0.22, roughness: 0.72 },
      { name: 'BlastDoorFrame', shape: 'box', position: [0, 0.88, 1.2], scale: [1.08, 1.28, 0.28], color: '#334155', metalness: 0.72, roughness: 0.42 },
      { name: 'BlastDoorLeaf', shape: 'box', position: [0, 0.84, 1.32], scale: [0.84, 1.12, 0.08], color: '#f59e0b', metalness: 0.45, roughness: 0.48 },
      { name: 'DoorBeacon', shape: 'box', position: [0, 1.56, 1.3], scale: [0.42, 0.08, 0.06], color: '#38bdf8', metalness: 0.1, roughness: 0.2, emissive: '#38bdf8', emissiveIntensity: 1.8 },
      { name: 'SolarWing', shape: 'box', position: [-0.85, 2.3, -0.25], rotation: [24, 0, 0], scale: [1.32, 0.06, 0.95], color: '#1d4ed8', metalness: 0.86, roughness: 0.16 },
      { name: 'SolarMount', shape: 'cylinder', position: [-0.85, 2.08, -0.25], scale: [0.08, 0.36, 0.08], color: '#475569', metalness: 0.82, roughness: 0.32 },
      { name: 'VentStack1', shape: 'cylinder', position: [1.05, 2.28, -0.62], scale: [0.22, 0.62, 0.22], color: '#475569', metalness: 0.78, roughness: 0.38 },
      { name: 'CommsPole', shape: 'cylinder', position: [1.18, 2.55, 0.56], scale: [0.04, 1.2, 0.04], color: '#cbd5e1', metalness: 0.9, roughness: 0.24 },
      { name: 'CommsLight', shape: 'sphere', position: [1.18, 3.16, 0.56], scale: [0.08, 0.08, 0.08], color: '#f43f5e', metalness: 0.1, roughness: 0.2, emissive: '#f43f5e', emissiveIntensity: 2.0 },
    ],
  },
  {
    id: 'alpine-boulder',
    name: 'Sculpted Rock & Moss Cluster',
    category: 'Nature',
    description: 'Layered alpine granite formation with faceted primary boulder, flanking scree rocks, and mossy cap highlights.',
    parts: [
      { name: 'MossSlab', shape: 'cylinder', position: [0, 0.08, 0], scale: [2.1, 0.16, 1.85], color: '#3f6212', metalness: 0.0, roughness: 0.95, segments: 10 },
      { name: 'BoulderMain', shape: 'icosphere', position: [-0.12, 0.95, 0], rotation: [12, 34, 8], scale: [1.22, 1.05, 1.02], color: '#64748b', metalness: 0.04, roughness: 0.9, segments: 1 },
      { name: 'BoulderCap', shape: 'icosphere', position: [-0.18, 1.56, 0.04], scale: [0.82, 0.28, 0.7], color: '#4d7c0f', metalness: 0.0, roughness: 0.94, segments: 1 },
      { name: 'BoulderSideA', shape: 'icosphere', position: [1.05, 0.52, 0.36], rotation: [0, 18, -14], scale: [0.68, 0.58, 0.62], color: '#52525b', metalness: 0.04, roughness: 0.92, segments: 1 },
      { name: 'BoulderSideB', shape: 'icosphere', position: [-1.18, 0.42, -0.45], rotation: [20, 48, 6], scale: [0.58, 0.48, 0.52], color: '#71717a', metalness: 0.04, roughness: 0.9, segments: 1 },
      { name: 'Pebble1', shape: 'icosphere', position: [0.58, 0.22, -0.82], scale: [0.28, 0.2, 0.24], color: '#94a3b8', metalness: 0.04, roughness: 0.88, segments: 1 },
      { name: 'Pebble2', shape: 'icosphere', position: [-0.45, 0.18, 0.96], scale: [0.22, 0.16, 0.2], color: '#475569', metalness: 0.04, roughness: 0.92, segments: 1 },
      { name: 'ShardSpire', shape: 'cone', position: [0.54, 0.86, -0.26], rotation: [12, 0, -24], scale: [0.36, 1.15, 0.36], color: '#475569', metalness: 0.06, roughness: 0.88, segments: 6 },
    ],
  },
];

export function list3dPresets(): Model3dPresetMeta[] {
  return MODEL_3D_PRESETS.map((p) => ({
    id: p.id,
    name: p.name,
    category: p.category,
    description: p.description,
    partCount: p.parts.length,
    accentColor: p.parts.find((pt) => pt.emissive)?.emissive ?? p.parts[0]?.color ?? '#f59e0b',
  }));
}

// --- Pure TypeScript Geometry Mesh Builder (positions, normals, uvs, indices) ---
interface RawMesh {
  positions: number[];
  normals: number[];
  uvs: number[];
  indices: number[];
}

function makeBox(): RawMesh {
  const faces = [
    { n: [0, 0, 1], v: [[-0.5, -0.5, 0.5], [0.5, -0.5, 0.5], [0.5, 0.5, 0.5], [-0.5, 0.5, 0.5]] },
    { n: [0, 0, -1], v: [[0.5, -0.5, -0.5], [-0.5, -0.5, -0.5], [-0.5, 0.5, -0.5], [0.5, 0.5, -0.5]] },
    { n: [0, 1, 0], v: [[-0.5, 0.5, 0.5], [0.5, 0.5, 0.5], [0.5, 0.5, -0.5], [-0.5, 0.5, -0.5]] },
    { n: [0, -1, 0], v: [[-0.5, -0.5, -0.5], [0.5, -0.5, -0.5], [0.5, -0.5, 0.5], [-0.5, -0.5, 0.5]] },
    { n: [1, 0, 0], v: [[0.5, -0.5, 0.5], [0.5, -0.5, -0.5], [0.5, 0.5, -0.5], [0.5, 0.5, 0.5]] },
    { n: [-1, 0, 0], v: [[-0.5, -0.5, -0.5], [-0.5, -0.5, 0.5], [-0.5, 0.5, 0.5], [-0.5, 0.5, -0.5]] },
  ];
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  let vi = 0;
  for (const f of faces) {
    for (let i = 0; i < 4; i++) {
      positions.push(f.v[i][0], f.v[i][1], f.v[i][2]);
      normals.push(f.n[0], f.n[1], f.n[2]);
    }
    uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
    indices.push(vi, vi + 1, vi + 2, vi, vi + 2, vi + 3);
    vi += 4;
  }
  return { positions, normals, uvs, indices };
}

function makeCylinder(seg = 16, topR = 0.5, botR = 0.5): RawMesh {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= seg; i++) {
    const u = i / seg;
    const a = u * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const slope = botR - topR;
    const len = Math.hypot(1, slope) || 1;
    positions.push(c * botR, -0.5, s * botR);
    normals.push(c / len, slope / len, s / len);
    uvs.push(u, 0);

    positions.push(c * topR, 0.5, s * topR);
    normals.push(c / len, slope / len, s / len);
    uvs.push(u, 1);
  }
  for (let i = 0; i < seg; i++) {
    const a = i * 2;
    indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }

  // Caps
  if (botR > 0.001) {
    const ci = positions.length / 3;
    positions.push(0, -0.5, 0);
    normals.push(0, -1, 0);
    uvs.push(0.5, 0.5);
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      positions.push(Math.cos(a) * botR, -0.5, Math.sin(a) * botR);
      normals.push(0, -1, 0);
      uvs.push(0.5 + 0.5 * Math.cos(a), 0.5 + 0.5 * Math.sin(a));
    }
    for (let i = 0; i < seg; i++) indices.push(ci, ci + i + 1, ci + i + 2);
  }
  if (topR > 0.001) {
    const ci = positions.length / 3;
    positions.push(0, 0.5, 0);
    normals.push(0, 1, 0);
    uvs.push(0.5, 0.5);
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      positions.push(Math.cos(a) * topR, 0.5, Math.sin(a) * topR);
      normals.push(0, 1, 0);
      uvs.push(0.5 + 0.5 * Math.cos(a), 0.5 + 0.5 * Math.sin(a));
    }
    for (let i = 0; i < seg; i++) indices.push(ci, ci + i + 2, ci + i + 1);
  }
  return { positions, normals, uvs, indices };
}

function makeSphere(lat = 12, lon = 18): RawMesh {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let y = 0; y <= lat; y++) {
    const v = y / lat;
    const phi = v * Math.PI;
    for (let x = 0; x <= lon; x++) {
      const u = x / lon;
      const theta = u * Math.PI * 2;
      const nx = Math.sin(phi) * Math.cos(theta);
      const ny = Math.cos(phi);
      const nz = Math.sin(phi) * Math.sin(theta);
      positions.push(nx * 0.5, ny * 0.5, nz * 0.5);
      normals.push(nx, ny, nz);
      uvs.push(u, 1 - v);
    }
  }
  const stride = lon + 1;
  for (let y = 0; y < lat; y++) {
    for (let x = 0; x < lon; x++) {
      const a = y * stride + x;
      const b = a + stride;
      indices.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  return { positions, normals, uvs, indices };
}

function makeTorus(majSeg = 20, minSeg = 10, tube = 0.22): RawMesh {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const R = 0.5;
  for (let i = 0; i <= majSeg; i++) {
    const u = (i / majSeg) * Math.PI * 2;
    const cu = Math.cos(u);
    const su = Math.sin(u);
    for (let j = 0; j <= minSeg; j++) {
      const v = (j / minSeg) * Math.PI * 2;
      const cv = Math.cos(v);
      const sv = Math.sin(v);
      const x = (R + tube * cv) * cu;
      const y = (R + tube * cv) * su;
      const z = tube * sv;
      positions.push(x, y, z);
      normals.push(cv * cu, cv * su, sv);
      uvs.push(i / majSeg, j / minSeg);
    }
  }
  const stride = minSeg + 1;
  for (let i = 0; i < majSeg; i++) {
    for (let j = 0; j < minSeg; j++) {
      const a = i * stride + j;
      const b = a + stride;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  return { positions, normals, uvs, indices };
}

function getShapeMesh(shape: ModelPartShape, segments?: number): RawMesh {
  switch (shape) {
    case 'cylinder':
      return makeCylinder(Math.max(8, Math.min(32, segments ?? 16)), 0.5, 0.5);
    case 'cone':
      return makeCylinder(Math.max(6, Math.min(32, segments ?? 16)), 0.0, 0.5);
    case 'pyramid':
      return makeCylinder(4, 0.0, 0.707);
    case 'sphere':
    case 'capsule':
      return makeSphere(12, 18);
    case 'icosphere': {
      const detail = segments === 0 ? 3 : segments === 1 ? 5 : 7;
      return makeSphere(detail, detail * 2);
    }
    case 'torus':
      return makeTorus(20, 10, 0.22);
    case 'box':
    default:
      return makeBox();
  }
}

function hexToRgba(hex: string): [number, number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return [0.7, 0.7, 0.7, 1];
  const lin = (c: number) => Math.pow(c / 255, 2.2);
  return [lin(parseInt(clean.slice(0, 2), 16)), lin(parseInt(clean.slice(2, 4), 16)), lin(parseInt(clean.slice(4, 6), 16)), 1];
}

function hexToRgb255(hex: string): [string, string, string] {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return ['0.700', '0.700', '0.700'];
  return [
    (parseInt(clean.slice(0, 2), 16) / 255).toFixed(3),
    (parseInt(clean.slice(2, 4), 16) / 255).toFixed(3),
    (parseInt(clean.slice(4, 6), 16) / 255).toFixed(3),
  ];
}

function degToQuat(rot?: [number, number, number]): [number, number, number, number] {
  const [rx, ry, rz] = (rot ?? [0, 0, 0]).map((d) => (d * Math.PI) / 360);
  const cx = Math.cos(rx), sx = Math.sin(rx);
  const cy = Math.cos(ry), sy = Math.sin(ry);
  const cz = Math.cos(rz), sz = Math.sin(rz);
  return [
    sx * cy * cz + cx * sy * sz,
    cx * sy * cz - sx * cy * sz,
    cx * cy * sz + sx * sy * cz,
    cx * cy * cz - sx * sy * sz,
  ];
}

/**
 * Compiles a Model3dBlueprint into a real binary glTF 2.0 (.glb) Buffer.
 * Directly importable by Godot 4, Unity, Unreal, Blender, and Three.js.
 */
export function buildGlbFromBlueprint(blueprint: Model3dBlueprint): { buffer: Buffer; vertices: number; triangles: number } {
  const chunks: Buffer[] = [];
  const bufferViews: Array<Record<string, unknown>> = [];
  const accessors: Array<Record<string, unknown>> = [];
  const materials: Array<Record<string, unknown>> = [];
  const meshes: Array<Record<string, unknown>> = [];
  const nodes: Array<Record<string, unknown>> = [];
  let byteOffset = 0;
  let totalVerts = 0;
  let totalTris = 0;

  const pushBytes = (data: Buffer, target: number): number => {
    const pad = (4 - (data.length % 4)) % 4;
    const padded = pad ? Buffer.concat([data, Buffer.alloc(pad)]) : data;
    const idx = bufferViews.length;
    bufferViews.push({ buffer: 0, byteOffset, byteLength: data.length, target });
    chunks.push(padded);
    byteOffset += padded.length;
    return idx;
  };

  for (let i = 0; i < blueprint.parts.length; i++) {
    const part = blueprint.parts[i];
    const mesh = getShapeMesh(part.shape, part.segments);
    const vCount = mesh.positions.length / 3;
    totalVerts += vCount;
    totalTris += mesh.indices.length / 3;

    const posArr = new Float32Array(mesh.positions);
    const nrmArr = new Float32Array(mesh.normals);
    const uvArr = new Float32Array(mesh.uvs);
    const idxArr = new Uint16Array(mesh.indices);

    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let k = 0; k < mesh.positions.length; k += 3) {
      for (let a = 0; a < 3; a++) {
        min[a] = Math.min(min[a], mesh.positions[k + a]);
        max[a] = Math.max(max[a], mesh.positions[k + a]);
      }
    }

    const bvPos = pushBytes(Buffer.from(posArr.buffer), 34962);
    const bvNrm = pushBytes(Buffer.from(nrmArr.buffer), 34962);
    const bvUv = pushBytes(Buffer.from(uvArr.buffer), 34962);
    const bvIdx = pushBytes(Buffer.from(idxArr.buffer), 34963);

    const accPos = accessors.length;
    accessors.push({ bufferView: bvPos, componentType: 5126, count: vCount, type: 'VEC3', min, max });
    const accNrm = accessors.length;
    accessors.push({ bufferView: bvNrm, componentType: 5126, count: vCount, type: 'VEC3' });
    const accUv = accessors.length;
    accessors.push({ bufferView: bvUv, componentType: 5126, count: vCount, type: 'VEC2' });
    const accIdx = accessors.length;
    accessors.push({ bufferView: bvIdx, componentType: 5123, count: idxArr.length, type: 'SCALAR' });

    const matDef: Record<string, unknown> = {
      name: `mat_${part.name}`,
      pbrMetallicRoughness: {
        baseColorFactor: hexToRgba(part.color),
        metallicFactor: Math.max(0, Math.min(1, part.metalness)),
        roughnessFactor: Math.max(0.04, Math.min(1, part.roughness)),
      },
      doubleSided: true,
    };
    if (part.emissive) {
      const [r, g, b] = hexToRgba(part.emissive);
      const ei = Math.max(0.1, Math.min(1, (part.emissiveIntensity ?? 1) * 0.6));
      matDef.emissiveFactor = [r * ei, g * ei, b * ei];
    }
    const matIdx = materials.length;
    materials.push(matDef);

    const meshIdx = meshes.length;
    meshes.push({
      name: part.name,
      primitives: [{ attributes: { POSITION: accPos, NORMAL: accNrm, TEXCOORD_0: accUv }, indices: accIdx, material: matIdx }],
    });

    nodes.push({
      name: part.name,
      mesh: meshIdx,
      translation: part.position,
      rotation: degToQuat(part.rotation),
      scale: part.scale,
    });
  }

  const rootIdx = nodes.length;
  nodes.push({ name: blueprint.name.replace(/\s+/g, '_'), children: Array.from({ length: blueprint.parts.length }, (_, i) => i) });

  const jsonObj = {
    asset: { version: '2.0', generator: 'ZYVEN AI Studio 3D Generator' },
    scene: 0,
    scenes: [{ name: blueprint.name, nodes: [rootIdx] }],
    nodes,
    meshes,
    materials,
    accessors,
    bufferViews,
    buffers: [{ byteLength: byteOffset }],
  };

  let jsonBuf = Buffer.from(JSON.stringify(jsonObj), 'utf8');
  const jsonPad = (4 - (jsonBuf.length % 4)) % 4;
  if (jsonPad) jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc(jsonPad, 0x20)]);

  const binBuf = Buffer.concat(chunks);
  const totalLen = 12 + 8 + jsonBuf.length + 8 + binBuf.length;

  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0); // 'glTF'
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(totalLen, 8);

  const jsonHeader = Buffer.alloc(8);
  jsonHeader.writeUInt32LE(jsonBuf.length, 0);
  jsonHeader.writeUInt32LE(0x4e4f534a, 4); // 'JSON'

  const binHeader = Buffer.alloc(8);
  binHeader.writeUInt32LE(binBuf.length, 0);
  binHeader.writeUInt32LE(0x004e4942, 4); // 'BIN\0'

  return {
    buffer: Buffer.concat([header, jsonHeader, jsonBuf, binHeader, binBuf]),
    vertices: totalVerts,
    triangles: totalTris,
  };
}

function buildObjMtl(blueprint: Model3dBlueprint, slug: string): { obj: string; mtl: string } {
  const objLines: string[] = [`# Generated by ZYVEN AI Studio — ${blueprint.name}`, `mtllib ${slug}.mtl`];
  const mtlLines: string[] = [`# Material library for ${blueprint.name}`];
  let vertOffset = 1;

  for (const part of blueprint.parts) {
    const mesh = getShapeMesh(part.shape, part.segments);
    const [r, g, b] = hexToRgb255(part.color);
    mtlLines.push('', `newmtl mat_${part.name}`, `Kd ${r} ${g} ${b}`, `Ka 0.05 0.05 0.05`, `Ks ${(part.metalness * 0.8).toFixed(3)} ${(part.metalness * 0.8).toFixed(3)} ${(part.metalness * 0.8).toFixed(3)}`, `Ns ${Math.round((1 - part.roughness) * 200 + 10)}`, 'd 1.0');
    objLines.push('', `o ${part.name}`, `usemtl mat_${part.name}`);

    const [sx, sy, sz] = part.scale;
    const [tx, ty, tz] = part.position;
    const [qx, qy, qz, qw] = degToQuat(part.rotation);
    const rotVec = (vx: number, vy: number, vz: number): [number, number, number] => {
      const ix = qw * vx + qy * vz - qz * vy;
      const iy = qw * vy + qz * vx - qx * vz;
      const iz = qw * vz + qx * vy - qy * vx;
      const iw = -qx * vx - qy * vy - qz * vz;
      return [
        ix * qw + iw * -qx + iy * -qz - iz * -qy,
        iy * qw + iw * -qy + iz * -qx - ix * -qz,
        iz * qw + iw * -qz + ix * -qy - iy * -qx,
      ];
    };

    for (let i = 0; i < mesh.positions.length; i += 3) {
      const [rx, ry, rz] = rotVec(mesh.positions[i] * sx, mesh.positions[i + 1] * sy, mesh.positions[i + 2] * sz);
      objLines.push(`v ${(rx + tx).toFixed(4)} ${(ry + ty).toFixed(4)} ${(rz + tz).toFixed(4)}`);
    }
    for (let i = 0; i < mesh.normals.length; i += 3) {
      const [nx, ny, nz] = rotVec(mesh.normals[i], mesh.normals[i + 1], mesh.normals[i + 2]);
      objLines.push(`vn ${nx.toFixed(4)} ${ny.toFixed(4)} ${nz.toFixed(4)}`);
    }
    for (let i = 0; i < mesh.indices.length; i += 3) {
      const a = mesh.indices[i] + vertOffset;
      const bIdx = mesh.indices[i + 1] + vertOffset;
      const c = mesh.indices[i + 2] + vertOffset;
      objLines.push(`f ${a}//${a} ${bIdx}//${bIdx} ${c}//${c}`);
    }
    vertOffset += mesh.positions.length / 3;
  }

  return { obj: objLines.join('\n') + '\n', mtl: mtlLines.join('\n') + '\n' };
}

function buildGodotSceneWrapper(blueprint: Model3dBlueprint, glbRelPath: string): string {
  const safeName = blueprint.name.replace(/[^A-Za-z0-9_]/g, '') || 'GeneratedModel';
  return `[gd_scene load_steps=2 format=3]

[ext_resource type="PackedScene" path="res://${glbRelPath}" id="1_glb"]

[node name="${safeName}" instance=ExtResource("1_glb")]
`;
}

export function synthesizeBlueprintFromPrompt(prompt: string): Model3dBlueprint {
  const q = prompt.toLowerCase();
  if (/car|rover|truck|vehicle|tank|buggy/.test(q)) return MODEL_3D_PRESETS[0];
  if (/tower|castle|fort|keep|medieval/.test(q)) return MODEL_3D_PRESETS[1];
  if (/tree|oak|forest|plant|pine|nature/.test(q)) return MODEL_3D_PRESETS[2];
  if (/mech|robot|walker|titan|bot|android/.test(q)) return MODEL_3D_PRESETS[3];
  if (/crate|box|chest|container|cargo/.test(q)) return MODEL_3D_PRESETS[4];
  if (/sword|blade|axe|hammer|weapon|dagger/.test(q)) return MODEL_3D_PRESETS[5];
  if (/drone|quad|copter|hover|fly|ship/.test(q)) return MODEL_3D_PRESETS[6];
  if (/altar|crystal|relic|shrine|monolith|statue/.test(q)) return MODEL_3D_PRESETS[7];
  if (/bunker|house|building|base|outpost|cabin/.test(q)) return MODEL_3D_PRESETS[8];
  if (/rock|stone|boulder|cliff|mountain/.test(q)) return MODEL_3D_PRESETS[9];
  return { ...MODEL_3D_PRESETS[0], name: prompt.slice(0, 42) };
}

export async function generate3dModelAsset(input: {
  project: ProjectRecord;
  presetId?: string;
  prompt?: string;
  useAi?: boolean;
}): Promise<{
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
}> {
  let blueprint: Model3dBlueprint;
  let providerUsed: 'gemini' | 'procedural-sculptor' = 'procedural-sculptor';
  let notice: string | null = null;

  if (input.presetId) {
    blueprint = MODEL_3D_PRESETS.find((p) => p.id === input.presetId) ?? MODEL_3D_PRESETS[0];
  } else {
    const prompt = input.prompt?.trim() || 'tactical sci-fi rover';
    blueprint = synthesizeBlueprintFromPrompt(prompt);

    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (input.useAi && apiKey && apiKey !== 'MY_GEMINI_API_KEY') {
      const started = Date.now();
      try {
        const ai = new GoogleGenAI({ apiKey, httpOptions: { headers: { 'User-Agent': 'aistudio-build' } } });
        const res = await ai.interactions.create({
          model: 'gemini-helium',
          store: false,
          system_instruction:
            'You are a master 3D hard-surface & environment modeler. Design a detailed, realistic, multi-part 3D model blueprint composed of 12 to 24 well-proportioned parts grounded so the lowest point rests at y=0. Respond ONLY with a raw JSON object: { name, category, description, parts: [{ name, shape ("box"|"cylinder"|"sphere"|"cone"|"torus"|"icosphere"|"pyramid"), position:[x,y,z], rotation:[rx,ry,rz], scale:[sx,sy,sz], color:"#RRGGBB", metalness:0..1, roughness:0..1, emissive?:"#RRGGBB", emissiveIntensity?:0..2 }] }. Vary metalness & roughness across adjacent materials.',
          input: `Create a realistic detailed 3D game asset for: "${prompt}". Make silhouettes crisp, layered, and rich in secondary/accent parts.`,
        });
        const clean = (res.output_text || '')
          .trim()
          .replace(/^```(?:json)?\s*/i, '')
          .replace(/\s*```$/i, '')
          .trim();
        const parsed = JSON.parse(clean) as Partial<Model3dBlueprint>;
        if (Array.isArray(parsed.parts) && parsed.parts.length >= 4) {
          const validShapes: ModelPartShape[] = ['box', 'cylinder', 'sphere', 'cone', 'torus', 'icosphere', 'capsule', 'pyramid'];
          blueprint = {
            id: prompt.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32) || 'ai-model',
            name: String(parsed.name || prompt.slice(0, 42)),
            category: String(parsed.category || 'AI Generated'),
            description: String(parsed.description || prompt),
            parts: parsed.parts.slice(0, 36).map((pt, i) => ({
              name: String(pt.name || `Part_${i}`).replace(/[^A-Za-z0-9_]/g, '_'),
              shape: validShapes.includes(pt.shape as ModelPartShape) ? (pt.shape as ModelPartShape) : 'box',
              position: Array.isArray(pt.position) && pt.position.length === 3 ? [Number(pt.position[0]) || 0, Number(pt.position[1]) || 0, Number(pt.position[2]) || 0] : [0, 0.5, 0],
              rotation: Array.isArray(pt.rotation) && pt.rotation.length === 3 ? [Number(pt.rotation[0]) || 0, Number(pt.rotation[1]) || 0, Number(pt.rotation[2]) || 0] : [0, 0, 0],
              scale: Array.isArray(pt.scale) && pt.scale.length === 3 ? [Math.max(0.02, Math.min(8, Math.abs(Number(pt.scale[0]) || 0.5))), Math.max(0.02, Math.min(8, Math.abs(Number(pt.scale[1]) || 0.5))), Math.max(0.02, Math.min(8, Math.abs(Number(pt.scale[2]) || 0.5)))] : [0.5, 0.5, 0.5],
              color: typeof pt.color === 'string' && /^#[0-9a-f]{6}$/i.test(pt.color) ? pt.color : '#64748b',
              metalness: Math.max(0, Math.min(1, Number(pt.metalness) || 0.2)),
              roughness: Math.max(0.05, Math.min(1, Number(pt.roughness) || 0.6)),
              emissive: typeof pt.emissive === 'string' && /^#[0-9a-f]{6}$/i.test(pt.emissive) ? pt.emissive : undefined,
              emissiveIntensity: pt.emissiveIntensity ? Math.max(0, Math.min(3, Number(pt.emissiveIntensity))) : undefined,
            })),
          };
          providerUsed = 'gemini';
          recordProviderRequest({ providerId: 'gemini', model: 'gemini-helium', projectId: input.project.id, status: 'ok', durationMs: Date.now() - started });
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        recordProviderRequest({ providerId: 'gemini', model: 'gemini-helium', projectId: input.project.id, status: 'error', errorMessage: msg, durationMs: Date.now() - started });
        notice = `Gemini 3D sculpt skipped (${msg}); used high-detail procedural sculptor.`;
      }
    } else if (input.useAi) {
      notice = 'GEMINI_API_KEY not configured on server; built with high-detail multi-part procedural sculptor.';
    }
  }

  const slug = blueprint.name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 36) || `model_${Date.now()}`;
  const { buffer: glbBuf, vertices, triangles } = buildGlbFromBlueprint(blueprint);
  const { obj, mtl } = buildObjMtl(blueprint, slug);

  const glbPath = `assets/models/${slug}.glb`;
  const objPath = `assets/models/${slug}.obj`;
  const mtlPath = `assets/models/${slug}.mtl`;
  const bpPath = `assets/models/${slug}.blueprint.json`;

  // Write binary .glb directly within sandboxed workspace root
  const wsRoot = getProjectWorkspaceRoot(input.project.id);
  const absGlb = resolveSafeWorkspacePath(wsRoot, glbPath);
  fs.mkdirSync(path.dirname(absGlb), { recursive: true });
  fs.writeFileSync(absGlb, glbBuf);

  writeWorkspaceFile(input.project.id, objPath, obj, { agentId: 'asset-manager', createCheckpoint: false });
  writeWorkspaceFile(input.project.id, mtlPath, mtl, { agentId: 'asset-manager', createCheckpoint: false });
  writeWorkspaceFile(input.project.id, bpPath, JSON.stringify(blueprint, null, 2), { agentId: 'asset-manager', createCheckpoint: false });

  let tscnPath: string | null = null;
  if (input.project.engine === 'godot4') {
    tscnPath = `scenes/props/${slug}.tscn`;
    writeWorkspaceFile(input.project.id, tscnPath, buildGodotSceneWrapper(blueprint, glbPath), { agentId: 'asset-manager', createCheckpoint: false });
  }

  upsertAssetRecord({
    projectId: input.project.id,
    path: glbPath,
    name: `${blueprint.name} (3D GLB)`,
    category: '3d',
    mimeType: 'model/gltf-binary',
    sizeBytes: glbBuf.length,
    source: providerUsed === 'gemini' ? 'gemini-3d-sculpt' : 'zyven-3d-sculptor',
    license: 'Project-Original',
    tags: ['3d', 'glb', 'obj', 'pbr', blueprint.category.toLowerCase()],
    validated: true,
    validationNotes: `${blueprint.parts.length} parts, ${vertices} verts, ${triangles} tris`,
  });

  return {
    blueprint,
    glbPath,
    objPath,
    mtlPath,
    tscnPath,
    glbSizeBytes: glbBuf.length,
    vertices,
    triangles,
    providerUsed,
    notice,
  };
}
