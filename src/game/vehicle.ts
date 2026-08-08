import * as THREE from "three";
import { clamp, damp, lerp } from "./utils";

/* ==================================================================
   装甲车与直升机载具物理：
   - 装甲车 (APC)：双段扭矩曲线/自动变速箱/轮胎打滑/阿克曼转向/载荷转移
   - 直升机 (HELI)：主旋翼升力/总距与周期变距/地效/自转拉烟/空中飞行
   ================================================================== */

export type VehicleType = "apc" | "heli";

export interface WheelState {
  mesh: THREE.Group;
  isFront: boolean;
  side: -1 | 1;
  localPos: THREE.Vector3;
  steerAngle: number;
  spinAngle: number;
  suspension: number;
  suspVel: number;
  grounded: boolean;
  slipRatio: number;
  slipAngle: number;
  load: number;
}

export interface Vehicle {
  type: VehicleType;
  root: THREE.Group;
  body: THREE.Group;
  turret: THREE.Group;
  barrel: THREE.Group;
  wheels: WheelState[];
  mainRotor?: THREE.Group;
  tailRotor?: THREE.Group;

  // 刚体位置与速度
  pos: THREE.Vector3;
  vel: THREE.Vector3;        // 世界速度 m/s
  yaw: number;               // 偏航角
  yawRate: number;           // 偏航角速度 rad/s
  pitch: number;             // 俯仰
  roll: number;              // 侧倾

  // APC 动力总成
  engineRPM: number;
  gear: number;              // -1=R, 0=N, 1..6
  throttle: number;
  brake: number;
  handbrake: boolean;
  clutch: number;
  steerInput: number;
  steerAngle: number;
  shiftTimer: number;
  engineOn: boolean;

  // 直升机飞行参数
  collective: number;        // 总距(升力) 0..1 (悬停约0.52)
  cyclicPitch: number;       // 周期变距俯仰 -1..1
  cyclicRoll: number;        // 周期变距侧倾 -1..1
  rudder: number;            // 尾舵方向 -1..1
  rotorRPM: number;          // 旋翼转速 0..450

  // 武器与炮塔
  turretYaw: number;
  turretPitch: number;
  fireCooldown: number;
  rocketCooldown?: number;

  occupied: boolean;
  hp: number;
  maxHp: number;
}

/* ---- APC 参数 ---- */
export const VP = {
  mass: 14000,
  wheelBase: 4.2,
  trackWidth: 2.5,
  wheelRadius: 0.62,
  cgHeight: 1.15,
  idleRPM: 700,
  maxRPM: 3200,
  redline: 3000,
  peakTorque: 1600,
  peakTorqueRPM: 1600,
  gearRatios: [-4.2, 0, 4.7, 2.85, 1.8, 1.3, 1.0, 0.78],
  finalDrive: 5.2,
  driveEfficiency: 0.88,
  shiftUpRPM: 2500,
  shiftDownRPM: 1150,
  shiftTime: 0.45,
  tireGripLong: 1.15,
  tireGripLat: 1.05,
  rollingResist: 0.018,
  dragCoef: 1.05,
  frontalArea: 7.2,
  airDensity: 1.225,
  suspStiff: 42,
  suspDamp: 6.5,
  suspTravel: 0.28,
  maxSteer: 0.52,
  steerSpeed: 2.2,
  steerReturnSpeed: 3.5,
  brakeTorque: 32000,
  handbrakeTorque: 18000,
};

/* ---- 直升机参数 ---- */
export const HP = {
  mass: 4200,                // kg (战术攻击武装直升机)
  maxRotorRPM: 420,
  rotorSpinUpRate: 120,      // rpm/s
  maxLiftForce: 4200 * 9.81 * 1.85, // 1.85倍推重比
  dragCoef: 0.35,
  frontalArea: 5.5,
  cyclicAuthority: 0.45,     // 最大倾转力矩幅度
  rudderSpeed: 2.4,          // 偏航响应
};

function mat(c: number, r = 0.75, m = 0.25) {
  return new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m });
}
function box(w: number, h: number, d: number, m: THREE.Material, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  mesh.position.set(x, y, z);
  mesh.castShadow = true; mesh.receiveShadow = true;
  return mesh;
}

function buildWheel(radius: number, width: number): THREE.Group {
  const g = new THREE.Group();
  const tire = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, width, 14), mat(0x1a1a1c, 0.95, 0.02));
  tire.rotation.z = Math.PI / 2; tire.castShadow = true; g.add(tire);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.52, radius * 0.52, width + 0.02, 10), mat(0x4a4f45, 0.6, 0.5));
  hub.rotation.z = Math.PI / 2; g.add(hub);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const t = box(width * 0.9, 0.09, 0.16, mat(0x0e0e10, 0.98, 0));
    t.position.set(0, Math.cos(a) * radius, Math.sin(a) * radius);
    t.rotation.x = -a; g.add(t);
  }
  return g;
}

/** 创建 8x8 装甲步兵战车 */
export function createVehicle(scene: THREE.Scene, x: number, z: number, yaw = 0): Vehicle {
  const root = new THREE.Group();
  const body = new THREE.Group();
  const hull = mat(0x4b5340, 0.82, 0.18);
  const hullDark = mat(0x3a4032, 0.85, 0.15);
  const steel = mat(0x6a7060, 0.5, 0.65);
  const glass = new THREE.MeshStandardMaterial({ color: 0x223344, roughness: 0.15, metalness: 0.9 });

  body.add(box(2.5, 0.85, 6.4, hull, 0, 0.95, 0));
  body.add(box(2.35, 0.55, 5.6, hullDark, 0, 1.5, -0.1));
  const glacis = box(2.4, 0.12, 1.6, hull, 0, 1.35, -2.9);
  glacis.rotation.x = -0.55; body.add(glacis);
  body.add(box(0.12, 0.55, 5.4, hullDark, -1.28, 0.72, 0));
  body.add(box(0.12, 0.55, 5.4, hullDark, 1.28, 0.72, 0));
  body.add(box(0.3, 0.22, 0.12, glass, -0.9, 1.15, -3.22));
  body.add(box(0.3, 0.22, 0.12, glass, 0.9, 1.15, -3.22));
  body.add(box(0.75, 0.3, 0.1, glass, -0.55, 1.72, -2.55));
  body.add(box(0.18, 0.18, 0.5, steel, 1.15, 1.55, 2.6));
  body.add(box(0.7, 0.12, 0.7, steel, -0.7, 1.82, 1.4));
  body.add(box(1.8, 0.1, 0.5, steel, 0, 1.8, 2.3));
  body.add(box(2.2, 1.1, 0.14, hullDark, 0, 1.1, 3.25));

  const turret = new THREE.Group();
  turret.position.set(0, 1.82, 0.15);
  turret.add(box(1.7, 0.62, 2.0, hull, 0, 0.31, 0));
  turret.add(box(1.5, 0.2, 1.7, hullDark, 0, 0.68, 0));
  turret.add(box(0.45, 0.3, 0.35, steel, 0.72, 0.55, 0.4));
  turret.add(box(0.28, 0.28, 0.3, glass, 0.72, 0.55, 0.2));

  const barrel = new THREE.Group();
  barrel.position.set(0, 0.34, -0.9);
  const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 3.2, 12), mat(0x33372c, 0.6, 0.55));
  tube.rotation.x = Math.PI / 2; tube.position.z = -1.6; tube.castShadow = true;
  barrel.add(tube);
  barrel.add(box(0.3, 0.3, 0.5, steel, 0, 0, -3.3));
  barrel.add(box(0.42, 0.42, 0.6, hullDark, 0, 0, 0.1));
  turret.add(barrel);
  body.add(turret);
  root.add(body);

  const wheels: WheelState[] = [];
  const zPos = [-2.35, -0.95, 0.85, 2.25];
  for (let i = 0; i < 4; i++) {
    for (const side of [-1, 1] as const) {
      const w = buildWheel(VP.wheelRadius, 0.42);
      const lp = new THREE.Vector3(side * (VP.trackWidth / 2), VP.wheelRadius, zPos[i]);
      w.position.copy(lp);
      root.add(w);
      wheels.push({
        mesh: w, isFront: i < 2, side, localPos: lp.clone(),
        steerAngle: 0, spinAngle: 0, suspension: 0.5, suspVel: 0,
        grounded: true, slipRatio: 0, slipAngle: 0, load: VP.mass * 9.81 / 8,
      });
    }
  }

  root.position.set(x, 0, z);
  root.rotation.y = yaw;
  scene.add(root);

  return {
    type: "apc", root, body, turret, barrel, wheels,
    pos: new THREE.Vector3(x, 0, z), vel: new THREE.Vector3(),
    yaw, yawRate: 0, pitch: 0, roll: 0,
    engineRPM: VP.idleRPM, gear: 0, throttle: 0, brake: 0, handbrake: true,
    clutch: 1, steerInput: 0, steerAngle: 0, shiftTimer: 0, engineOn: false,
    collective: 0, cyclicPitch: 0, cyclicRoll: 0, rudder: 0, rotorRPM: 0,
    turretYaw: 0, turretPitch: 0, fireCooldown: 0,
    occupied: false, hp: 1200, maxHp: 1200,
  };
}

/** 创建战术武装直升机 */
export function createHelicopter(scene: THREE.Scene, x: number, z: number, yaw = 0): Vehicle {
  const root = new THREE.Group();
  const body = new THREE.Group();
  const camo = mat(0x384234, 0.8, 0.2);
  const dark = mat(0x222620, 0.85, 0.15);
  const steel = mat(0x555850, 0.4, 0.7);
  const glass = new THREE.MeshStandardMaterial({ color: 0x112233, roughness: 0.1, metalness: 0.95, transparent: true, opacity: 0.8 });

  // 1. 机身座舱与中后段
  body.add(box(1.8, 1.4, 4.8, camo, 0, 1.8, 0));
  body.add(box(1.6, 1.1, 2.2, dark, 0, 1.6, -2.8)); // 尖鼻
  body.add(box(1.4, 0.9, 1.8, glass, 0, 2.1, -1.8)); // 座舱盖

  // 2. 尾梁与尾翼
  body.add(box(0.6, 0.7, 5.6, camo, 0, 1.9, 4.4));
  body.add(box(0.12, 1.8, 0.9, camo, 0, 2.5, 7.0)); // 垂直尾翼
  body.add(box(2.2, 0.1, 0.6, camo, 0, 1.9, 6.2));  // 水平尾翼

  // 3. 短翼与火箭巢 (短翼两侧挂载)
  body.add(box(4.6, 0.16, 0.8, dark, 0, 1.5, -0.2));
  for (const side of [-1, 1]) {
    const pod = new THREE.Group();
    pod.position.set(side * 1.9, 1.3, -0.2);
    const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 1.4, 12), dark);
    cyl.rotation.x = Math.PI / 2; cyl.castShadow = true; pod.add(cyl);
    pod.add(box(0.48, 0.48, 0.1, steel, 0, 0, -0.72));
    body.add(pod);
  }

  // 4. 起落架/滑橇
  for (const side of [-1, 1]) {
    body.add(box(0.12, 0.12, 4.2, steel, side * 1.1, 0.15, 0)); // 橇管
    body.add(box(0.1, 0.9, 0.1, steel, side * 1.0, 0.65, -1.2)); // 前支柱
    body.add(box(0.1, 0.9, 0.1, steel, side * 1.0, 0.65, 1.2));  // 后支柱
  }

  // 5. 机头旋转加特林机枪炮塔
  const turret = new THREE.Group();
  turret.position.set(0, 0.8, -3.2);
  turret.add(box(0.5, 0.4, 0.6, dark, 0, 0, 0));
  const barrel = new THREE.Group();
  barrel.position.set(0, 0, -0.4);
  const minigunTube = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.6, 8), steel);
  minigunTube.rotation.x = Math.PI / 2; minigunTube.position.z = -0.6; minigunTube.castShadow = true;
  barrel.add(minigunTube);
  turret.add(barrel);
  body.add(turret);

  // 6. 主旋翼 (Main Rotor)
  const mainRotor = new THREE.Group();
  mainRotor.position.set(0, 2.75, 0.1);
  mainRotor.add(box(0.4, 0.5, 0.4, steel, 0, 0, 0)); // 旋翼轴毂
  for (let i = 0; i < 4; i++) {
    const blade = box(0.24, 0.04, 5.8, mat(0x111113, 0.9, 0.1), 0, 0.18, -2.9);
    const bladeGroup = new THREE.Group();
    bladeGroup.rotation.y = (i / 4) * Math.PI * 2;
    bladeGroup.add(blade);
    mainRotor.add(bladeGroup);
  }
  body.add(mainRotor);

  // 7. 尾旋翼 (Tail Rotor)
  const tailRotor = new THREE.Group();
  tailRotor.position.set(0.38, 2.5, 7.0);
  tailRotor.add(box(0.2, 0.2, 0.2, steel, 0, 0, 0));
  for (let i = 0; i < 2; i++) {
    const blade = box(0.03, 1.4, 0.16, mat(0x111113, 0.9, 0.1), 0, 0, 0);
    blade.rotation.x = i * Math.PI;
    tailRotor.add(blade);
  }
  body.add(tailRotor);

  root.add(body);
  root.position.set(x, 0, z);
  root.rotation.y = yaw;
  scene.add(root);

  return {
    type: "heli", root, body, turret, barrel, wheels: [],
    mainRotor, tailRotor,
    pos: new THREE.Vector3(x, 0, z), vel: new THREE.Vector3(),
    yaw, yawRate: 0, pitch: 0, roll: 0,
    engineRPM: 0, gear: 0, throttle: 0, brake: 0, handbrake: false,
    clutch: 1, steerInput: 0, steerAngle: 0, shiftTimer: 0, engineOn: false,
    collective: 0, cyclicPitch: 0, cyclicRoll: 0, rudder: 0, rotorRPM: 0,
    turretYaw: 0, turretPitch: 0, fireCooldown: 0, rocketCooldown: 0,
    occupied: false, hp: 900, maxHp: 900,
  };
}

function engineTorque(rpm: number, throttle: number): number {
  if (rpm < 100) return 0;
  const r = rpm / VP.peakTorqueRPM;
  let t = r < 1 ? VP.peakTorque * (0.42 + 0.58 * r) : VP.peakTorque * Math.max(0.25, 1 - 0.42 * (r - 1) ** 1.6);
  if (rpm > VP.redline) t *= Math.max(0, 1 - (rpm - VP.redline) / 260);
  return t * throttle - VP.peakTorque * 0.14 * (rpm / VP.maxRPM) * (1 - throttle);
}

export interface VehicleInput {
  throttle: number; brake: number; steer: number;
  handbrake: boolean; shiftUp: boolean; shiftDown: boolean;
  turretYawDelta: number; turretPitchDelta: number;
  // 直升机专属输入
  liftUp?: boolean; liftDown?: boolean;
  pitchInput?: number; rollInput?: number; yawInput?: number;
}

export function updateVehicle(v: Vehicle, dt: number, input: VehicleInput, colliders: THREE.Box3[]) {
  if (v.type === "heli") {
    updateHelicopter(v, dt, input, colliders);
    return;
  }

  // === APC 装甲车物理 ===
  if (!v.engineOn) {
    v.engineRPM = damp(v.engineRPM, 0, 3, dt);
    v.vel.multiplyScalar(Math.max(0, 1 - dt * 1.5));
    applyTransform(v);
    return;
  }

  v.throttle = damp(v.throttle, input.throttle, 9, dt);
  v.brake = damp(v.brake, input.brake, 14, dt);
  v.handbrake = input.handbrake;

  const speed = v.vel.length();
  const speedKph = speed * 3.6;
  const steerLimit = VP.maxSteer * clamp(1 - speedKph / 110, 0.28, 1);
  const targetSteer = input.steer * steerLimit;
  v.steerAngle = damp(v.steerAngle, targetSteer, Math.abs(input.steer) > 0.01 ? VP.steerSpeed : VP.steerReturnSpeed, dt);

  const fwd = new THREE.Vector3(-Math.sin(v.yaw), 0, -Math.cos(v.yaw));
  const right = new THREE.Vector3(Math.cos(v.yaw), 0, -Math.sin(v.yaw));
  const vLong = v.vel.dot(fwd);
  const vLat = v.vel.dot(right);

  v.shiftTimer = Math.max(0, v.shiftTimer - dt);
  v.clutch = damp(v.clutch, v.shiftTimer > 0 ? 0 : 1, v.shiftTimer > 0 ? 18 : 10, dt);

  if (input.shiftUp && v.shiftTimer <= 0 && v.gear < 7) { v.gear++; v.shiftTimer = VP.shiftTime; }
  if (input.shiftDown && v.shiftTimer <= 0 && v.gear > 0) { v.gear--; v.shiftTimer = VP.shiftTime; }

  if (v.shiftTimer <= 0) {
    if (v.gear === 0 && v.throttle > 0.05) { v.gear = 2; v.shiftTimer = 0.2; }
    else if (v.gear >= 2 && v.engineRPM > VP.shiftUpRPM && v.gear < 7) { v.gear++; v.shiftTimer = VP.shiftTime; }
    else if (v.gear > 2 && v.engineRPM < VP.shiftDownRPM) { v.gear--; v.shiftTimer = VP.shiftTime; }
    if (v.gear >= 2 && vLong < 0.5 && input.brake > 0.7 && v.throttle < 0.05) { v.gear = 0; }
  }

  const totalRatio = (VP.gearRatios[v.gear] ?? 0) * VP.finalDrive;
  const wheelAngVel = vLong / VP.wheelRadius;
  let targetRPM = Math.abs(totalRatio) > 0.01 && v.clutch > 0.15
    ? lerp(VP.idleRPM + v.throttle * 900, Math.abs(wheelAngVel * totalRatio) * 60 / (Math.PI * 2), v.clutch)
    : VP.idleRPM + v.throttle * (VP.maxRPM - VP.idleRPM) * 0.85;
  v.engineRPM = damp(v.engineRPM, clamp(targetRPM, VP.idleRPM * 0.7, VP.maxRPM), 6.5, dt);

  const wheelTorque = engineTorque(v.engineRPM, v.throttle) * totalRatio * VP.driveEfficiency * v.clutch;
  let driveForce = wheelTorque / VP.wheelRadius;
  const totalGrip = VP.mass * 9.81 * VP.tireGripLong;
  if (Math.abs(driveForce) > totalGrip) driveForce = Math.sign(driveForce) * totalGrip;
  const slip = clamp(Math.abs(wheelTorque / VP.wheelRadius) / (totalGrip + 1), 0, 2);

  let brakeForce = 0;
  if (v.brake > 0.01) brakeForce += VP.brakeTorque * v.brake / VP.wheelRadius;
  if (v.handbrake) brakeForce += VP.handbrakeTorque / VP.wheelRadius;
  if (Math.abs(vLong) < 0.15 && brakeForce > 0) v.vel.addScaledVector(fwd, -vLong);
  else if (brakeForce > 0) driveForce -= Math.sign(vLong) * Math.min(brakeForce, Math.abs(vLong) * VP.mass / dt);

  const resist = (0.5 * VP.airDensity * VP.dragCoef * VP.frontalArea * speed * speed + VP.rollingResist * VP.mass * 9.81) * (speed > 0.05 ? 1 : 0);
  driveForce -= Math.sign(vLong || 1) * resist;

  const latGripForce = VP.mass * 9.81 * VP.tireGripLat;
  const latForce = -clamp(vLat * VP.mass * 3.2, -latGripForce * (v.handbrake ? 0.35 : 1), latGripForce * (v.handbrake ? 0.35 : 1));

  v.vel.addScaledVector(fwd.clone().multiplyScalar(driveForce / VP.mass).add(right.clone().multiplyScalar(latForce / VP.mass)), dt);

  const vLongNew = v.vel.dot(fwd);
  if (Math.abs(vLongNew) > 0.08) {
    let targetYawRate = (vLongNew * Math.tan(v.steerAngle)) / VP.wheelBase * clamp(1 - (Math.abs(vLongNew) / 26) ** 2 * 0.42, 0.5, 1);
    if (v.handbrake && Math.abs(vLongNew) > 3) targetYawRate *= 1.55;
    v.yawRate = damp(v.yawRate, targetYawRate, 7, dt);
  } else {
    v.yawRate = damp(v.yawRate, 0, 12, dt);
  }
  v.yaw += v.yawRate * dt;

  const gripAlign = clamp(1 - Math.abs(vLat) / 9, 0.12, 1) * (v.handbrake ? 0.45 : 1);
  v.vel.applyQuaternion(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), v.yawRate * dt * gripAlign));

  v.pitch = damp(v.pitch, clamp(-driveForce / VP.mass * 0.011, -0.075, 0.075), 5.5, dt);
  v.roll = damp(v.roll, clamp(v.yawRate * vLongNew * 0.013, -0.1, 0.1), 5.5, dt);

  const prevPos = v.pos.clone();
  v.pos.addScaledVector(v.vel, dt);
  for (const c of colliders) {
    if (v.pos.x + 1.35 > c.min.x && v.pos.x - 1.35 < c.max.x && v.pos.z + 3.3 > c.min.z && v.pos.z - 3.3 < c.max.z && c.max.y > 0.3) {
      v.pos.copy(prevPos); v.vel.multiplyScalar(-0.22); v.yawRate *= 0.3; break;
    }
  }
  v.pos.x = clamp(v.pos.x, -92, 92); v.pos.z = clamp(v.pos.z, -92, 92);

  for (const w of v.wheels) {
    if (w.isFront) {
      const ack = Math.abs(v.steerAngle) > 0.001 ? (w.side === Math.sign(v.steerAngle) ? 1.16 : 0.86) : 1;
      w.steerAngle = damp(w.steerAngle, v.steerAngle * ack, 12, dt);
      w.mesh.rotation.y = w.steerAngle;
    }
    w.spinAngle += (vLongNew / VP.wheelRadius + (slip > 1 ? Math.sign(driveForce) * slip * 3 : 0)) * dt;
    (w.mesh.children[0] as THREE.Mesh).rotation.x = w.spinAngle;
    const bump = Math.sin(performance.now() * 0.004 + w.localPos.z) * clamp(speed / 20, 0, 1) * 0.02;
    w.suspension = damp(w.suspension, 0.5 + bump - v.pitch * w.localPos.z * 0.12, 8, dt);
    w.mesh.position.y = VP.wheelRadius + (w.suspension - 0.5) * VP.suspTravel;
  }

  v.turretYaw = damp(v.turretYaw, v.turretYaw + input.turretYawDelta, 20, dt);
  v.turretPitch = clamp(v.turretPitch + input.turretPitchDelta, -0.22, 0.52); // 大幅增加对地俯角至 0.52 rad (~30度)
  v.turret.rotation.y = v.turretYaw; v.barrel.rotation.x = -v.turretPitch;
  v.fireCooldown = Math.max(0, v.fireCooldown - dt);

  applyTransform(v);
}

/** 直升机真实飞行动力学解算 */
function updateHelicopter(v: Vehicle, dt: number, input: VehicleInput, colliders: THREE.Box3[]) {
  // 1. 发动机与旋翼转速
  if (v.engineOn) {
    v.rotorRPM = damp(v.rotorRPM, HP.maxRotorRPM, 4.5, dt);
  } else {
    v.rotorRPM = damp(v.rotorRPM, 0, 1.5, dt);
  }
  const rotorRatio = v.rotorRPM / HP.maxRotorRPM;

  // 2. 旋翼视觉旋转
  if (v.mainRotor) v.mainRotor.rotation.y += (v.rotorRPM * Math.PI * 2 / 60) * dt;
  if (v.tailRotor) v.tailRotor.rotation.x += (v.rotorRPM * Math.PI * 8 / 60) * dt;

  // 3. 飞行输入处理
  let targetCol = v.collective;
  if (input.liftUp) targetCol += dt * 0.65;
  if (input.liftDown) targetCol -= dt * 0.65;
  v.collective = clamp(targetCol, 0, 1);

  v.cyclicPitch = damp(v.cyclicPitch, clamp(input.pitchInput ?? 0, -1, 1), 6, dt);
  v.cyclicRoll = damp(v.cyclicRoll, clamp(input.rollInput ?? 0, -1, 1), 6, dt);
  v.rudder = damp(v.rudder, clamp(input.yawInput ?? 0, -1, 1), 8, dt);

  // 4. 升力计算 (根据总距和转速)
  // 悬停所需拉力 = mass * 9.81 = HP.maxLiftForce * 0.54
  const liftMag = v.collective * HP.maxLiftForce * (rotorRatio ** 2);
  
  // 地面效应 (Ground Effect - 离地小于3米升力提升15%)
  const agl = Math.max(0, v.pos.y - 0);
  const groundEffect = agl < 3.5 ? 1 + 0.15 * (1 - agl / 3.5) : 1;

  // 5. 姿态倾角 (周期变距导致直升机前后左右倾斜)
  const targetPitch = v.cyclicPitch * HP.cyclicAuthority;
  const targetRoll = -v.cyclicRoll * HP.cyclicAuthority;
  v.pitch = damp(v.pitch, targetPitch, 5, dt);
  v.roll = damp(v.roll, targetRoll, 5, dt);

  // 偏航（尾舵）
  v.yawRate = damp(v.yawRate, -v.rudder * HP.rudderSpeed * (0.3 + 0.7 * rotorRatio), 6, dt);
  v.yaw += v.yawRate * dt;

  // 6. 升力矢量方向分解（由姿态决定）
  const fwd = new THREE.Vector3(-Math.sin(v.yaw), 0, -Math.cos(v.yaw));
  const right = new THREE.Vector3(Math.cos(v.yaw), 0, -Math.sin(v.yaw));
  const up = new THREE.Vector3(0, 1, 0)
    .addScaledVector(fwd, -Math.sin(v.pitch))
    .addScaledVector(right, -Math.sin(v.roll))
    .normalize();

  const totalLift = up.multiplyScalar(liftMag * groundEffect);
  const gravity = new THREE.Vector3(0, -HP.mass * 9.81, 0);

  // 空气阻力
  const speed = v.vel.length();
  const dragMag = 0.5 * 1.225 * HP.dragCoef * HP.frontalArea * speed * speed;
  const drag = v.vel.clone().normalize().multiplyScalar(-dragMag * (speed > 0.1 ? 1 : 0));

  // 合外力加速度
  const accel = totalLift.add(gravity).add(drag).divideScalar(HP.mass);
  v.vel.addScaledVector(accel, dt);

  // 7. 地面碰撞与着陆
  const prevPos = v.pos.clone();
  v.pos.addScaledVector(v.vel, dt);

  if (v.pos.y <= 0) {
    v.pos.y = 0;
    if (v.vel.y < 0) v.vel.y = 0;
    // 着陆后摩擦力与阻尼减速
    v.vel.x = damp(v.vel.x, 0, 4, dt);
    v.vel.z = damp(v.vel.z, 0, 4, dt);
    v.pitch = damp(v.pitch, 0, 6, dt);
    v.roll = damp(v.roll, 0, 6, dt);
    v.yawRate = damp(v.yawRate, 0, 8, dt);
  } else {
    // 空中建筑或掩体碰撞
    for (const c of colliders) {
      if (v.pos.x + 2 > c.min.x && v.pos.x - 2 < c.max.x &&
          v.pos.z + 3 > c.min.z && v.pos.z - 3 < c.max.z &&
          v.pos.y < c.max.y + 1.5 && v.pos.y + 2 > c.min.y) {
        v.pos.copy(prevPos);
        v.vel.multiplyScalar(-0.3);
        break;
      }
    }
  }

  v.pos.x = clamp(v.pos.x, -92, 92);
  v.pos.z = clamp(v.pos.z, -92, 92);

  // 8. 机鼻加特林机枪随视角转动
  v.turretYaw = damp(v.turretYaw, v.turretYaw + input.turretYawDelta, 20, dt);
  v.turretPitch = clamp(v.turretPitch + input.turretPitchDelta, -0.4, 0.2);
  v.turret.rotation.y = v.turretYaw;
  v.barrel.rotation.x = -v.turretPitch;
  v.fireCooldown = Math.max(0, v.fireCooldown - dt);
  if (v.rocketCooldown !== undefined) v.rocketCooldown = Math.max(0, v.rocketCooldown - dt);

  applyTransform(v);
}

function applyTransform(v: Vehicle) {
  v.root.position.set(v.pos.x, v.pos.y, v.pos.z);
  v.root.rotation.set(0, v.yaw, 0);
  v.body.rotation.set(v.pitch, 0, v.roll);
}

export function getVehicleSpeedKph(v: Vehicle): number {
  const fwd = new THREE.Vector3(-Math.sin(v.yaw), 0, -Math.cos(v.yaw));
  return v.vel.dot(fwd) * 3.6;
}

export function getGearLabel(v: Vehicle): string {
  if (!v.engineOn) return "OFF";
  if (v.type === "heli") {
    return v.pos.y > 0.3 ? "AIR" : "GND";
  }
  if (v.gear === 0) return "R";
  if (v.gear === 1) return "N";
  return String(v.gear - 1);
}

/** 驾驶员相机位置 */
export function getDriverCameraPos(v: Vehicle): THREE.Vector3 {
  const isHeli = v.type === "heli";
  const local = isHeli ? new THREE.Vector3(0, 2.4, -0.6) : new THREE.Vector3(-0.55, 2.35, -1.4);
  local.applyAxisAngle(new THREE.Vector3(1, 0, 0), v.pitch);
  local.applyAxisAngle(new THREE.Vector3(0, 0, 1), v.roll);
  local.applyAxisAngle(new THREE.Vector3(0, 1, 0), v.yaw);
  return v.pos.clone().add(local);
}
