import * as THREE from "three";
import { clamp, damp } from "./utils";
import { Vehicle } from "./vehicle";
import { audio } from "./audio";

export interface CapturePoint {
  id: string; name: string; pos: THREE.Vector3; radius: number;
  progress: number; owner: "none"|"attacker"|"defender"; contested: boolean;
}

export type BotWeaponType = "ar"|"smg"|"sniper"|"shotgun"|"pistol";
export type BotActionState = "stand" | "crouch" | "prone" | "sprint" | "slide" | "dive" | "reload";

export interface BotState {
  id: number; pos: THREE.Vector3; yaw: number; pitch: number;
  vel: THREE.Vector3; hp: number; maxHp: number; alive: boolean;
  team: "attacker"|"defender"; respawnTimer: number;
  fireTimer: number; target: THREE.Vector3|null; alertLevel: number;
  currentWaypoint: number; mesh: THREE.Group;
  weapon: BotWeaponType; inVehicle: Vehicle | null;
  lastShootTime: number; aimError: number;
  // 战术弹匣与动作引擎
  ammo: number; maxAmmo: number;
  actionState: BotActionState; actionTimer: number;
  flashMesh: THREE.Group; flashTimer: number;
  reloadTimer: number;
  bodyPitch: number; bodyRoll: number; bodyOffset: number;
  // ===== 智能战术 AI =====
  hasLOS: boolean;                       // 是否有清晰视线（无遮挡）
  losCheckTimer: number;                 // LOS 检测节流
  lastKnownPos: THREE.Vector3 | null;    // 最后已知敌人位置
  memoryTimer: number;                   // 记忆保持时间
  searchTimer: number;                   // 搜索状态计时
  coverPos: THREE.Vector3 | null;        // 目标掩体位置
  coverTimer: number;                    // 掩体重新评估
  flankDir: number;                      // 包抄方向 (-1 左 / 1 右)
  peekTimer: number;                     // 探头射击节奏
  isPeeking: boolean;                    // 正在探头
  suppressedTimer: number;               // 被压制状态
  reactionDelay: number;                 // 发现敌人后的反应延迟（拟人）
  burstCount: number;                    // 点射连发计数
  burstPause: number;                    // 点射间隔
}

const WAYPOINTS: THREE.Vector3[] = [];
for (let i = 0; i < 30; i++) {
  WAYPOINTS.push(new THREE.Vector3(
    (Math.random() - 0.5) * 160,
    0,
    (Math.random() - 0.5) * 160
  ));
}

/* ==================================================================
   视线遮挡检测 (Line of Sight) —— 修复 AI 穿墙射击
   使用 Slab Method 做射线与 AABB 求交，判断两点之间是否被墙阻挡
   ================================================================== */
const _rayDir = new THREE.Vector3();
const _invDir = new THREE.Vector3();

/** 射线与单个 AABB 相交检测，返回命中距离（未命中返回 Infinity） */
function rayBoxDistance(origin: THREE.Vector3, dir: THREE.Vector3, box: THREE.Box3): number {
  _invDir.set(
    Math.abs(dir.x) < 1e-8 ? 1e8 : 1 / dir.x,
    Math.abs(dir.y) < 1e-8 ? 1e8 : 1 / dir.y,
    Math.abs(dir.z) < 1e-8 ? 1e8 : 1 / dir.z
  );
  let t1 = (box.min.x - origin.x) * _invDir.x;
  let t2 = (box.max.x - origin.x) * _invDir.x;
  let tmin = Math.min(t1, t2), tmax = Math.max(t1, t2);

  t1 = (box.min.y - origin.y) * _invDir.y;
  t2 = (box.max.y - origin.y) * _invDir.y;
  tmin = Math.max(tmin, Math.min(t1, t2));
  tmax = Math.min(tmax, Math.max(t1, t2));

  t1 = (box.min.z - origin.z) * _invDir.z;
  t2 = (box.max.z - origin.z) * _invDir.z;
  tmin = Math.max(tmin, Math.min(t1, t2));
  tmax = Math.min(tmax, Math.max(t1, t2));

  if (tmax < 0 || tmin > tmax) return Infinity;
  return tmin >= 0 ? tmin : tmax;
}

/** 检测 from -> to 之间是否有清晰视线（无墙体遮挡） */
export function hasLineOfSight(from: THREE.Vector3, to: THREE.Vector3, colliders: THREE.Box3[]): boolean {
  _rayDir.copy(to).sub(from);
  const dist = _rayDir.length();
  if (dist < 0.01) return true;
  _rayDir.divideScalar(dist);

  for (const box of colliders) {
    // 快速剔除：包围盒球心距离超过射线长度太多则跳过
    const hitDist = rayBoxDistance(from, _rayDir, box);
    if (hitDist < dist - 0.35) return false; // 被遮挡（留出少量容差避免贴墙误判）
  }
  return true;
}

/** 在 AI 周围寻找可用掩体点（背向敌人的墙体侧面） */
function findCoverPosition(botPos: THREE.Vector3, threatPos: THREE.Vector3, colliders: THREE.Box3[]): THREE.Vector3 | null {
  let best: THREE.Vector3 | null = null;
  let bestScore = -Infinity;
  const searchRadius = 22;

  for (const box of colliders) {
    const cx = (box.min.x + box.max.x) / 2;
    const cz = (box.min.z + box.max.z) / 2;
    const cy = box.max.y;
    if (cy < 0.9) continue; // 太矮无法提供掩护

    const center = new THREE.Vector3(cx, 1.5, cz);
    const distToBot = center.distanceTo(botPos);
    if (distToBot > searchRadius || distToBot < 1.5) continue;

    // 掩体背面：远离威胁的一侧
    const away = center.clone().sub(threatPos); away.y = 0;
    if (away.lengthSq() < 0.01) continue;
    away.normalize();
    const halfX = (box.max.x - box.min.x) / 2;
    const halfZ = (box.max.z - box.min.z) / 2;
    const offset = Math.max(halfX, halfZ) + 0.9;
    const spot = center.clone().addScaledVector(away, offset);
    spot.y = 1.5;

    // 评分：离 AI 近 + 掩体高 + 确实能挡住视线
    const blocked = !hasLineOfSight(spot, threatPos, colliders);
    const score = (blocked ? 60 : 0) + cy * 6 - distToBot * 1.6;
    if (score > bestScore) { bestScore = score; best = spot; }
  }
  return bestScore > 15 ? best : null;
}

export const CAPTURE_POINTS: CapturePoint[] = [
  { id:"A", name:"前线堡垒 Alpha", pos:new THREE.Vector3(-60,0,-60), radius:14, progress:0, owner:"defender", contested:false },
  { id:"B", name:"中央阵地 Bravo", pos:new THREE.Vector3(0,0,0), radius:14, progress:0, owner:"defender", contested:false },
  { id:"C", name:"高地基地 Charlie", pos:new THREE.Vector3(60,0,60), radius:14, progress:0, owner:"defender", contested:false },
];

export function createCapturePointMeshes(scene: THREE.Scene) {
  for (const cp of CAPTURE_POINTS) {
    const ring = new THREE.Mesh(new THREE.RingGeometry(cp.radius-0.8,cp.radius,40),new THREE.MeshBasicMaterial({color:0xffaa00,transparent:true,opacity:.45,side:THREE.DoubleSide}));
    ring.rotation.x=-Math.PI/2;ring.position.copy(cp.pos);ring.position.y=.04;scene.add(ring);
    const pole=new THREE.Mesh(new THREE.CylinderGeometry(.2,.25,7,8),new THREE.MeshStandardMaterial({color:0x888888,metalness:.8}));
    pole.position.copy(cp.pos);pole.position.y=3.5;pole.castShadow=true;scene.add(pole);
    const flag=new THREE.Mesh(new THREE.BoxGeometry(2.2,1.4,.08),new THREE.MeshStandardMaterial({color:0xff4444,roughness:.5}));
    flag.position.set(cp.pos.x+1.2,6.2,cp.pos.z);scene.add(flag);
    const label=new THREE.Mesh(new THREE.BoxGeometry(1.6,1.6,.16),new THREE.MeshBasicMaterial({color:cp.id==="A"?0xff4444:cp.id==="B"?0x44ff44:0x4488ff}));
    label.position.set(cp.pos.x,7.5,cp.pos.z);scene.add(label);
  }
}

/** 建造微缩分体式真枪与枪口焰 */
function buildBotGun(weapon: BotWeaponType): { gun: THREE.Group; flash: THREE.Group } {
  const gun = new THREE.Group();
  const mDark = new THREE.MeshStandardMaterial({ color: 0x1b1e22, roughness: 0.8 });
  const mMet = new THREE.MeshStandardMaterial({ color: 0x444850, roughness: 0.5, metalness: 0.6 });
  const mWood = new THREE.MeshStandardMaterial({ color: 0x5c4529, roughness: 0.9 });
  const box = (w:number,h:number,d:number,mat:THREE.Material,x=0,y=0,z=0) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w,h,d), mat);
    m.position.set(x,y,z); m.castShadow=true; gun.add(m); return m;
  };

  let muzzleZ = -0.5;
  if (weapon === "sniper") {
    box(0.08, 0.1, 0.45, mWood, 0, 0, 0); // 木托身
    box(0.03, 0.03, 0.7, mMet, 0, 0.04, -0.45); // 长狙击管
    box(0.04, 0.04, 0.25, mDark, 0, 0.12, -0.05); // 狙击瞄镜
    muzzleZ = -0.85;
  } else if (weapon === "shotgun") {
    box(0.08, 0.1, 0.4, mWood, 0, -0.02, 0.1);
    box(0.04, 0.04, 0.5, mMet, 0, 0.03, -0.3);
    box(0.035, 0.035, 0.4, mMet, 0, -0.01, -0.28); // 管仓
    muzzleZ = -0.58;
  } else if (weapon === "smg") {
    box(0.07, 0.12, 0.26, mDark, 0, 0, 0);
    box(0.025, 0.025, 0.18, mMet, 0, 0.02, -0.2);
    box(0.04, 0.18, 0.05, mMet, 0, -0.1, -0.05); // 冲锋枪弹匣
    muzzleZ = -0.32;
  } else if (weapon === "pistol") {
    box(0.05, 0.08, 0.18, mMet, 0, 0, 0);
    box(0.02, 0.02, 0.1, mDark, 0, 0.02, -0.12);
    muzzleZ = -0.2;
  } else {
    // 默认 AR 突击步枪
    box(0.08, 0.1, 0.38, mDark, 0, 0, 0);
    box(0.03, 0.03, 0.35, mMet, 0, 0.02, -0.35); // 枪管
    box(0.05, 0.18, 0.07, mDark, 0, -0.1, -0.05); // 步枪弹匣
    box(0.03, 0.03, 0.08, mMet, 0, 0.08, 0); // 瞄准缺口
    muzzleZ = -0.55;
  }

  // 构建十字黄色战术枪口焰
  const flash = new THREE.Group();
  const fMat = new THREE.MeshBasicMaterial({ color: 0xffd25a, wireframe: false });
  for (let i = 0; i < 2; i++) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(0.35, 0.35), fMat);
    p.rotation.z = (i * Math.PI) / 2;
    flash.add(p);
  }
  flash.position.set(0, 0.02, muzzleZ);
  flash.visible = false;
  gun.add(flash);

  return { gun, flash };
}

function createBotMesh(team: "attacker"|"defender", weapon: BotWeaponType): { mesh: THREE.Group; flash: THREE.Group } {
  const g = new THREE.Group();
  const skinCol = team === "attacker" ? 0xcc4444 : 0x4488cc;
  const bodyCol = team === "attacker" ? 0x882222 : 0x224488;
  const mat = (c: number) => new THREE.MeshStandardMaterial({ color: c, roughness: .8 });
  const part = (w:number, h:number, d:number, c:number, x:number, y:number, z:number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(c));
    m.position.set(x, y, z); m.castShadow = true; g.add(m); return m;
  };
  part(0.5, 0.5, 0.5, skinCol, 0, 1.55, 0);       // [0] 头
  part(0.55, 0.7, 0.3, bodyCol, 0, 1.05, 0);      // [1] 身体
  part(0.22, 0.7, 0.22, 0x333355, -0.14, 0.35, 0);// [2] 左腿
  part(0.22, 0.7, 0.22, 0x333355, 0.14, 0.35, 0); // [3] 右腿
  part(0.2, 0.6, 0.2, bodyCol, -0.38, 1.05, 0);   // [4] 左臂
  part(0.2, 0.6, 0.2, bodyCol, 0.38, 1.05, 0);    // [5] 右臂

  // 装备分体实体微缩武器
  const { gun, flash } = buildBotGun(weapon);
  gun.position.set(0.38, 1.05, -0.35);
  g.add(gun);                                     // [6] 枪械

  return { mesh: g, flash };
}

export function spawnBots(scene: THREE.Scene, count: number, team: "attacker"|"defender"): BotState[] {
  const bots: BotState[] = [];
  const weapons: BotWeaponType[] = ["ar", "ar", "smg", "smg", "sniper", "shotgun", "pistol"];
  for (let i = 0; i < count; i++) {
    const weapon = weapons[i % weapons.length];
    const { mesh, flash } = createBotMesh(team, weapon);
    const spawnX = (team === "attacker" ? -80 : 80) + (Math.random() - 0.5) * 24;
    const spawnZ = (team === "attacker" ? -80 : 80) + (Math.random() - 0.5) * 24;
    mesh.position.set(spawnX, 0, spawnZ);
    scene.add(mesh);
    const maxAmmo = weapon === "sniper" ? 5 : weapon === "shotgun" ? 8 : weapon === "smg" ? 35 : weapon === "pistol" ? 7 : 30;
    bots.push({
      id: i, pos: new THREE.Vector3(spawnX, 1.5, spawnZ), yaw: 0, pitch: 0,
      vel: new THREE.Vector3(), hp: 100, maxHp: 100, alive: true, team,
      respawnTimer: 0, fireTimer: 0, target: null, alertLevel: 0,
      currentWaypoint: Math.floor(Math.random() * WAYPOINTS.length), mesh,
      weapon, inVehicle: null, lastShootTime: 0, aimError: 0,
      ammo: maxAmmo, maxAmmo, actionState: "stand", actionTimer: 0,
      flashMesh: flash, flashTimer: 0, reloadTimer: 0,
      bodyPitch: 0, bodyRoll: 0, bodyOffset: 0,
      hasLOS: false, losCheckTimer: Math.random() * 0.15,
      lastKnownPos: null, memoryTimer: 0, searchTimer: 0,
      coverPos: null, coverTimer: 0,
      flankDir: Math.random() < 0.5 ? -1 : 1,
      peekTimer: 0, isPeeking: false, suppressedTimer: 0,
      reactionDelay: 0, burstCount: 0, burstPause: 0,
    });
  }
  return bots;
}

export function updateBots(
  bots: BotState[], dt: number, playerPos: THREE.Vector3, playerAlive: boolean,
  capturePoints: CapturePoint[], colliders: THREE.Box3[], _scene: THREE.Scene,
  vehicles: Vehicle[] = []
) {
  for (const b of bots) {
    if (!b.alive) {
      b.respawnTimer -= dt;
      b.mesh.visible = false;
      if (b.inVehicle) { b.inVehicle.occupied = false; b.inVehicle = null; }
      if (b.respawnTimer <= 0) {
        b.alive = true; b.hp = b.maxHp; b.ammo = b.maxAmmo;
        b.pos.set((b.team==="attacker"?-80:80)+(Math.random()-.5)*24, 1.5, (b.team==="attacker"?-80:80)+(Math.random()-.5)*24);
        b.mesh.visible = true;
      }
      continue;
    }

    // ===== 枪口焰消退 =====
    if (b.flashTimer > 0) {
      b.flashTimer -= dt;
      b.flashMesh.visible = true;
      b.flashMesh.rotation.z = Math.random() * Math.PI;
    } else {
      b.flashMesh.visible = false;
    }

    // ===== 自动驾驶载具 =====
    if (!b.inVehicle) {
      for (const v of vehicles) {
        if (v.occupied || v.hp <= 0) continue;
        if (b.pos.distanceTo(v.pos) < 22 && Math.random() < 0.04) {
          b.inVehicle = v; v.occupied = true; v.engineOn = true; break;
        }
      }
    }
    if (b.inVehicle) {
      const v = b.inVehicle; b.mesh.visible = false; b.pos.copy(v.pos); b.pos.y += 1.5;
      let goalPos: THREE.Vector3;
      if (b.team === "attacker") { const un = capturePoints.find(c => c.owner !== "attacker"); goalPos = un ? un.pos.clone() : WAYPOINTS[b.currentWaypoint].clone(); }
      else { const on = capturePoints.find(c => c.owner === "defender"); goalPos = on ? on.pos.clone() : WAYPOINTS[b.currentWaypoint].clone(); }
      const toG = goalPos.clone().sub(v.pos); const dG = toG.length(); const ty = Math.atan2(-toG.x, -toG.z);
      let yd = ty - v.yaw; while (yd > Math.PI) yd -= Math.PI * 2; while (yd < -Math.PI) yd += Math.PI * 2;
      if (v.type === "apc") { v.throttle = dG > 12 ? 1 : 0.3; v.brake = dG < 6 ? 1 : 0; v.steerAngle = clamp(yd * 1.5, -0.5, 0.5); }
      else if (v.type === "heli") { v.collective = dG > 18 ? 0.68 : 0.52; v.cyclicPitch = clamp(Math.cos(yd) * 0.6, -0.8, 0.8); v.cyclicRoll = clamp(-Math.sin(yd) * 0.6, -0.8, 0.8); v.rudder = clamp(-yd * 1.2, -1, 1); }
      const tp = playerPos.clone().sub(v.pos);
      if (playerAlive && tp.length() < 80) {
        v.turretYaw = Math.atan2(-tp.x, -tp.z) - v.yaw; v.turretPitch = clamp((tp.y - v.pos.y) / tp.length(), -0.2, 0.3);
        if (v.fireCooldown <= 0 && Math.random() < 0.12) { v.fireCooldown = v.type === "heli" ? 0.08 : 1.8; }
      }
      continue;
    } else b.mesh.visible = true;

    // ===== 步区与目标选择 =====
    let goalPos: THREE.Vector3;
    if (b.team === "attacker") { const un = capturePoints.find(c => c.owner !== "attacker"); goalPos = un ? un.pos.clone() : WAYPOINTS[b.currentWaypoint].clone(); }
    else { const on = capturePoints.find(c => c.owner === "defender"); goalPos = on ? on.pos.clone() : WAYPOINTS[b.currentWaypoint].clone(); }
    goalPos.y = 1.5;

    let prefRange = b.weapon === "sniper" ? 85 : b.weapon === "shotgun" ? 12 : b.weapon === "smg" ? 18 : 30;
    const tp = playerPos.clone().sub(b.pos); const dP = tp.length();
    const maxRange = b.weapon === "sniper" ? 110 : 55;

    /* ============================================================
       感知系统：视野角度 + 距离 + 真实视线遮挡射线检测（防穿墙）
       ============================================================ */
    b.losCheckTimer -= dt;
    if (b.losCheckTimer <= 0) {
      b.losCheckTimer = 0.12 + Math.random() * 0.08; // 每 ~0.15s 检测一次，节流性能
      if (playerAlive && dP < maxRange) {
        const fwd = new THREE.Vector3(-Math.sin(b.yaw), 0, -Math.cos(b.yaw));
        const inFov = fwd.dot(tp.clone().normalize()) > 0.25 || dP < 15;
        if (inFov) {
          // 从 AI 眼部（1.6m）射向玩家胸部（1.2m）做遮挡检测
          const eye = new THREE.Vector3(b.pos.x, 1.6 + b.bodyOffset, b.pos.z);
          const tgt = new THREE.Vector3(playerPos.x, playerPos.y - 0.5, playerPos.z);
          b.hasLOS = hasLineOfSight(eye, tgt, colliders);
        } else b.hasLOS = false;
      } else b.hasLOS = false;
    }

    const seePlayer = b.hasLOS;

    /* ============================================================
       记忆系统：失去视线后仍记住最后位置并前往搜索（拟人化）
       ============================================================ */
    if (seePlayer) {
      b.alertLevel = Math.min(1, b.alertLevel + dt * 2.8);
      b.lastKnownPos = playerPos.clone();
      b.memoryTimer = 6.0;   // 记忆保持 6 秒
      b.searchTimer = 0;
      // 首次发现敌人的拟人反应延迟
      if (b.reactionDelay <= 0 && b.alertLevel < 0.35) b.reactionDelay = 0.18 + Math.random() * 0.28;
    } else {
      b.alertLevel = Math.max(0, b.alertLevel - dt * 0.55);
      b.memoryTimer = Math.max(0, b.memoryTimer - dt);
      if (b.memoryTimer <= 0) b.lastKnownPos = null;
      else b.searchTimer += dt;
    }
    b.reactionDelay = Math.max(0, b.reactionDelay - dt);

    /* =========================================================
       智能战术动作状态机（Sprint / Slide / Dive / Prone / Crouch）
       ========================================================= */
    b.actionTimer = Math.max(0, b.actionTimer - dt);
    b.reloadTimer = Math.max(0, b.reloadTimer - dt);

    if (b.reloadTimer > 0) {
      b.actionState = "reload";
    } else if (b.ammo <= 0) {
      b.reloadTimer = 1.8;
      b.ammo = b.maxAmmo;
      audio.magOut(); // 近中距会听到换弹声
      b.actionState = "reload";
    } else if (b.actionTimer <= 0) {
      if (seePlayer && b.alertLevel > 0.6) {
        if (b.hp < 35) {
          // 严重重创：立即凌空扑倒(Dive)进入卧击(Prone)或屈膝潜伏
          if (Math.random() < 0.45) { b.actionState = "dive"; b.actionTimer = 0.8; }
          else { b.actionState = "crouch"; b.actionTimer = 2.0; }
        } else if (b.weapon === "sniper") {
          // 狙击手极高几率伏地瞄杀 (Prone)
          b.actionState = Math.random() < 0.65 ? "prone" : "crouch"; b.actionTimer = 3.0;
        } else if (dP > 18 && dP < 40 && Math.random() < 0.35) {
          // 突进过程中施展炫酷战术滑铲 (Slide)！
          b.actionState = "slide"; b.actionTimer = 0.75;
        } else if (dP < 15) {
          // 贴脸遭遇：半数走位半数蹲打
          b.actionState = Math.random() < 0.5 ? "crouch" : "stand"; b.actionTimer = 1.2;
        } else {
          b.actionState = "sprint"; b.actionTimer = 1.5;
        }
      } else if (b.memoryTimer > 0) {
        // 失去视线：谨慎搜索推进
        b.actionState = b.searchTimer < 1.2 ? "crouch" : "stand"; b.actionTimer = 1.0;
      } else {
        b.actionState = dP > 40 ? "sprint" : "stand"; b.actionTimer = 1.5;
      }
    }

    /* ============================================================
       智能导航决策：掩体规避 / 侧翼包抄 / 记忆搜索 / 撤退回血
       ============================================================ */
    b.coverTimer = Math.max(0, b.coverTimer - dt);
    b.peekTimer = Math.max(0, b.peekTimer - dt);
    b.suppressedTimer = Math.max(0, b.suppressedTimer - dt);

    let navTarget: THREE.Vector3;

    if (seePlayer && b.alertLevel > 0.5) {
      // ---- 有视线：根据血量与距离选择战术 ----
      if (b.hp < 40) {
        // 【残血找掩体】重新评估掩体位置
        if (b.coverTimer <= 0 || !b.coverPos) {
          b.coverTimer = 2.2;
          b.coverPos = findCoverPosition(b.pos, playerPos, colliders);
        }
        navTarget = b.coverPos
          ? b.coverPos.clone()
          : b.pos.clone().add(b.pos.clone().sub(playerPos).normalize().multiplyScalar(16));
        b.suppressedTimer = 1.2;
      } else if (b.weapon === "sniper" && dP < 45) {
        // 【狙击手拉开距离】太近则后撤到最佳射程
        navTarget = b.pos.clone().add(b.pos.clone().sub(playerPos).normalize().multiplyScalar(22));
      } else if (b.weapon === "shotgun" || b.weapon === "smg") {
        // 【近战武器包抄突进】绕侧翼而非直冲正面
        const toP = playerPos.clone().sub(b.pos); toP.y = 0; toP.normalize();
        const side = new THREE.Vector3(-toP.z, 0, toP.x).multiplyScalar(b.flankDir * Math.min(12, dP * 0.45));
        navTarget = playerPos.clone().add(side);
        if (Math.random() < 0.004) b.flankDir *= -1; // 偶尔换边
      } else if (dP < prefRange * 0.55) {
        // 【距离过近】后撤到理想交战距离
        navTarget = b.pos.clone().add(b.pos.clone().sub(playerPos).normalize().multiplyScalar(12));
      } else if (dP > prefRange * 1.4) {
        // 【距离过远】推进接敌，带侧向偏移避免直线送死
        const toP = playerPos.clone().sub(b.pos); toP.y = 0; toP.normalize();
        const side = new THREE.Vector3(-toP.z, 0, toP.x).multiplyScalar(b.flankDir * 6);
        navTarget = playerPos.clone().add(side);
      } else {
        // 【理想距离】保持位置，小幅横向游走对枪
        const toP = playerPos.clone().sub(b.pos); toP.y = 0; toP.normalize();
        const side = new THREE.Vector3(-toP.z, 0, toP.x).multiplyScalar(b.flankDir * 5);
        navTarget = b.pos.clone().add(side);
        if (Math.random() < 0.008) b.flankDir *= -1;
      }
    } else if (b.memoryTimer > 0 && b.lastKnownPos) {
      // ---- 失去视线：前往最后已知位置搜索 ----
      const lk = b.lastKnownPos.clone();
      if (b.pos.distanceTo(lk) < 4) {
        // 到达后向四周扩散搜索
        const ang = b.searchTimer * 1.4;
        navTarget = lk.add(new THREE.Vector3(Math.cos(ang) * 9, 0, Math.sin(ang) * 9));
      } else navTarget = lk;
    } else {
      // ---- 无接触：执行据点任务 ----
      navTarget = goalPos;
      b.coverPos = null;
    }
    navTarget.y = 1.5;
    navTarget.x = clamp(navTarget.x, -90, 90);
    navTarget.z = clamp(navTarget.z, -90, 90);

    const toN = navTarget.clone().sub(b.pos); const dN = toN.length();

    // ===== 智能转向：交战时始终面向敌人（可侧身走位对枪），否则朝移动方向 =====
    let faceTarget: THREE.Vector3;
    if (seePlayer && b.alertLevel > 0.45) faceTarget = playerPos;          // 有视线：瞄准敌人
    else if (b.memoryTimer > 0 && b.lastKnownPos) faceTarget = b.lastKnownPos; // 搜索：面向最后位置
    else faceTarget = navTarget;                                            // 巡逻：朝路径

    const toF = faceTarget.clone().sub(b.pos);
    const ty = Math.atan2(-toF.x, -toF.z); let yd = ty - b.yaw;
    while (yd > Math.PI) yd -= Math.PI * 2; while (yd < -Math.PI) yd += Math.PI * 2;
    // 交战时转向更快（急速甩枪），巡逻时平缓
    const turnSpeed = seePlayer ? 7.5 : 3.5;
    b.yaw += clamp(yd, -turnSpeed * dt, turnSpeed * dt);

    let spd = 4.8;
    if (b.actionState === "slide" || b.actionState === "dive") spd = 10.5;
    else if (b.actionState === "sprint") spd = 6.8;
    else if (b.actionState === "crouch") spd = 2.4;
    else if (b.actionState === "prone" || b.actionState === "reload") spd = 0.8;

    if (dN > 2.0) {
      // 移动方向独立于朝向：可以边侧移边瞄准（真实战术走位）
      const moveDir = toN.clone(); moveDir.y = 0; moveDir.normalize();
      b.vel.x = damp(b.vel.x, moveDir.x * spd, 9, dt);
      b.vel.z = damp(b.vel.z, moveDir.z * spd, 9, dt);
    } else {
      b.vel.x = damp(b.vel.x, 0, 8, dt); b.vel.z = damp(b.vel.z, 0, 8, dt);
      if (!seePlayer && b.memoryTimer <= 0) b.currentWaypoint = (b.currentWaypoint + 1) % WAYPOINTS.length;
    }

    b.pos.x += b.vel.x * dt; b.pos.z += b.vel.z * dt;
    for (const c of colliders) {
      const feet = b.pos.y - 1.5;
      if (feet >= c.max.y - 0.15) continue;
      if (b.pos.x > c.min.x - 0.45 && b.pos.x < c.max.x + 0.45 && b.pos.z > c.min.z - 0.45 && b.pos.z < c.max.z + 0.45 && b.pos.y - 1.5 < c.max.y) {
        const dx = b.pos.x - (c.min.x + c.max.x) / 2; const dz = b.pos.z - (c.min.z + c.max.z) / 2;
        if (Math.abs(dx) > Math.abs(dz)) b.pos.x = dx > 0 ? c.max.x + 0.46 : c.min.x - 0.46;
        else b.pos.z = dz > 0 ? c.max.z + 0.46 : c.min.z - 0.46;
      }
    }
    b.pos.x = clamp(b.pos.x, -92, 92); b.pos.z = clamp(b.pos.z, -92, 92);

    /* ============================================================
       开火系统：必须有清晰视线 + 反应延迟 + 战术点射节奏
       ============================================================ */
    b.fireTimer -= dt;
    b.burstPause = Math.max(0, b.burstPause - dt);

    const canEngage =
      seePlayer &&                          // 必须真正看得见（已通过射线遮挡检测）
      b.hasLOS &&                           // 双重确认无墙体阻挡
      dP < maxRange &&
      b.alertLevel > 0.5 &&
      b.reactionDelay <= 0 &&               // 拟人反应延迟结束
      b.burstPause <= 0 &&                  // 点射间歇结束
      b.actionState !== "reload" &&
      b.actionState !== "sprint" &&
      b.actionState !== "dive" &&           // 飞扑途中无法射击
      b.actionState !== "slide";            // 滑铲途中无法射击

    if (canEngage && b.fireTimer <= 0) {
      // 各武器射速
      if (b.weapon === "sniper") b.fireTimer = 1.5 + Math.random() * 0.7;
      else if (b.weapon === "shotgun") b.fireTimer = 0.75 + Math.random() * 0.45;
      else if (b.weapon === "smg") b.fireTimer = 0.1 + Math.random() * 0.06;
      else if (b.weapon === "pistol") b.fireTimer = 0.32 + Math.random() * 0.2;
      else b.fireTimer = 0.13 + Math.random() * 0.08;

      // 战术点射：连发数发后短暂停顿（拟人，不会无脑扫射）
      b.burstCount++;
      const burstLimit = b.weapon === "smg" ? 8 : b.weapon === "ar" ? 5 : b.weapon === "pistol" ? 3 : 1;
      if (b.burstCount >= burstLimit) {
        b.burstCount = 0;
        b.burstPause = b.weapon === "sniper" ? 0.9 + Math.random() * 0.8 : 0.35 + Math.random() * 0.45;
      }

      b.target = playerPos.clone();
      // 瞄准误差：移动中/远距离更差，蹲趴更准
      let errScale = 1.0;
      if (b.actionState === "prone") errScale = 0.45;
      else if (b.actionState === "crouch") errScale = 0.65;
      if (b.vel.lengthSq() > 9) errScale *= 1.8;
      errScale *= 0.6 + (dP / maxRange) * 0.9;
      b.aimError = (Math.random() - 0.5) * 0.22 * errScale;

      b.lastShootTime = performance.now();
      b.ammo--;
      b.flashTimer = 0.07;
      if (dP < 40) audio.shoot(b.weapon);
    }

    // 失去视线立刻停火（关键：防止穿墙打人）
    if (!b.hasLOS) { b.target = null; b.burstCount = 0; }

    /* =========================================================
       AI 骨骼形态与姿态动作渲染 (Model Pose Transformation)
       ========================================================= */
    let tgtPitch = 0, tgtRoll = 0, tgtOffset = 0;
    if (b.actionState === "prone" || b.actionState === "dive") {
      tgtPitch = -Math.PI / 2; // 身体平俯在地上！
      tgtOffset = -0.75;
    } else if (b.actionState === "crouch") {
      tgtOffset = -0.4;
    } else if (b.actionState === "slide") {
      tgtRoll = 0.45; // 身体大幅横倾滑铲！
      tgtOffset = -0.45;
    } else if (b.actionState === "sprint") {
      tgtPitch = 0.28; // 破风向前探奔！
    }
    b.bodyPitch = damp(b.bodyPitch, tgtPitch, 10, dt);
    b.bodyRoll = damp(b.bodyRoll, tgtRoll, 10, dt);
    b.bodyOffset = damp(b.bodyOffset, tgtOffset, 10, dt);

    b.mesh.position.set(b.pos.x, b.bodyOffset, b.pos.z);
    b.mesh.rotation.set(b.bodyPitch, b.yaw, b.bodyRoll);
    b.mesh.rotation.order = "YXZ";

    const wg = performance.now() * (b.actionState === "sprint" ? 0.015 : 0.008);
    const ls = (b.vel.lengthSq() > 1 && b.actionState !== "prone" && b.actionState !== "slide") ? Math.sin(wg) * 0.6 : 0;
    if (b.mesh.children[2]) (b.mesh.children[2] as THREE.Mesh).rotation.x = ls;
    if (b.mesh.children[3]) (b.mesh.children[3] as THREE.Mesh).rotation.x = -ls;

    // 换弹动作：抬枪转动
    if (b.mesh.children[6]) {
      const gunGroup = b.mesh.children[6] as THREE.Group;
      if (b.actionState === "reload") {
        gunGroup.rotation.z = damp(gunGroup.rotation.z, 0.8, 12, dt);
        gunGroup.rotation.x = damp(gunGroup.rotation.x, 0.4, 12, dt);
      } else {
        gunGroup.rotation.set(0, 0, 0);
      }
    }
  }
}

export function updateCapturePoints(
  points: CapturePoint[], playerPos: THREE.Vector3, playerTeam: "attacker"|"defender",
  bots: BotState[], dt: number
): { captured: string | null; lost: string | null } {
  let captured: string | null = null, lost: string | null = null;
  for (const cp of points) {
    const pD = new THREE.Vector2(playerPos.x - cp.pos.x, playerPos.z - cp.pos.z).length();
    const pI = pD < cp.radius; let aI = pI && playerTeam === "attacker" ? 1 : 0; let dI = pI && playerTeam === "defender" ? 1 : 0;
    for (const b of bots) { if (!b.alive) continue; const d = new THREE.Vector2(b.pos.x - cp.pos.x, b.pos.z - cp.pos.z).length(); if (d < cp.radius) { if (b.team === "attacker") aI++; else dI++; } }
    cp.contested = aI > 0 && dI > 0;
    if (!cp.contested) {
      if (aI > 0 && cp.owner !== "attacker") { cp.progress += dt * 0.08 * aI; if (cp.progress >= 1) { cp.owner = "attacker"; cp.progress = 0; captured = cp.id; } }
      else if (dI > 0 && cp.owner !== "defender") { cp.progress += dt * 0.08 * dI; if (cp.progress >= 1) { cp.owner = "defender"; cp.progress = 0; lost = cp.id; } }
      else cp.progress = Math.max(0, cp.progress - dt * 0.04);
    }
  }
  return { captured, lost };
}

export function checkBotHit(bots: BotState[], origin: THREE.Vector3, dir: THREE.Vector3, range: number): BotState | null {
  let closest: BotState | null = null, closestD = range;
  for (const b of bots) {
    if (!b.alive || b.inVehicle) continue;
    const tb = b.pos.clone().sub(origin); const t = tb.dot(dir);
    if (t < 0 || t > closestD) continue;
    const p = tb.clone().sub(dir.clone().multiplyScalar(t)).length();
    if (p < 0.65) { closest = b; closestD = t; }
  }
  return closest;
}

/**
 * 计算 AI 对玩家造成的伤害
 * 关键修复：必须传入 colliders 并重新验证视线，彻底杜绝穿墙伤害
 */
export function getBotDamageToPlayer(
  bots: BotState[], playerPos: THREE.Vector3, colliders: THREE.Box3[] = []
): number {
  let dmg = 0;
  for (const b of bots) {
    if (!b.alive || !b.target) continue;
    // 这些动作状态下无法开火
    if (b.actionState === "reload" || b.actionState === "sprint" ||
        b.actionState === "dive" || b.actionState === "slide") continue;
    // 必须持有清晰视线标记
    if (!b.hasLOS) continue;

    const dist = b.pos.distanceTo(playerPos);
    const maxRange = b.weapon === "sniper" ? 110 : 55;
    if (dist > maxRange) continue;

    // ===== 二次视线验证（防止 AI 移动后墙体遮挡未及时更新） =====
    if (colliders.length > 0) {
      const eye = new THREE.Vector3(b.pos.x, 1.6 + b.bodyOffset, b.pos.z);
      const tgt = new THREE.Vector3(playerPos.x, playerPos.y - 0.5, playerPos.z);
      if (!hasLineOfSight(eye, tgt, colliders)) {
        b.hasLOS = false; b.target = null;
        continue; // 被墙挡住 -> 完全不造成伤害
      }
    }

    let hitChance: number; let baseDmg: number;
    switch (b.weapon) {
      case "sniper": hitChance = 0.68; baseDmg = 3.8; break;
      case "shotgun": hitChance = dist < 14 ? 0.7 : 0.05; baseDmg = 2.2; break;
      case "smg": hitChance = 0.38; baseDmg = 0.5; break;
      case "pistol": hitChance = 0.42; baseDmg = 1.4; break;
      default: hitChance = 0.45; baseDmg = 0.8;
    }
    // 距离衰减
    hitChance *= clamp(1 - (dist / maxRange) * 0.4, 0.3, 1);
    // 姿态加成：趴射最准，蹲射次之，移动中变差
    if (b.actionState === "prone") hitChance *= 1.3;
    else if (b.actionState === "crouch") hitChance *= 1.15;
    if (b.vel.lengthSq() > 9) hitChance *= 0.6;
    // 瞄准误差影响
    hitChance *= clamp(1 - Math.abs(b.aimError) * 2.2, 0.35, 1);

    if (Math.random() < 0.45 && Math.random() < hitChance) {
      dmg += baseDmg * (0.8 + Math.random() * 0.4);
    }
    if (Math.random() < 0.12) b.target = null;
  }
  return dmg;
}
