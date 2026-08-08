import * as THREE from "three";
import { clamp, damp, lerp } from "./utils";
import { createWorld, World } from "./world";
import { ViewModel } from "./viewmodel";
import { WEAPON_ROASTER, WeaponStats } from "./weapons";
import { audio } from "./audio";
import { BotState, CapturePoint, CAPTURE_POINTS, spawnBots, updateBots, updateCapturePoints, checkBotHit, getBotDamageToPlayer, createCapturePointMeshes } from "./bot";
import { Vehicle, createVehicle, createHelicopter, updateVehicle, getVehicleSpeedKph, getGearLabel, getDriverCameraPos, VP } from "./vehicle";

export type GameMode = "practice" | "bot_attack" | "bot_defend";

export interface SpawnPointInfo { id: string; name: string; x: number; z: number; }

const SPAWN_POINTS_TRENCH: SpawnPointInfo[] = [
  { id: "sp1", name: "北侧主基地", x: -78, z: -78 },
  { id: "sp2", name: "西侧前哨哨所", x: -64, z: 12 },
  { id: "sp3", name: "中央高地阵地", x: 0, z: -36 },
  { id: "sp4", name: "东侧丛林掩体", x: 60, z: -22 },
  { id: "sp5", name: "南侧防线堡垒", x: 52, z: 70 },
];
const SPAWN_POINTS_RANGE: SpawnPointInfo[] = [
  { id: "sp1", name: "中央射击位", x: 0, z: 18 },
  { id: "sp2", name: "左侧射击位", x: -16, z: 16 },
  { id: "sp3", name: "右侧射击位", x: 16, z: 16 },
  { id: "sp4", name: "后排高台位", x: -14, z: 24 },
];

export interface HudState {
  currentWeapon: WeaponStats; allWeapons: WeaponStats[];
  ammo: number; reserve: number; score: number; hits: number; shots: number;
  reloading: boolean; ads: number; sprint: number; sliding: boolean; spread: number;
  fps: number; locked: boolean; hitMarker: number; posture: number; partCount: number;
  gameMode: GameMode; playerHp: number; playerMaxHp: number;
  capturePoints: CapturePoint[]; roundTime: number;
  botsAlive: number; botsTotal: number; gameOver: boolean; gameResult: string;
  playerDead: boolean; respawnTimer: number;
  diving: boolean; damageFlash: number;
  hitDirection: "front" | "back" | "left" | "right" | null;
  hitDirectionTimer: number;
  botQueueLeft: number;
  // 部署阶段
  deployed: boolean; spawnPoints: SpawnPointInfo[]; previewSpawn: number; loadoutWeapon: string;
  // 载具
  inVehicle: boolean; vehType: string; vehSpeed: number; vehRPM: number; vehGear: string;
  vehThrottle: number; vehBrake: number; vehHandbrake: boolean; vehHp: number;
  vehAlt: number; vehVsi: number; nearVehicle: boolean;
}

export class Game {
  renderer: THREE.WebGLRenderer;
  camera: THREE.PerspectiveCamera;
  world: World;
  vm: ViewModel;
  container: HTMLElement;
  onHud: (s: HudState) => void;
  gameMode: GameMode;

  private pos = new THREE.Vector3(0, 1.72, 14);
  private vel = new THREE.Vector3();
  private yaw = Math.PI; private pitch = 0;
  private grounded = true; private baseEyeHeight = 1.72;
  private posture = 0; private slideTimer = 0;
  private readonly radius = 0.34;
  private keys: Record<string, boolean> = {};
  private mouseDown = false; private rmb = false;
  locked = false;
  private weaponInventory = new Map<string, { ammo: number; reserve: number }>();
  private activeWeaponId = "ar"; private fireCd = 0;
  private score = 0; private hits = 0; private shots = 0; private hitMarker = 0;
  private camRecoilPitch = 0; private camRecoilYaw = 0;
  private camRecoilVelP = 0; private camRecoilVelY = 0;
  private baseFov = 78; private stepPhase = 0; private camBobY = 0; private camRoll = 0;
  sensitivity = 1;
  private raycaster = new THREE.Raycaster(); private clock = new THREE.Clock();
  private running = false; private frames = 0; private fpsAcc = 0; private fps = 60; private hudAcc = 0;

  private playerHp = 100; private playerMaxHp = 100;
  private playerDead = false; private respawnTimer = 0;
  private bots: BotState[] = [];
  private botSpawnQueue: ("attacker"|"defender")[] = [];
  private botSpawnTimer = 0;
  private botSpawnInterval = 1.0;
  private diveTimer = 0;
  private damageFlash = 0;
  private hitDirection: "front" | "back" | "left" | "right" | null = null;
  private hitDirectionTimer = 0;
  private capturePoints: CapturePoint[] = [];
  private roundTime = 360;
  private gameOver = false; private gameResult = "";

  // ==== 部署阶段 ====
  private deployed = false;
  private spawnPoints: SpawnPointInfo[] = [];
  private previewSpawnIdx = 0;
  private loadoutWeaponId = "ar";
  private chosenSpawn: SpawnPointInfo | null = null;

  // ==== 载具 ====
  private vehicles: Vehicle[] = [];
  private currentVehicle: Vehicle | null = null;
  private nearVehicle: Vehicle | null = null;
  private enterCooldown = 0;

  constructor(container: HTMLElement, onHud: (s: HudState) => void, mode: GameMode = "practice") {
    this.container = container; this.onHud = onHud; this.gameMode = mode;
    for (const w of WEAPON_ROASTER) this.weaponInventory.set(w.id, { ammo: w.magSize, reserve: w.reserveMax });

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 1.1;
    this.renderer.autoClear = false;
    container.appendChild(this.renderer.domElement);

    const aspect = container.clientWidth / container.clientHeight;
    this.camera = new THREE.PerspectiveCamera(this.baseFov, aspect, 0.05, 380);

    const mapType = mode === "practice" ? "range" : "trench";
    this.world = createWorld(mapType);
    this.vm = new ViewModel(aspect);
    this.spawnPoints = mode === "practice" ? SPAWN_POINTS_RANGE : SPAWN_POINTS_TRENCH;

    const isCombat = mode !== "practice";
    if (isCombat) {
      this.capturePoints = CAPTURE_POINTS.map(c => ({
        id: c.id, name: c.name, pos: c.pos.clone(), radius: c.radius,
        progress: 0, owner: "defender" as CapturePoint["owner"], contested: false,
      }));
      createCapturePointMeshes(this.world.scene);
      this.vehicles.push(createVehicle(this.world.scene, -70, -50, 0));
      this.vehicles.push(createVehicle(this.world.scene, -40, -70, 0));
      this.vehicles.push(createVehicle(this.world.scene, 70, 50, Math.PI));
      this.vehicles.push(createVehicle(this.world.scene, 40, 70, Math.PI));
      this.vehicles.push(createHelicopter(this.world.scene, -80, -80, 0));
      this.vehicles.push(createHelicopter(this.world.scene, 80, 80, Math.PI));
    }

    // 构建人机刷新队列（部署后才开始入场）
    if (mode === "bot_attack" || mode === "bot_defend") {
      const playerTeam: "attacker" | "defender" = mode === "bot_attack" ? "attacker" : "defender";
      const enemyTeam: "attacker" | "defender" = playerTeam === "attacker" ? "defender" : "attacker";
      for (let i = 0; i < 70; i++) this.botSpawnQueue.push(i % 5 < 3 ? enemyTeam : playerTeam);
    }

    this.bind(); this.resize(); this.running = true;
    this.renderer.setAnimationLoop(() => this.frame());
    this.pushHud();
  }

  /** 部署阶段：预览相机聚焦到某个出生点 */
  setPreviewSpawn(index: number) {
    if (index < 0 || index >= this.spawnPoints.length) return;
    this.previewSpawnIdx = index;
    this.pushHud();
  }
  setPreviewWeapon(id: string) { this.loadoutWeaponId = id; this.pushHud(); }

  /** 确认部署：选择出生点 + 武器，开始对局 */
  deploy(weaponId: string, spawnIndex: number) {
    const sp = this.spawnPoints[spawnIndex] ?? this.spawnPoints[0];
    this.chosenSpawn = sp;
    this.pos.set(sp.x, 1.72, sp.z);
    this.yaw = Math.atan2(-(0 - sp.x), -(0 - sp.z));
    this.activeWeaponId = weaponId;
    this.loadoutWeaponId = weaponId;
    const w = WEAPON_ROASTER.find(x => x.id === weaponId) ?? WEAPON_ROASTER[0];
    const inv = this.weaponInventory.get(weaponId)!;
    inv.ammo = w.magSize; inv.reserve = w.reserveMax;
    this.vm.switchWeapon(weaponId);
    this.deployed = true;
    this.botSpawnTimer = 0.5;
    this.pushHud();
  }

  private get curWep() { return WEAPON_ROASTER.find(w => w.id === this.activeWeaponId)!; }
  private get curAmmo() { return this.weaponInventory.get(this.activeWeaponId)!; }

  private onKeyDown = (e: KeyboardEvent) => {
    this.keys[e.code] = true;
    if (!this.deployed || this.playerDead || this.gameOver) return;

    if (this.currentVehicle) {
      if (e.code === "KeyE" && this.enterCooldown <= 0) { this.exitVehicle(); return; }
      if (e.code === "KeyV") {
        this.currentVehicle.engineOn = !this.currentVehicle.engineOn;
        if (this.currentVehicle.engineOn) { this.currentVehicle.handbrake = false; audio.switchWeapon(); }
      }
      if (e.code === "Space") this.currentVehicle.handbrake = !this.currentVehicle.handbrake;
      if (["Space","KeyW","KeyA","KeyS","KeyD","KeyQ","KeyE","KeyV","ShiftLeft","ControlLeft"].includes(e.code) && this.locked) e.preventDefault();
      return;
    }

    if (e.code === "KeyE" && this.nearVehicle && this.enterCooldown <= 0) { this.enterVehicle(this.nearVehicle); return; }
    if (e.code === "KeyR") this.tryReload();
    if (e.code === "KeyF") this.vm.startInspect();
    if (e.code === "KeyC") {
      const spr = Math.hypot(this.vel.x, this.vel.z) > 5.5 && this.grounded && this.posture === 0;
      if (spr && this.slideTimer <= 0) { this.slideTimer = .78; this.posture = 1; const f = new THREE.Vector3(-Math.sin(this.yaw),0,-Math.cos(this.yaw)).normalize(); this.vel.x=f.x*14; this.vel.z=f.z*14; audio.slide(); }
      else { this.posture = this.posture === 1 ? 0 : 1; this.slideTimer = 0; }
    }
    if (e.code === "KeyZ") {
      if (!this.grounded && this.diveTimer <= 0) {
        const f = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)).normalize();
        this.vel.x = f.x * 17; this.vel.z = f.z * 17;
        this.vel.y = Math.min(this.vel.y, -1.5);
        this.posture = 2; this.slideTimer = 0; this.diveTimer = 1.1;
        this.vm.onJump(); audio.slide();
      } else { this.posture = this.posture === 2 ? 0 : 2; this.slideTimer = 0; }
    }
    if (e.code === "Space" && this.grounded && this.locked) {
      if (this.posture !== 0) { this.posture = 0; this.slideTimer = 0; }
      else { this.vel.y = 12.5; this.grounded = false; this.vm.onJump(); audio.jump(); }
    }
    if (["Space","KeyW","KeyA","KeyS","KeyD","KeyC","KeyZ","KeyE"].includes(e.code) && this.locked) e.preventDefault();
  };
  private onKeyUp = (e: KeyboardEvent) => { this.keys[e.code] = false; };

  private onMouseMove = (e: MouseEvent) => {
    if (!this.deployed || !this.locked || this.playerDead || this.gameOver) return;
    if (this.currentVehicle) {
      if (this.currentVehicle.type === "heli") {
        this.currentVehicle.yaw += e.movementX * -.002 * this.sensitivity;
        this.currentVehicle.turretPitch = clamp(this.currentVehicle.turretPitch - e.movementY * .0018 * this.sensitivity, -.45, .45);
      } else {
        this.currentVehicle.turretYaw -= e.movementX * .0022 * this.sensitivity;
        this.currentVehicle.turretPitch = clamp(this.currentVehicle.turretPitch - e.movementY * .0018 * this.sensitivity, -.22, .52);
      }
      return;
    }
    const s = .0022 * this.sensitivity * lerp(1, this.curWep.isSniper ? .25 : .45, this.vm.ads);
    const dx = e.movementX*s, dy = e.movementY*s;
    this.yaw -= dx; this.pitch = clamp(this.pitch - dy, -Math.PI/2+.02, Math.PI/2-.02);
    this.vm.onMouseMove(dx, dy);
  };
  private onMouseDown = (e: MouseEvent) => {
    if (!this.deployed) return;
    if (!this.locked) { this.requestLock(); return; }
    if (this.playerDead || this.gameOver) return;
    if (e.button===0) this.mouseDown=true; if (e.button===2) this.rmb=true;
  };
  private onMouseUp = (e: MouseEvent) => { if (e.button===0) this.mouseDown=false; if (e.button===2) this.rmb=false; };
  private onLockChange = () => { this.locked = document.pointerLockElement === this.renderer.domElement; if (!this.locked) { this.mouseDown=false; this.rmb=false; this.keys={}; } this.pushHud(); };
  private onContext = (e: Event) => e.preventDefault();
  private onResize = () => this.resize();
  private bind() {
    window.addEventListener("keydown",this.onKeyDown); window.addEventListener("keyup",this.onKeyUp);
    document.addEventListener("mousemove",this.onMouseMove); document.addEventListener("mousedown",this.onMouseDown);
    document.addEventListener("mouseup",this.onMouseUp); document.addEventListener("pointerlockchange",this.onLockChange);
    this.renderer.domElement.addEventListener("contextmenu",this.onContext); window.addEventListener("resize",this.onResize);
  }
  requestLock() { audio.init(); audio.resume(); this.renderer.domElement.requestPointerLock(); }
  resize() { const w=this.container.clientWidth,h=this.container.clientHeight; this.renderer.setSize(w,h); this.camera.aspect=w/h; this.camera.updateProjectionMatrix(); this.vm.resize(w/h); }

  private enterVehicle(v: Vehicle) {
    this.currentVehicle = v; v.occupied = true; this.enterCooldown = .6;
    v.engineOn = true; v.handbrake = false; v.turretYaw = 0;
    audio.switchWeapon(); this.pushHud();
  }
  private exitVehicle() {
    if (!this.currentVehicle) return;
    const v = this.currentVehicle;
    v.occupied = false; v.handbrake = true; v.engineOn = false;
    const side = new THREE.Vector3(Math.cos(v.yaw), 0, -Math.sin(v.yaw)).multiplyScalar(3.5);
    this.pos.set(v.pos.x + side.x, v.pos.y + 1.72, v.pos.z + side.z);
    this.vel.set(0, 0, 0); this.yaw = v.yaw;
    this.currentVehicle = null; this.enterCooldown = .6;
    audio.land(); this.pushHud();
  }

  private tryReload() { const w=this.curWep,a=this.curAmmo; if(a.ammo>=w.magSize||a.reserve<=0)return; if(this.vm.startReload()){const need=w.magSize-a.ammo,take=Math.min(need,a.reserve);setTimeout(()=>{if(this.activeWeaponId===w.id){a.ammo+=take;a.reserve-=take;this.pushHud();}},770);} }
  private currentSpread() { const w=this.curWep; let s=w.spread+clamp(new THREE.Vector2(this.vel.x,this.vel.z).length()/6,0,1)*.028; if(!this.grounded&&!this.slideTimer)s+=.04; if(this.slideTimer>0)s*=.55; else if(this.posture===1)s*=.65; else if(this.posture===2)s*=.32; s*=lerp(1,w.isSniper?.01:.18,this.vm.ads); return s; }

  private setIncomingDirection(source: THREE.Vector3 | null) {
    if (!source) return;
    const incoming = source.clone().sub(this.pos); incoming.y = 0;
    if (incoming.lengthSq() < 0.001) return;
    incoming.normalize();
    const forward = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const f = incoming.dot(forward); const r = incoming.dot(right);
    this.hitDirection = Math.abs(f) > Math.abs(r) ? (f >= 0 ? "front" : "back") : (r >= 0 ? "right" : "left");
    this.hitDirectionTimer = 0.65;
  }

  private fireVehicleWeapon() {
    const v = this.currentVehicle;
    if (!v || v.fireCooldown > 0) return;
    if (v.type === "heli") { v.fireCooldown = 0.1; audio.shoot("smg"); }
    else { v.fireCooldown = 2.2; audio.shoot("sniper"); }
    const worldQ = new THREE.Quaternion(); v.barrel.getWorldQuaternion(worldQ);
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(worldQ).normalize();
    const origin = new THREE.Vector3(); v.barrel.getWorldPosition(origin);
    origin.addScaledVector(dir, v.type === "heli" ? 2.0 : 3.4);
    if (v.type === "apc") { const back = dir.clone().multiplyScalar(-2.6); back.y = 0; v.vel.add(back); v.pitch -= .05; }
    const hitBot = checkBotHit(this.bots, origin, dir, 250);
    if (hitBot) {
      const dmg = v.type === "heli" ? 3.5 : 22;
      hitBot.hp -= dmg;
      if (hitBot.hp <= 0) { hitBot.alive = false; hitBot.respawnTimer = 3; this.score += 200; }
      this.world.spawnImpact(hitBot.pos.clone(), dir.clone().negate(), 0xffaa33);
      this.hits++; this.hitMarker = .28; audio.hitmarker(hitBot.hp <= 0);
    } else {
      this.raycaster.set(origin, dir); this.raycaster.far = 250;
      const hs = this.raycaster.intersectObjects(this.world.hitables, false);
      if (hs.length) { const h = hs[0]; const n = h.face ? h.face.normal.clone().transformDirection(h.object.matrixWorld) : dir.clone().negate(); this.world.spawnImpact(h.point.clone(), n, 0xffaa33); }
    }
    this.shots++; this.pushHud();
  }

  private shoot() {
    const w=this.curWep,a=this.curAmmo;
    if (this.vm.reloadT>=0 || this.gameOver || this.playerDead) return;
    if (a.ammo<=0) { audio.dryFire(); this.tryReload(); return; }
    a.ammo--; this.shots++; this.fireCd=w.fireRate; this.vm.fire(); audio.shoot(w.id);
    const s=lerp(1,.55,this.vm.ads);
    this.camRecoilVelP+=w.recoilKickUp*1.6*s; this.camRecoilVelY+=(Math.random()-.5)*w.recoilShake*1.6*s;
    const ej=this.vm.getEjectionTransform();
    const cPos=ej.pos.clone().applyMatrix4(this.camera.matrixWorld);
    const cDir=ej.dir.clone().transformDirection(this.camera.matrixWorld);
    this.world.spawnCasing(cPos, cDir.multiplyScalar(5.2+Math.random()*2.2).add(this.vel.clone().multiplyScalar(.7)));
    const origin = this.camera.getWorldPosition(new THREE.Vector3());
    const pellets = w.isShotgun ? 8 : 1;
    for (let p=0;p<pellets;p++) {
      const dir=new THREE.Vector3(); this.camera.getWorldDirection(dir);
      const sp=this.currentSpread()*(w.isShotgun?1.4:1);
      dir.x+=(Math.random()-.5)*sp; dir.y+=(Math.random()-.5)*sp; dir.z+=(Math.random()-.5)*sp; dir.normalize();
      this.raycaster.set(origin,dir); this.raycaster.far=w.isShotgun?42:280;
      const botHit = checkBotHit(this.bots, origin, dir, this.raycaster.far);
      if (botHit) {
        botHit.hp -= 25*w.damageMultiplier;
        if (botHit.hp<=0){botHit.alive=false;botHit.respawnTimer=3.0;this.score+=100;}
        this.hits++; this.hitMarker=.24; audio.hitmarker(botHit.hp<=0);
        this.world.spawnImpact(botHit.pos.clone(),dir.clone().negate(),0xff5c5c);
        continue;
      }
      const dead=new Set<THREE.Object3D>();
      for(const t of this.world.targets) if(!t.alive) t.group.traverse(o=>dead.add(o));
      const hits=this.raycaster.intersectObjects(this.world.hitables,false).filter(h=>!dead.has(h.object));
      if (hits.length) {
        const h=hits[0]; const nrm=h.face?h.face.normal.clone().transformDirection(h.object.matrixWorld):dir.clone().negate();
        const tg=this.world.targets.find(t=>t.hitMesh===h.object&&t.alive);
        if (tg) { const l=tg.hitMesh.worldToLocal(h.point.clone()); const d=Math.hypot(l.x,l.y);
          this.score+=Math.round((d<.22?300:d<.48?180:100)*w.damageMultiplier); this.hits++; this.hitMarker=.24;
          audio.hitmarker(d<.22); tg.alive=false; tg.respawn=2.4; tg.group.visible=false;
          this.world.spawnImpact(h.point,nrm,0xff5c5c); }
        else this.world.spawnImpact(h.point,nrm);
      }
    }
    this.pushHud();
  }

  private movePlayer(dt: number) {
    const fwd=new THREE.Vector3(-Math.sin(this.yaw),0,-Math.cos(this.yaw));
    const rgt=new THREE.Vector3(Math.cos(this.yaw),0,-Math.sin(this.yaw));
    const wish=new THREE.Vector3(); const sliding=this.slideTimer>0;
    if(!sliding){if(this.keys["KeyW"])wish.add(fwd);if(this.keys["KeyS"])wish.sub(fwd);if(this.keys["KeyD"])wish.add(rgt);if(this.keys["KeyA"])wish.sub(rgt);}else wish.add(fwd);
    const wantSprint=!sliding&&(this.keys["ShiftLeft"]||this.keys["ShiftRight"])&&this.keys["KeyW"]&&!this.rmb&&this.vm.reloadT<0&&this.posture===0;
    if(wish.lengthSq()>0)wish.normalize();
    const targetH=this.posture===2?.45:this.posture===1||sliding?.96:1.72;
    this.baseEyeHeight=damp(this.baseEyeHeight,targetH,18,dt);
    const diving = this.diveTimer > 0;
    let speed=4.6; if(sliding)speed=lerp(4,13.5,this.slideTimer/.78); else if(wantSprint)speed=7.9; else if(this.posture===2)speed=1.6; else if(this.posture===1)speed=3.2; else if(this.vm.ads>.5)speed=2.4;
    if (diving) { const fric=this.grounded?3.2:.35; this.vel.x=damp(this.vel.x,0,fric,dt); this.vel.z=damp(this.vel.z,0,fric,dt); }
    else { const accel=sliding?8:this.grounded?14:3.5; const tgt=wish.multiplyScalar(speed); this.vel.x=damp(this.vel.x,tgt.x,accel,dt); this.vel.z=damp(this.vel.z,tgt.z,accel,dt); }
    this.vel.y-=22*dt;
    const wasG=this.grounded; const mv=this.vel.clone().multiplyScalar(dt);
    this.pos.y+=mv.y; this.grounded=false;
    if(this.pos.y<this.baseEyeHeight){this.pos.y=this.baseEyeHeight;this.vel.y=0;this.grounded=true;}
    this.resolveAxis("y",mv.y);
    this.pos.x+=mv.x; this.resolveAxis("x",mv.x);
    this.pos.z+=mv.z; this.resolveAxis("z",mv.z);
    this.pos.x=clamp(this.pos.x,-92,92); this.pos.z=clamp(this.pos.z,-92,92);
    return {sprint:wantSprint?1:0,justLanded:!wasG&&this.grounded};
  }
  private playerBox(){return new THREE.Box3(new THREE.Vector3(this.pos.x-this.radius,this.pos.y-this.baseEyeHeight,this.pos.z-this.radius),new THREE.Vector3(this.pos.x+this.radius,this.pos.y+.15,this.pos.z+this.radius));}
  private resolveAxis(axis:"x"|"y"|"z",delta:number){
    if(delta===0)return; const pb=this.playerBox();
    for(const c of this.world.colliders){ if(!pb.intersectsBox(c))continue;
      if(axis==="x"){const f=this.pos.y-this.baseEyeHeight;if(f>=c.max.y-.05)continue;this.pos.x=delta>0?c.min.x-this.radius-.001:c.max.x+this.radius+.001;this.vel.x=0;}
      else if(axis==="z"){const f=this.pos.y-this.baseEyeHeight;if(f>=c.max.y-.05)continue;this.pos.z=delta>0?c.min.z-this.radius-.001:c.max.z+this.radius+.001;this.vel.z=0;}
      else{const iX=this.pos.x>c.min.x-this.radius&&this.pos.x<c.max.x+this.radius;const iZ=this.pos.z>c.min.z-this.radius&&this.pos.z<c.max.z+this.radius;if(!iX||!iZ)continue;
        if(delta<0){this.pos.y=c.max.y+this.baseEyeHeight;this.vel.y=0;this.grounded=true;}else{this.pos.y=c.min.y-.16;this.vel.y=0;} return;}
      return; }
  }

  private frame() {
    if (!this.running) return;
    const dt = Math.min(this.clock.getDelta(), .05);
    const time = this.clock.elapsedTime;

    // ===== 部署前：预览相机环绕，不开始对局 =====
    if (!this.deployed) {
      const sp = this.spawnPoints[this.previewSpawnIdx] ?? this.spawnPoints[0];
      const orbit = time * 0.25;
      const targetCam = new THREE.Vector3(
        sp.x + Math.sin(orbit) * 16,
        15,
        sp.z + Math.cos(orbit) * 16
      );
      this.camera.position.lerp(targetCam, 1 - Math.exp(-3 * dt));
      this.camera.lookAt(sp.x, 3, sp.z);
      this.world.update(dt, time);
      this.renderer.clear();
      this.renderer.render(this.world.scene, this.camera);
      this.renderer.clearDepth();
      this.frames++; this.fpsAcc += dt;
      if (this.fpsAcc > .5) { this.fps = Math.round(this.frames / this.fpsAcc); this.frames = 0; this.fpsAcc = 0; }
      this.hudAcc += dt; if (this.hudAcc > .1) { this.hudAcc = 0; this.pushHud(); }
      return;
    }

    this.enterCooldown = Math.max(0, this.enterCooldown - dt);
    this.diveTimer = Math.max(0, this.diveTimer - dt);

    // ===== AI 每秒入场 1 个 =====
    if (this.botSpawnQueue.length > 0 && !this.gameOver) {
      this.botSpawnTimer -= dt;
      if (this.botSpawnTimer <= 0) {
        this.botSpawnTimer = this.botSpawnInterval;
        const team = this.botSpawnQueue.shift()!;
        const nb = spawnBots(this.world.scene, 1, team);
        nb[0].id = this.bots.length;
        this.bots.push(nb[0]);
        audio.footstep(false);
      }
    }

    // 死亡 3 秒复活倒计时
    if (this.playerDead) {
      this.respawnTimer -= dt;
      if (this.respawnTimer <= 0) {
        this.playerDead = false;
        this.playerHp = this.playerMaxHp;
        const w = WEAPON_ROASTER.find(x => x.id === this.activeWeaponId)!;
        const inv = this.weaponInventory.get(this.activeWeaponId)!;
        inv.ammo = w.magSize; inv.reserve = w.reserveMax;
        if (this.chosenSpawn) this.pos.set(this.chosenSpawn.x, 1.72, this.chosenSpawn.z);
        this.vel.set(0,0,0);
      }
      this.pushHud();
    }

    let sprintW = 0;
    const inVeh = !!this.currentVehicle;

    if (inVeh && !this.playerDead && !this.gameOver) {
      const v = this.currentVehicle!;
      const active = this.locked;
      updateVehicle(v, dt, {
        throttle: active && (this.keys["KeyW"] || this.keys["ArrowUp"]) ? 1 : 0,
        brake: active && (this.keys["KeyS"] || this.keys["ArrowDown"]) ? 1 : 0,
        steer: active ? ((this.keys["KeyA"] || this.keys["ArrowLeft"] ? -1 : 0) + (this.keys["KeyD"] || this.keys["ArrowRight"] ? 1 : 0)) : 0,
        handbrake: v.handbrake, shiftUp: false, shiftDown: false, turretYawDelta: 0, turretPitchDelta: 0,
        liftUp: active && (this.keys["Space"] || this.keys["ShiftLeft"]),
        liftDown: active && (this.keys["ControlLeft"] || this.keys["KeyC"]),
        pitchInput: active ? ((this.keys["KeyW"] ? 1 : 0) - (this.keys["KeyS"] ? 1 : 0)) : 0,
        rollInput: active ? ((this.keys["KeyD"] ? 1 : 0) - (this.keys["KeyA"] ? 1 : 0)) : 0,
        yawInput: active ? ((this.keys["KeyQ"] ? -1 : 0) + (this.keys["KeyE"] ? 1 : 0)) : 0,
      }, this.world.colliders);
      if (this.mouseDown && active) { this.fireVehicleWeapon(); if (v.type !== "heli") this.mouseDown = false; }
      const camPos = getDriverCameraPos(v);
      this.camera.position.copy(camPos);
      this.camera.rotation.set(0,0,0); this.camera.rotation.order = "YXZ";
      this.camera.rotation.y = v.yaw + v.turretYaw;
      this.camera.rotation.x = -v.turretPitch * .6 + v.pitch * .5;
      this.camera.rotation.z = v.roll * .6;
      const fovT = 72 + Math.abs(getVehicleSpeedKph(v)) * .09;
      this.camera.fov = damp(this.camera.fov, fovT, 6, dt); this.camera.updateProjectionMatrix();
      this.pos.set(v.pos.x, v.pos.y + 1.72, v.pos.z);
    } else if (!this.playerDead) {
      if (this.slideTimer>0){this.slideTimer-=dt;if(this.slideTimer<=0){this.slideTimer=0;this.posture=this.keys["KeyC"]?1:0;}}
      let sprint=0, justLanded=false;
      if (this.locked && !this.gameOver) { const r=this.movePlayer(dt); sprint=r.sprint; justLanded=r.justLanded; }
      else { this.vel.x=damp(this.vel.x,0,12,dt); this.vel.z=damp(this.vel.z,0,12,dt); }
      if (justLanded) {
        audio.land();
        if (this.diveTimer > 0) { this.diveTimer = Math.min(this.diveTimer, 0.45); setTimeout(() => { if (this.posture === 2 && !this.keys["KeyZ"]) this.posture = 0; }, 450); }
      }
      const hs=Math.hypot(this.vel.x,this.vel.z); sprintW = sprint && hs>4.8 ? 1 : 0;
      this.vm.wantAds=this.rmb&&this.locked&&this.posture!==2&&this.slideTimer<=0;
      this.fireCd-=dt;
      if(this.mouseDown&&this.locked&&this.fireCd<=0&&this.vm.reloadT<0&&sprintW<1){
        this.shoot();
        if(this.curWep.id==="pistol"||this.curWep.isSniper||this.curWep.isShotgun) this.mouseDown=false;
      }
      if(this.rmb) this.vm.inspectT=-1;
      const stiff=145,dmp=15;
      this.camRecoilVelP+=(-stiff*this.camRecoilPitch-dmp*this.camRecoilVelP)*dt; this.camRecoilPitch+=this.camRecoilVelP*dt;
      this.camRecoilVelY+=(-stiff*this.camRecoilYaw-dmp*this.camRecoilVelY)*dt; this.camRecoilYaw+=this.camRecoilVelY*dt;
      if(hs>.4&&this.grounded&&this.slideTimer<=0){const pv=this.stepPhase;this.stepPhase+=dt*lerp(7.5,12,sprintW)*clamp(hs/4.6,.5,1.5);if(hs>1.5&&Math.floor(pv/Math.PI)!==Math.floor(this.stepPhase/Math.PI))audio.footstep(sprintW>.5);}
      const bob=clamp(hs/4.6,0,1.4)*lerp(1,1.7,sprintW)*lerp(1,.25,this.vm.ads);
      this.camBobY=damp(this.camBobY,Math.sin(this.stepPhase*2)*.04*bob,18,dt);
      this.camRoll=damp(this.camRoll,this.slideTimer>0?.12:Math.sin(this.stepPhase)*.016*bob,14,dt);
      this.camera.position.set(this.pos.x,this.pos.y+this.camBobY,this.pos.z);
      this.camera.rotation.set(0,0,0); this.camera.rotation.order="YXZ";
      this.camera.rotation.y=this.yaw+this.camRecoilYaw*.012;
      this.camera.rotation.x=this.pitch+this.camRecoilPitch*.016;
      this.camera.rotation.z=this.camRoll;
      const fovT=this.baseFov-this.vm.ads*(this.curWep.isSniper?58:26)+sprintW*4+(this.slideTimer>0?8:0);
      if(Math.abs(this.camera.fov-fovT)>.01){this.camera.fov=damp(this.camera.fov,fovT,15,dt);this.camera.updateProjectionMatrix();}
      this.vm.update(dt,{speed:hs,sprint:sprintW,grounded:this.grounded,posture:this.posture,pitch:this.pitch,sliding:this.slideTimer>0});
    }

    for (const v of this.vehicles) {
      if (v !== this.currentVehicle && !v.occupied) {
        updateVehicle(v, dt, { throttle:0, brake:1, steer:0, handbrake:true, shiftUp:false, shiftDown:false, turretYawDelta:0, turretPitchDelta:0 }, this.world.colliders);
      }
    }
    this.nearVehicle = null;
    if (!inVeh && !this.playerDead) {
      for (const v of this.vehicles) {
        if (v.occupied || v.hp <= 0) continue;
        if (new THREE.Vector2(v.pos.x-this.pos.x, v.pos.z-this.pos.z).length() < 7.0) { this.nearVehicle = v; break; }
      }
    }

    this.world.update(dt,time);

    /* ---- Bots / 据点 ---- */
    if (this.bots.length>0 && !this.gameOver) {
      const playerTeam: "attacker"|"defender" = this.gameMode==="bot_attack" ? "attacker" : "defender";
      updateBots(this.bots, dt, this.pos, !this.playerDead, this.capturePoints, this.world.colliders, this.world.scene, this.vehicles);
      const r = updateCapturePoints(this.capturePoints, this.pos, playerTeam, this.bots, dt);
      if (r.captured) this.score += 500;
      if (!this.playerDead) {
        const enemies = this.bots.filter(b => b.team !== playerTeam);
        const incomingShooter = enemies.filter(b => b.target && b.hasLOS).sort((a, b) => a.pos.distanceTo(this.pos) - b.pos.distanceTo(this.pos))[0];
        const dmg = getBotDamageToPlayer(enemies, this.pos, this.world.colliders) * (inVeh ? .2 : 1);
        if (dmg>0) {
          this.setIncomingDirection(incomingShooter?.pos ?? null);
          this.playerHp = Math.max(0, this.playerHp - dmg);
          this.camRecoilPitch += Math.min(0.22, dmg * 0.02 + 0.06);
          this.camRecoilYaw += (Math.random() - 0.5) * 0.12;
          this.camRoll += (Math.random() - 0.5) * 0.1;
          this.damageFlash = Math.min(1.0, this.damageFlash + dmg * 0.08 + 0.35);
          audio.land();
          if (this.playerHp<=0) { this.playerDead = true; this.respawnTimer = 3.0; if (inVeh) this.exitVehicle(); }
        }
        if (this.playerHp>0 && this.playerHp<this.playerMaxHp) this.playerHp = Math.min(this.playerMaxHp, this.playerHp + dt*3.5);
      }
      this.roundTime -= dt;
      const atk = this.capturePoints.filter(c=>c.owner==="attacker").length;
      if (this.roundTime<=0 && !this.gameOver) {
        this.gameOver = true;
        this.gameResult = this.gameMode==="bot_attack"
          ? (atk>=3 ? "进攻方胜利！" : `时间耗尽 · 防守方胜利（你攻占 ${atk}/3）`)
          : (atk>=3 ? "据点全部沦陷 · 防守失败" : `防守成功！守住 ${3-atk}/3 据点`);
      }
      if (atk>=3 && !this.gameOver) {
        this.gameOver = true;
        this.gameResult = this.gameMode==="bot_attack" ? "全部据点攻占！进攻方大胜！" : "据点全部沦陷 · 防守失败";
      }
    }

    /* ---- 渲染 ---- */
    this.renderer.clear();
    this.renderer.render(this.world.scene,this.camera);
    this.renderer.clearDepth();
    if(!inVeh && !this.playerDead && !(this.curWep.isSniper&&this.vm.ads>.65)) this.renderer.render(this.vm.scene,this.vm.camera);

    this.hitMarker=Math.max(0,this.hitMarker-dt);
    this.hitDirectionTimer = Math.max(0, this.hitDirectionTimer - dt);
    if (this.hitDirectionTimer <= 0) this.hitDirection = null;
    this.damageFlash=Math.max(0,this.damageFlash-dt*1.8);
    this.frames++; this.fpsAcc+=dt;
    if(this.fpsAcc>.5){this.fps=Math.round(this.frames/this.fpsAcc);this.frames=0;this.fpsAcc=0;}
    this.hudAcc+=dt; if(this.hudAcc>.05){this.hudAcc=0;this.pushHud();}
  }

  private pushHud(){
    const w=this.curWep,a=this.curAmmo,v=this.currentVehicle;
    this.onHud({
      currentWeapon:w, allWeapons:WEAPON_ROASTER, ammo:a?a.ammo:w.magSize, reserve:a?a.reserve:w.reserveMax,
      score:this.score, hits:this.hits, shots:this.shots, reloading:this.vm.reloadT>=0,
      ads:this.vm.ads, sprint:Math.hypot(this.vel.x,this.vel.z)>5.2&&this.posture===0?1:0, sliding:this.slideTimer>0,
      spread:this.currentSpread(), fps:this.fps, locked:this.locked, hitMarker:this.hitMarker,
      posture:this.posture, partCount:this.vm.currentParts.partCount,
      gameMode:this.gameMode, playerHp:this.playerHp, playerMaxHp:this.playerMaxHp,
      capturePoints:[...this.capturePoints], roundTime:Math.max(0,this.roundTime),
      botsAlive:this.bots.filter(b=>b.alive).length, botsTotal:this.bots.length,
      gameOver:this.gameOver, gameResult:this.gameResult,
      playerDead:this.playerDead, respawnTimer:Math.max(0,this.respawnTimer),
      diving:this.diveTimer>0, damageFlash:this.damageFlash,
      hitDirection:this.hitDirection, hitDirectionTimer:this.hitDirectionTimer,
      botQueueLeft:this.botSpawnQueue.length,
      deployed:this.deployed, spawnPoints:this.spawnPoints, previewSpawn:this.previewSpawnIdx, loadoutWeapon:this.loadoutWeaponId,
      inVehicle:!!v, vehType:v?v.type:"apc", vehSpeed:v?Math.abs(getVehicleSpeedKph(v)):0, vehRPM:v?v.engineRPM:0,
      vehGear:v?getGearLabel(v):"-", vehThrottle:v?v.throttle:0, vehBrake:v?v.brake:0,
      vehHandbrake:v?v.handbrake:false, vehHp:v?v.hp:0, vehAlt:v?Math.max(0,v.pos.y):0, vehVsi:v?v.vel.y:0,
      nearVehicle:!!this.nearVehicle,
    });
  }

  dispose(){
    this.running=false; this.renderer.setAnimationLoop(null);
    window.removeEventListener("keydown",this.onKeyDown); window.removeEventListener("keyup",this.onKeyUp);
    document.removeEventListener("mousemove",this.onMouseMove); document.removeEventListener("mousedown",this.onMouseDown);
    document.removeEventListener("mouseup",this.onMouseUp); document.removeEventListener("pointerlockchange",this.onLockChange);
    window.removeEventListener("resize",this.onResize);
    this.renderer.domElement.remove(); this.renderer.dispose();
  }
}

export { VP };
