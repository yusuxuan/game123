import * as THREE from "three";
import { clamp, damp, lerp, pixelTexture, track } from "./utils";
import { buildWeaponModel, GunParts, WEAPON_ROASTER, WeaponStats } from "./weapons";
import { audio } from "./audio";

/* ------------------------------------------------------------------ */
/*  材质与特制加大加长方块手部骨架                                     */
/* ------------------------------------------------------------------ */
const skinTex = () => pixelTexture("#c99a72", { noise: 0.1 });
const sleeveTex = () => pixelTexture("#1b4d8a", { noise: 0.12 });

function mat(tex: THREE.Texture, rough = 0.85, metal = 0.05) {
  return new THREE.MeshStandardMaterial({ map: tex, roughness: rough, metalness: metal });
}

function box(w: number, h: number, d: number, material: THREE.Material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  m.position.set(x, y, z);
  m.castShadow = false;
  m.receiveShadow = false;
  return m;
}

export interface ArmParts {
  group: THREE.Group;
  forearm: THREE.Group;
  upperArm: THREE.Group;
}

/** 改造版的长袖大臂方块手臂 (Greatly extended Upper Arm length & mass) */
function buildArticulatedArm(mirror: boolean): ArmParts {
  const group = new THREE.Group();
  const skin = mat(skinTex(), 0.9);
  const sleeve = mat(sleeveTex(), 0.92);

  // 小臂与手套 (Forearm & Palm)
  const forearm = new THREE.Group();
  const lowerSleeve = box(0.128, 0.13, 0.128, sleeve, 0, -0.04, 0);
  const hand = box(0.122, 0.17, 0.122, skin, 0, -0.19, 0);
  const thumb = box(0.052, 0.06, 0.052, skin, mirror ? 0.075 : -0.075, -0.16, -0.035);
  forearm.add(lowerSleeve, hand, thumb);

  // 加强霸气的粗实超加大极大臂 (Upper Arm: Length expanded to 0.42!)
  const upperArm = new THREE.Group();
  upperArm.position.set(0, 0.03, 0);
  // 加长延伸方块从后向高挂载
  const upperMesh = box(0.134, 0.42, 0.134, sleeve, 0, 0.22, 0);
  upperArm.add(upperMesh);

  forearm.add(upperArm);
  group.add(forearm);
  return { group, forearm, upperArm };
}

export type MoveState = {
  speed: number;
  sprint: number;
  grounded: boolean;
  posture: number; // 0=站立, 1=下蹲, 2=趴下卧姿
  pitch: number;
  sliding: boolean; // 滑铲判定
};

export class ViewModel {
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  rig = new THREE.Group(); // 主套件
  currentParts: GunParts;
  currentStats: WeaponStats;

  leftArm: ArmParts;
  rightArm: ArmParts;

  // 动力学引擎
  ads = 0;
  wantAds = false;
  private bobT = 0;
  private idleT = 0;
  private swayX = 0;
  private swayY = 0;
  private sprintW = 0;
  private slideW = 0;
  private recoilPos = new THREE.Vector3();
  private recoilVel = new THREE.Vector3();
  private recoilRot = new THREE.Vector3();
  private recoilRotVel = new THREE.Vector3();
  private flashTimer = 0;
  private jumpOffset = 0;

  reloadT = -1;
  inspectT = -1;
  readonly reloadDuration = 1.7; // 战术砸击速换
  readonly inspectDuration = 3.8; // 取断弹匣 + 左右大幅观摩无弹机枪再装回

  // 各种标准战技位置
  private hipPos = new THREE.Vector3(0.13, -0.15, -0.62);
  private hipRot = new THREE.Euler(0.02, -0.07, 0.03);
  private adsPos = new THREE.Vector3();
  private adsRot = new THREE.Euler(0, 0, 0);
  private sprintPos = new THREE.Vector3(0.18, -0.22, -0.56);
  private sprintRot = new THREE.Euler(0.32, 0.64, 0.38);
  // 帅炸炫丽的战术侧旋滑铲枪位置 (Slide Sideways Gun Tilt)
  private slidePos = new THREE.Vector3(0.06, -0.18, -0.52);
  private slideRot = new THREE.Euler(0.1, -0.22, -0.72); // 横倾侧翻 42 度！

  private lPosBase = new THREE.Vector3(-0.24, 0.02, 0.02);
  private rPosBase = new THREE.Vector3(0.12, -0.05, 0.4);
  private lRotBase = new THREE.Vector3(1.495, 0, 0.746);
  private rRotBase = new THREE.Vector3(1.283, 0, -0.403);

  // 切枪动画状态
  private switchAnimT = 0;
  private readonly switchAnimDuration = 0.28;
  // 挥拳动画
  punchAnim = 0;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(60, aspect, 0.01, 15);
    this.leftArm = buildArticulatedArm(false);
    this.rightArm = buildArticulatedArm(true);
    
    // 初始化首个默认步枪
    this.currentStats = WEAPON_ROASTER[0];
    this.currentParts = buildWeaponModel("ar");
    
    this.rig.add(this.currentParts.gun, this.leftArm.group, this.rightArm.group);
    this.scene.add(this.rig);

    // 独立战术级电影布光 (保证手臂与武器高反差亮斑品质)
    const hemi = new THREE.HemisphereLight(0xffffff, 0x334455, 1.3);
    const key = new THREE.DirectionalLight(0xfffae8, 1.8);
    key.position.set(0.6, 1.4, 0.8);
    const fill = new THREE.DirectionalLight(0x7da8ff, 0.6);
    fill.position.set(-0.8, -0.3, 0.4);
    this.scene.add(hemi, key, fill);

    this.updateArmMounts();
  }

  switchWeapon(id: string) {
    if (this.currentParts.id === id) return;
    this.rig.remove(this.currentParts.gun);
    this.currentParts = buildWeaponModel(id);
    this.currentStats = WEAPON_ROASTER.find((w) => w.id === id) ?? WEAPON_ROASTER[0];
    this.rig.add(this.currentParts.gun);
    this.reloadT = -1;
    this.inspectT = -1;
    this.switchAnimT = this.switchAnimDuration;
    this.updateArmMounts();
    audio.switchWeapon();
  }

  private updateArmMounts() {
    this.lPosBase.copy(this.currentParts.leftHandPos);
    this.rPosBase.copy(this.currentParts.rightHandPos);
    this.leftArm.group.position.copy(this.lPosBase);
    this.rightArm.group.position.copy(this.rPosBase);
    this.adsPos.set(0, -(this.currentParts.sightHeight - 0.012), -0.34);
  }

  get busy() {
    return this.reloadT >= 0 || this.inspectT >= 0;
  }

  resize(aspect: number) {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  private reloadSndFlags = { out: false, in: false, rack: false };
  private inspectSndDone = false;

  startReload() {
    if (this.reloadT >= 0) return false;
    this.inspectT = -1;
    this.reloadT = 0;
    this.reloadSndFlags = { out: false, in: false, rack: false };
    return true;
  }

  startInspect() {
    if (this.busy) return;
    this.inspectT = 0;
    this.inspectSndDone = false;
    audio.inspect();
  }

  /** 终极修正版的爆轰实体压枪和武器反冲弹震 */
  fire() {
    const st = this.currentStats;
    const s = lerp(1, 0.65, this.ads);
    
    // 直接暴轰瞬时后移与枪口抬升，撕开平淡
    this.recoilVel.z += st.recoilKickBack * 38 * s;
    this.recoilVel.y += st.recoilKickUp * 0.35 * s;
    this.recoilVel.x += (Math.random() - 0.5) * st.recoilShake * 0.4 * s;

    // 剧烈向大仰角暴击旋扬
    this.recoilRotVel.x -= st.recoilKickUp * 3.8 * s;
    this.recoilRotVel.y += (Math.random() - 0.5) * st.recoilShake * 3.2 * s;
    this.recoilRotVel.z += (Math.random() - 0.5) * st.recoilShake * 3.5 * s;

    this.flashTimer = st.isSniper || st.isShotgun ? 0.09 : 0.06;
    this.currentParts.flash.rotation.z = Math.random() * Math.PI;
    this.currentParts.flash.scale.setScalar((st.isSniper ? 1.4 : 0.9) + Math.random() * 0.5);
    this.inspectT = -1;
  }

  onMouseMove(dx: number, dy: number) {
    this.swayX += dx;
    this.swayY += dy;
  }

  onJump() {
    this.jumpOffset = 0.09; // 更强跃起反推力
  }

  getEjectionTransform() {
    const pos = new THREE.Vector3();
    this.currentParts.ejectionPort.getWorldPosition(pos);
    const dir = new THREE.Vector3(0.85, 0.6, 0.25).normalize();
    dir.applyQuaternion(this.currentParts.gun.getWorldQuaternion(new THREE.Quaternion()));
    return { pos, dir };
  }

  update(dt: number, move: MoveState) {
    const p = this.currentParts;

    /* --- 开镜、冲刺、战术滑铲插值 --- */
    const canAds = this.reloadT < 0 && move.sprint < 0.4 && !move.sliding && move.posture !== 2;
    const adsTarget = this.wantAds && canAds ? 1 : 0;
    this.ads = damp(this.ads, adsTarget, 16, dt);
    
    this.sprintW = damp(this.sprintW, this.reloadT >= 0 || move.sliding || move.posture > 0 ? 0 : move.sprint, 8, dt);
    this.slideW = damp(this.slideW, move.sliding ? 1 : 0, 14, dt);

    /* --- 基础与动态滑铲复合混合 --- */
    const pos = new THREE.Vector3().lerpVectors(this.hipPos, this.adsPos, this.ads);
    const rot = new THREE.Vector3(
      lerp(this.hipRot.x, this.adsRot.x, this.ads),
      lerp(this.hipRot.y, this.adsRot.y, this.ads),
      lerp(this.hipRot.z, this.adsRot.z, this.ads)
    );
    const sw = this.sprintW * (1 - this.ads);
    pos.lerp(this.sprintPos, sw);
    rot.x = lerp(rot.x, this.sprintRot.x, sw);
    rot.y = lerp(rot.y, this.sprintRot.y, sw);
    rot.z = lerp(rot.z, this.sprintRot.z, sw);

    // 叠入炫酷战术侧身横铲 (Slide sideways pose)
    const sW = this.slideW * (1 - this.ads);
    pos.lerp(this.slidePos, sW);
    rot.x = lerp(rot.x, this.slideRot.x, sW);
    rot.y = lerp(rot.y, this.slideRot.y, sW);
    rot.z = lerp(rot.z, this.slideRot.z, sW);

    if (move.posture === 1 && !move.sliding) {
      pos.y -= 0.025 * (1 - this.ads);
      pos.z += 0.02 * (1 - this.ads);
    } else if (move.posture === 2 && !move.sliding) {
      pos.y -= 0.06 * (1 - this.ads);
      pos.z += 0.05 * (1 - this.ads);
      rot.z += 0.12 * (1 - this.ads);
    }

    /* --- 移动摇摆 (bob) --- */
    const moving = move.speed > 0.15 && move.grounded;
    const bobSpeed = lerp(7.5, 12.5, move.sprint);
    if (moving && !move.sliding) this.bobT += dt * bobSpeed * clamp(move.speed / 4.2, 0.4, 1.4);
    const bobAmp = clamp(move.speed / 4.2, 0, 1.35) * lerp(1, 1.95, move.sprint) * lerp(1, 0.22, this.ads) * (1 - this.slideW);
    pos.x += Math.sin(this.bobT) * 0.026 * bobAmp;
    pos.y += (-Math.abs(Math.cos(this.bobT)) * 0.022 + 0.01) * bobAmp;
    pos.z += Math.sin(this.bobT * 2) * 0.008 * bobAmp;
    rot.z += Math.sin(this.bobT) * 0.06 * bobAmp;
    rot.x += Math.cos(this.bobT * 2) * 0.032 * bobAmp;

    /* --- 待机呼吸 --- */
    this.idleT += dt;
    const idleAmp = (1 - clamp(move.speed / 2, 0, 1)) * lerp(1, 0.15, this.ads);
    pos.y += Math.sin(this.idleT * 1.5) * 0.007 * idleAmp;
    rot.x += Math.sin(this.idleT * 1.5 + 0.6) * 0.014 * idleAmp;
    rot.y += Math.sin(this.idleT * 0.9) * 0.018 * idleAmp;

    /* --- 惯性摆差 (Sway) --- */
    this.swayX = damp(this.swayX, 0, 11, dt);
    this.swayY = damp(this.swayY, 0, 11, dt);
    const swayScale = lerp(1, 0.2, this.ads);
    pos.x += clamp(-this.swayX * 0.2, -0.09, 0.09) * swayScale;
    pos.y += clamp(-this.swayY * 0.2, -0.08, 0.08) * swayScale;
    rot.y += clamp(-this.swayX * 0.65, -0.28, 0.28) * swayScale;
    rot.x += clamp(-this.swayY * 0.6, -0.25, 0.25) * swayScale;

    /* --- 跳跃震打 --- */
    this.jumpOffset = damp(this.jumpOffset, move.grounded ? 0 : -0.045, 6, dt);
    pos.y += this.jumpOffset;

    /* --- 强力不被抹平的后坐力弹簧解算 --- */
    const stiff = 200;
    const dampC = 20;
    for (const axis of ["x", "y", "z"] as const) {
      this.recoilVel[axis] += (-stiff * this.recoilPos[axis] - dampC * this.recoilVel[axis]) * dt;
      this.recoilPos[axis] += this.recoilVel[axis] * dt;
      this.recoilRotVel[axis] += (-stiff * this.recoilRot[axis] - dampC * this.recoilRotVel[axis]) * dt;
      this.recoilRot[axis] += this.recoilRotVel[axis] * dt;
    }
    // 全额灌注给画面里的强震物理（后坐力可视化整体加倍猛烈）
    pos.x += this.recoilPos.x * 0.05;
    pos.y += this.recoilPos.y * 0.058;
    pos.z += this.recoilPos.z * 0.075;
    rot.x += this.recoilRot.x * 0.042;
    rot.y += this.recoilRot.y * 0.028;
    rot.z += this.recoilRot.z * 0.03;

    let boltZ = 0.08 + clamp(this.recoilPos.z * 1.8, 0, 5) * 0.025;

    /* --------------------------------------------------------------- */
    /*  战术飞敲暴力空打底换弹 (Reload - 1.7s)                             */
    /* --------------------------------------------------------------- */
    let magY = 0, magX = 0, magZ = 0;
    let magRotX = -0.06, magRotY = 0, magRotZ = 0;
    let magVisible = true;
    let sMagY = 0, sMagX = 0, sMagZ = 0;
    let sMagRotX = -0.06, sMagRotY = 0, sMagRotZ = 0;
    let sMagVisible = false;

    let lArmOverride: THREE.Vector3 | null = null;
    let lArmRotOverride: THREE.Vector3 | null = null;
    let elbowBend = 0;

    if (this.reloadT >= 0) {
      const t = this.reloadT;
      // 换弹机械声按时间节点触发
      if (t >= 0.5 && !this.reloadSndFlags.out) { this.reloadSndFlags.out = true; audio.magOut(); }
      if (t >= 0.78 && !this.reloadSndFlags.in) { this.reloadSndFlags.in = true; audio.magIn(); }
      if (t >= 1.0 && !this.reloadSndFlags.rack) { this.reloadSndFlags.rack = true; audio.boltRack(); }
      const w = track([ [0, 0], [0.2, 1], [1.4, 1], [1.7, 0] ], t);
      pos.x += lerp(0, -0.08, w);
      pos.y += lerp(0, -0.1, w);
      pos.z += lerp(0, 0.05, w);
      rot.x += lerp(0, 0.4, w);
      rot.y += lerp(0, 0.72, w);
      rot.z += lerp(0, -0.42, w);

      const knockJolt = track([ [0.45, 0], [0.5, 1], [0.65, 0] ], t);
      const rackJolt = track([ [0.95, 0], [1.02, 1], [1.2, 0] ], t);
      rot.z -= knockJolt * 0.4;
      pos.x -= knockJolt * 0.05;
      pos.z += rackJolt * 0.06;
      rot.x -= rackJolt * 0.16;
      boltZ += rackJolt * 0.08;

      if (t > 0.49) {
        const dtK = Math.min(1, (t - 0.49) * 3.5);
        magX = dtK * 0.8;
        magY = -dtK * 1.0;
        magRotZ = -dtK * 5.2;
        magVisible = t < 0.82;
      }
      if (t > 0.15 && t < 0.8) {
        sMagVisible = true;
        const ins = track([ [0.15, 0], [0.38, 0.55], [0.49, 0.75], [0.78, 1] ], t);
        sMagX = lerp(-0.28, 0, ins);
        sMagY = lerp(-0.6, 0, ins);
        sMagZ = lerp(0.2, 0, ins);
        sMagRotZ = lerp(0.9, 0, ins);
      } else if (t >= 0.8) {
        magVisible = true;
        magX = magY = magZ = 0;
        magRotX = -0.06;
        magRotY = magRotZ = 0;
      }

      const ox = track([ [0.05, 0], [0.22, 0.08], [0.49, 0.16], [0.8, 0.06], [1.02, 0.12], [1.25, 0.12], [1.7, 0] ], t);
      const oy = track([ [0.05, 0], [0.22, -0.34], [0.49, -0.16], [0.8, -0.02], [1.02, 0.05], [1.25, 0.05], [1.7, 0] ], t);
      const oz = track([ [0.05, 0], [0.22, 0.24], [0.49, 0.16], [0.8, 0.14], [1.02, 0.3], [1.14, 0.38], [1.25, 0.3], [1.7, 0] ], t);
      const orx = track([ [0.05, 0], [0.22, 0.48], [0.49, 0.28], [0.8, 0.1], [1.02, -0.2], [1.7, 0] ], t);
      
      lArmOverride = this.lPosBase.clone().add(new THREE.Vector3(ox, oy, oz));
      lArmRotOverride = new THREE.Vector3(this.lRotBase.x + orx, this.lRotBase.y, this.lRotBase.z - orx * 0.3);
      elbowBend = track([ [0, 0], [0.3, 0.75], [0.8, 0.3], [1.2, 0.5], [1.7, 0] ], t);

      this.reloadT += dt;
      if (this.reloadT > this.reloadDuration) this.reloadT = -1;
    }

    /* --------------------------------------------------------------- */
    /*  全新终极枪支大检视：彻底扯走旧匣 -> 左右颠动大看光杆机枪 -> 回匣 (3.8s) */
    /* --------------------------------------------------------------- */
    if (this.inspectT >= 0) {
      const t = this.inspectT;
      // 检视：抽匣时磁吸金属声 + 塞回撞击声
      if (t >= 0.6 && !this.inspectSndDone) { this.inspectSndDone = true; audio.magOut(); }
      if (t >= 3.2 && this.inspectSndDone) { this.inspectSndDone = false; audio.magIn(); }
      // 全局枪支轻度微抬迎手
      const baseLift = track([ [0, 0], [0.35, 1], [3.3, 1], [3.8, 0] ], t);
      pos.y += lerp(0, 0.02, baseLift);
      pos.z += lerp(0, 0.06, baseLift);

      // 阶段 1 (0 -> 1.0): 强推解离弹匣！把弹匣从中央狂抽放置在屏幕左下前方
      const magDetached = track([ [0.3, 0], [0.65, 1], [2.8, 1], [3.25, 0] ], t);
      if (magDetached > 0) {
        magX = lerp(0, -0.22, magDetached);
        magY = lerp(0, -0.28, magDetached);
        magZ = lerp(0, 0.18, magDetached);
        magRotX = lerp(-0.06, 0.4, magDetached);
        magRotZ = lerp(0, 0.6, magDetached);
      }

      // 阶段 2 (1.0 -> 2.0): 无弹匣枪械大尺度左倾翻覆，尽赏空旷卡井、枪身雕塑与敞阔抛壳眼
      const turnLeft = track([ [0.9, 0], [1.35, 1], [1.75, 1], [2.0, 0] ], t);
      rot.y -= turnLeft * 1.25;
      rot.z -= turnLeft * 0.68;
      pos.x -= turnLeft * 0.05;

      // 阶段 3 (2.0 -> 3.0): 无弹匣枪械凶对右边极度逆倾，细嗅枪床与握背
      const turnRight = track([ [2.0, 0], [2.35, 1], [2.7, 1], [3.0, 0] ], t);
      rot.y += turnRight * 1.32;
      rot.z += turnRight * 0.72;
      pos.x += turnRight * 0.06;

      // 阶段 4 (3.15 -> 3.45): 暴推满电荷新弹匣暴死捅回卡口的剧痛一掷
      const slamBack = track([ [3.1, 0], [3.25, 1], [3.48, 0] ], t);
      pos.y -= slamBack * 0.055;
      rot.x -= slamBack * 0.18;
      rot.z += slamBack * 0.3;

      // 左手死锁跟随刚卸解扣下的大块黄金子弹匣
      const ox = track([ [0.1, 0], [0.5, 0.04], [0.7, -0.05], [2.7, -0.05], [3.25, 0.08], [3.8, 0] ], t);
      const oy = track([ [0.1, 0], [0.5, -0.1], [0.7, -0.24], [2.7, -0.24], [3.25, -0.04], [3.8, 0] ], t);
      const oz = track([ [0.1, 0], [0.5, 0.1], [0.7, 0.25], [2.7, 0.25], [3.25, 0.15], [3.8, 0] ], t);
      const orx = track([ [0.1, 0], [0.5, 0.35], [0.7, 0.7], [2.7, 0.7], [3.25, 0.2], [3.8, 0] ], t);

      lArmOverride = this.lPosBase.clone().add(new THREE.Vector3(ox, oy, oz));
      lArmRotOverride = new THREE.Vector3(this.lRotBase.x + orx, this.lRotBase.y, this.lRotBase.z - orx * 0.35);
      elbowBend = track([ [0, 0], [0.6, 0.65], [2.5, 0.65], [3.3, 0.1], [3.8, 0] ], t);

      this.inspectT += dt;
      if (this.inspectT > this.inspectDuration) this.inspectT = -1;
    }

    /* --- 挥拳动画（向前猛击） --- */
    if (this.punchAnim > 0) {
      this.punchAnim = Math.max(0, this.punchAnim - dt);
      const k = this.punchAnim / 0.35;
      pos.z -= k * 0.32;
      pos.y += k * 0.14;
      rot.z -= k * 0.35;
      rot.x += k * 0.25;
    }

    /* --- 切枪动画（右侧滑入） --- */
    if (this.switchAnimT > 0) {
      this.switchAnimT = Math.max(0, this.switchAnimT - dt);
      const k = this.switchAnimT / this.switchAnimDuration;
      const slide = k * 1.4; // 滑入距离
      pos.x -= slide;
      pos.z += k * 0.3;
      rot.y += k * 0.6;
    }

    /* --- 总合施加 --- */
    this.rig.position.copy(pos);
    this.rig.rotation.set(rot.x, rot.y, rot.z);

    p.bolt.position.z = boltZ;
    if (p.hasMag) {
      p.magazine.position.set(magX, -0.05 + magY, -0.06 + magZ);
      p.magazine.rotation.set(magRotX, magRotY, magRotZ);
      p.magazine.visible = magVisible;
      p.spareMag.position.set(sMagX, -0.05 + sMagY, -0.06 + sMagZ);
      p.spareMag.rotation.set(sMagRotX, sMagRotY, sMagRotZ);
      p.spareMag.visible = sMagVisible;
    }

    // 大手臂自然延深折弯 (Elbow articulation with extended sleeves)
    const targetL = lArmOverride ?? this.lPosBase;
    const targetLR = lArmRotOverride ?? this.lRotBase;
    this.leftArm.group.position.lerp(targetL, 1 - Math.exp(-28 * dt));
    this.leftArm.group.rotation.x = damp(this.leftArm.group.rotation.x, targetLR.x, 28, dt);
    this.leftArm.group.rotation.y = damp(this.leftArm.group.rotation.y, targetLR.y, 28, dt);
    this.leftArm.group.rotation.z = damp(this.leftArm.group.rotation.z, targetLR.z, 28, dt);
    this.leftArm.upperArm.rotation.x = -0.38 - elbowBend * 0.75;
    this.leftArm.upperArm.rotation.z = 0.22 + elbowBend * 0.38;

    this.rightArm.group.rotation.z = damp(this.rightArm.group.rotation.z, this.rRotBase.z + (sw * 0.14) - (sW * 0.25), 14, dt);
    this.rightArm.upperArm.rotation.x = -0.58;
    this.rightArm.upperArm.rotation.z = -0.36;

    /* --- 枪口焰强暴亮孔 --- */
    if (this.flashTimer > 0) {
      this.flashTimer -= dt;
      p.flash.visible = true;
      const light = p.flash.children.find((c) => c instanceof THREE.PointLight) as THREE.PointLight;
      if (light) light.intensity = 15;
    } else {
      p.flash.visible = false;
      const light = p.flash.children.find((c) => c instanceof THREE.PointLight) as THREE.PointLight;
      if (light) light.intensity = 0;
    }
  }
}
