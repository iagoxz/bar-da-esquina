// Mobília e objetos do bar. Formas arredondadas e levemente imperfeitas (nada de cubo cru).
import { useLayoutEffect, useMemo, useRef, type ComponentProps } from 'react';
import { useFrame } from '@react-three/fiber';
import { RoundedBox, useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { pbr } from './pbr';
import { PHYS, POCKETS, TABLE_L, TABLE_W } from '@bar/shared';

export const M = {
  plasticRed: pbr('Plastic010', 1, 1, { color: '#c8352a', roughness: 0.8, normalScale: 0.4 }),
  plasticYellow: pbr('Plastic010', 1, 1, { color: '#f0b72f', roughness: 0.8, normalScale: 0.4 }),
  plasticWhite: pbr('Plastic010', 1, 1, { color: '#efece4', roughness: 0.8, normalScale: 0.4 }),
  // alumínio riscado (ambientCG Metal050B): grade e hélice do ventilador
  metal: pbr('Metal050B', 2, 2, { roughness: 0.9 }),
  darkMetal: pbr('PaintedMetal012', 1, 1, { color: '#4a4c50', metalness: 0.4 }),
  black: new THREE.MeshStandardMaterial({ color: '#141414', roughness: 0.6 }),
  // sem transmission: ela renderiza a cena inteira de novo a cada quadro
  glass: new THREE.MeshStandardMaterial({ color: '#dfefff', roughness: 0.03, metalness: 0, transparent: true, opacity: 0.22, depthWrite: false, envMapIntensity: 1.5 }),
};

// madeira fotográfica (Poly Haven); a clara é a mesma tingida
// ------------------------------------------------------------ garrafas instanciadas
/** Ventilador de parede que gira e oscila. */
export function WallFan() {
  const head = useRef<THREE.Group>(null);
  const blades = useRef<THREE.Group>(null);
  useFrame(({ clock }, dt) => {
    if (blades.current) blades.current.rotation.z += dt * 18;
    if (head.current) head.current.rotation.y = Math.sin(clock.elapsedTime * 0.4) * 0.7;
  });
  return (
    <group>
      <RoundedBox smoothness={2} args={[0.18, 0.24, 0.05]} radius={0.02} material={M.plasticWhite} />
      <mesh position={[0, -0.04, 0.1]} rotation={[Math.PI / 2, 0, 0]} material={M.plasticWhite}>
        <cylinderGeometry args={[0.025, 0.025, 0.18, 8]} />
      </mesh>
      <group ref={head} position={[0, -0.04, 0.2]} rotation={[0.35, 0, 0]}>
        <mesh material={M.plasticWhite} scale={[0.08, 0.08, 0.1]}>
          <sphereGeometry args={[1, 16, 12]} />
        </mesh>
        <group ref={blades} position={[0, 0, 0.12]}>
          {[0, 1, 2].map((i) => (
            <mesh key={i} rotation={[0, 0.3, (i * Math.PI * 2) / 3]} position={[Math.cos((i * Math.PI * 2) / 3) * 0.1, Math.sin((i * Math.PI * 2) / 3) * 0.1, 0]} scale={[0.11, 0.05, 0.005]}>
              <sphereGeometry args={[1, 12, 8]} />
              <meshStandardMaterial color="#5a94c4" roughness={0.55} />
            </mesh>
          ))}
        </group>
        {[0.1, 0.17, 0.22].map((r, i) => (
          <mesh key={i} position={[0, 0, 0.1 + i * 0.015]} material={M.metal}>
            <torusGeometry args={[r, 0.004, 4, 32]} />
          </mesh>
        ))}
      </group>
    </group>
  );
}

// ------------------------------------------------------------ modelos GLB (Poly Haven, CC0) em client/public/models/props
export type PropId =
  | 'plastic_monobloc_chair_01' | 'plastic_crate_02' | 'rollershutter_door' | 'standing_chalkboard_01' | 'CashRegister_01'
  | 'mounted_fluorescent_lights' | 'exterior_aircon_unit' | 'utility_box_01' | 'planter_pot_clay' | 'street_lamp_02'
  | 'hanging_industrial_lamp'
  // modelados por script no Blender: assets-src/props/build_br_props.py
  | 'mesa_plastico_bar' | 'orelhao' | 'estufa_salgados';
