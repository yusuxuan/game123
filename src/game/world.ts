import * as THREE from "three";
import { pixelTexture } from "./utils";

export interface Target {
  group: THREE.Group; hitMesh: THREE.Mesh; alive: boolean; respawn: number;
  base: THREE.Vector3; moveAxis: number; phase: number; range: number;
}

export interface World {
  scene: THREE.Scene; colliders: THREE.Box3[]; targets: Target[];
  hitables: THREE.Object3D[]; update: (dt: number, time: number) => void;
  spawnImpact: (point: THREE.Vector3, normal: THREE.Vector3, color?: number) => void;
  spawnCasing: (pos: THREE.Vector3, vel: THREE.Vector3) => void;
}

function stdMat(tex: THREE.Texture, rough = 0.95) {
  return new THREE.MeshStandardMaterial({ map: tex, roughness: rough, metalness: 0.02 });
}

export type MapType = "range" | "trench" | "dust2";

export function createWorld(mapType: MapType = "range"): World {
  const scene = new THREE.Scene();
  const isDust2 = mapType === "dust2";
  const isTrench = mapType === "trench" || mapType === "dust2";
  scene.background = new THREE.Color(isDust2 ? 0xc9b684 : isTrench ? 0x7a7f6e : 0x8fc4ec);
  scene.fog = new THREE.Fog(isDust2 ? 0xc9b684 : isTrench ? 0x8a8f7e : 0x9fcdf0, isDust2 ? 20 : isTrench ? 30 : 40, isDust2 ? 100 : isTrench ? 120 : 150);

  const hemi = new THREE.HemisphereLight(isDust2 ? 0xc9b684 : isTrench ? 0xa8a89a : 0xbfe3ff, isDust2 ? 0x8a7a52 : isTrench ? 0x4a4436 : 0x5a6b4a, isDust2 ? 0.8 : isTrench ? 0.7 : 0.9);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(isTrench ? 0xffe6bb : 0xfff0d0, isTrench ? 1.5 : 2.0);
  sun.position.set(40, 80, 30);
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  const d = isTrench ? 100 : 60;
  sun.shadow.camera.left = -d; sun.shadow.camera.right = d;
  sun.shadow.camera.top = d; sun.shadow.camera.bottom = -d;
  sun.shadow.camera.far = 250; sun.shadow.bias = -0.0008;
  scene.add(sun);

  const colliders: THREE.Box3[] = [];
  const hitables: THREE.Object3D[] = [];
  const HLAF = isTrench ? 95 : 40; // 地图大小减半，95
  const size = isTrench ? 200 : 160;
  const grassTex = pixelTexture(isTrench ? "#6b5f45" : "#6aa84f", { noise: isTrench ? 0.3 : 0.22, repeat: isTrench ? 80 : 60 });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(size, size), stdMat(grassTex));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true;
  scene.add(ground); hitables.push(ground);

  const stoneTex = pixelTexture(isTrench ? "#57503c" : "#9a9a95", { noise: isTrench ? 0.32 : 0.25, repeat: 24 });
  const plaza = new THREE.Mesh(new THREE.PlaneGeometry(isTrench ? 130 : 48, isTrench ? 130 : 48), stdMat(stoneTex));
  plaza.rotation.x = -Math.PI / 2; plaza.position.y = 0.01; plaza.receiveShadow = true;
  scene.add(plaza); hitables.push(plaza);

  const woodTex = pixelTexture("#9c6b3f", { noise: 0.2 }); const plankTex = pixelTexture("#b08048", { noise: 0.18 });
  const brickTex = pixelTexture("#8d8d88", { noise: 0.26 });
  const woodMat = stdMat(woodTex); const plankMat = stdMat(plankTex); const brickMat = stdMat(brickTex);

  const addBox = (w: number, h: number, dp: number, m: THREE.Material, x: number, y: number, z: number, collide = true) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, dp), m);
    mesh.position.set(x, y, z); mesh.castShadow = true; mesh.receiveShadow = true;
    scene.add(mesh); hitables.push(mesh);
    if (collide) colliders.push(new THREE.Box3().setFromObject(mesh));
    return mesh;
  };

  // == 外围高墙（碰撞阻挡加倍厚实）==
  const wallH = isTrench ? 8 : 6;
  const bw = isTrench ? 2.5 : 2;
  addBox(HLAF * 2, wallH, bw, brickMat, 0, wallH / 2, -HLAF);
  addBox(HLAF * 2, wallH, bw, brickMat, 0, wallH / 2, HLAF);
  addBox(bw, wallH, HLAF * 2, brickMat, -HLAF, wallH / 2, 0);
  addBox(bw, wallH, HLAF * 2, brickMat, HLAF, wallH / 2, 0);

  // == 内墙（防止 AI 贴着外墙走穿）==
  if (isTrench) {
    addBox(HLAF * 2, 5, 1.2, brickMat, 0, 2.5, -(HLAF - 1));
    addBox(HLAF * 2, 5, 1.2, brickMat, 0, 2.5, HLAF - 1);
    addBox(1.2, 5, HLAF * 2, brickMat, -(HLAF - 1), 2.5, 0);
    addBox(1.2, 5, HLAF * 2, brickMat, HLAF - 1, 2.5, 0);
  }

  const rng = (seed: number) => { let s = seed; return () => ((s = (s * 16807) % 2147483647) / 2147483647); };
  const rand = rng(1337);

  if (!isTrench && !isDust2) {
    for (let i = 0; i < 26; i++) {
      const w = 1 + Math.floor(rand() * 3), h = 1 + Math.floor(rand() * 3), dp = 1 + Math.floor(rand() * 3);
      const x = (rand() - 0.5) * 62, z = (rand() - 0.5) * 62;
      if (Math.abs(x) < 5 && Math.abs(z) < 5) continue;
      addBox(w, h, dp, rand() > 0.5 ? woodMat : plankMat, x, h / 2, z);
    }
    for (let i = 0; i < 4; i++) addBox(10 - i * 2, 1, 10 - i * 2, brickMat, -14, 0.5 + i, 12);
    for (let i = 0; i < 5; i++) addBox(1, 2, 6, brickMat, 8 + i * 5, 1, -6 - i * 2);
  } else if (isDust2) {
    const sandYellow = stdMat(pixelTexture("#c8a46a", { noise: 0.22 }));
    const boxDust = stdMat(pixelTexture("#7d603c", { noise: 0.18 }));

    const wallBlock = (w: number, h: number, d: number, x: number, y: number, z: number) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), sandYellow);
      mesh.position.set(x, y, z);
      mesh.castShadow = true; mesh.receiveShadow = true;
      scene.add(mesh); hitables.push(mesh);
      colliders.push(new THREE.Box3().setFromObject(mesh));
      return mesh;
    };

    const crateBlock = (x: number, y: number, z: number, sx = 1, sy = 1, sz = 1) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(1.65 * sx, 1.35 * sy, 1.05 * sz), boxDust);
      mesh.position.set(x, y, z);
      mesh.castShadow = true; mesh.receiveShadow = true;
      scene.add(mesh); hitables.push(mesh);
      colliders.push(new THREE.Box3().setFromObject(mesh));
      return mesh;
    };

    // -- A Bomb site (left / far z)
    wallBlock(1.15, 3.5, 16, -30, 1.75, -8);
    wallBlock(5, 3.5, 1.15, -26.5, 1.75, -16.15);
    wallBlock(5, 3.5, 1.15, -26.5, 1.75, 0.15);
    wallBlock(5, 0.85, 5.5, -33, 0.425, -5);
    crateBlock(-35, 0.675, -12, 1.2, 1, 1.2);
    crateBlock(-33.5, 0.675, -12, 1, 1.2, 1.2);

    // -- B Bomb site (right / near z)
    wallBlock(1.15, 3.5, 16, 30, 1.75, 8);
    wallBlock(5, 3.5, 1.15, 26.5, 1.75, 16.15);
    wallBlock(5, 3.5, 1.15, 26.5, 1.75, -0.15);
    wallBlock(5, 0.85, 5.5, 33, 0.425, 5);
    crateBlock(35, 0.675, 12, 1.2, 1, 1.2);
    crateBlock(33.5, 0.675, 12, 1, 1.2, 1.2);

    // -- Connector / mid tunnel
    wallBlock(1.15, 2.2, 20, 0, 1.1, 0);
    wallBlock(0.85, 2.2, 14, 5, 1.1, -3);
    wallBlock(0.85, 2.2, 14, -5, 1.1, 3);
    crateBlock(0, 0.675, -5, 1.2, 1, 1.2);
    crateBlock(2, 0.675, 5, 1.2, 1.2, 1);
    crateBlock(-2, 0.675, 5, 1.2, 1.2, 1);

    // -- Courtyard outer spawn walls
    wallBlock(1.15, 2.8, 20, -22, 1.4, 18);
    wallBlock(1.15, 2.8, 20, 22, 1.4, -18);
    wallBlock(14, 2.8, 1.15, 0, 1.4, 25);
    wallBlock(14, 2.8, 1.15, 0, 1.4, -25);

    for (let i = 0; i < 18; i++) {
      const cx = (rand() - 0.5) * 28;
      const cz = (rand() - 0.5) * 28;
      if (Math.abs(cx) < 6 && Math.abs(cz) < 6) continue;
      crateBlock(cx, 0.675, cz, 1 + (rand() - 0.5) * 0.4, 1 + (rand() - 0.5) * 0.3, 1 + (rand() - 0.5) * 0.4);
    }
  } else {
    const sandMat = stdMat(pixelTexture("#8a7a52", { noise: 0.28 }));
    const woodDark = stdMat(pixelTexture("#5c4529", { noise: 0.24 }));
    const rustMat = stdMat(pixelTexture("#6b4a32", { noise: 0.3 }));
    const concreteMat = stdMat(pixelTexture("#7d7a72", { noise: 0.2 }));

    const sandbagWall = (x: number, z: number, len: number, rotY: number, h = 3) => {
      const g = new THREE.Group();
      for (let row = 0; row < h; row++) {
        const off = row % 2 === 0 ? 0 : 0.35;
        for (let i = 0; i < len; i++) {
          const b = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.32, 0.44), sandMat);
          b.position.set(-len * 0.35 + i * 0.7 + off, 0.16 + row * 0.3, (row % 2) * 0.04);
          b.rotation.y = (rand() - 0.5) * 0.14; b.castShadow = true; b.receiveShadow = true;
          g.add(b);
        }
      }
      g.position.set(x, 0, z); g.rotation.y = rotY; scene.add(g);
      g.traverse(o => { if ((o as THREE.Mesh).isMesh) hitables.push(o); });
      colliders.push(new THREE.Box3().setFromObject(g));
      return g;
    };

    // 3 条防线（地图减半后 -70, 0, 70），锯齿形沙袋墙 + 碉堡群
    const lineZs = [-70, 0, 70];
    for (const zBase of lineZs) {
      const isNorth = zBase < 0;
      const rot = isNorth ? 0 : Math.PI;
      for (let seg = -5; seg <= 5; seg++) {
        const sx = seg * 18 + (rand() - 0.5) * 4;
        const jag = (seg % 2 === 0 ? -1 : 1) * 3;
        sandbagWall(sx, zBase + jag, 13, rot + (rand() - 0.5) * 0.15, 3);
      }
      for (let b = -3; b <= 3; b += 2) {
        const bx = b * 26 + (rand() - 0.5) * 5;
        const bz = zBase + (isNorth ? -8 : 8);
        addBox(6, 3, 4.5, concreteMat, bx, 1.5, bz);
        addBox(7, 0.5, 5.5, concreteMat, bx, 3.25, bz);
        addBox(3.5, 0.5, 0.3, woodDark, bx, 1.8, bz + (isNorth ? 2.35 : -2.35), false);
      }
      for (let p = -90; p <= 90; p += 12) {
        addBox(0.3, 2.4, 0.3, woodDark, p, 1.2, zBase + (isNorth ? 1.8 : -1.8));
      }
    }

    // 6 座瞭望指挥塔
    const towers = [[-80, -80], [80, -80], [-80, 80], [80, 80], [-30, -30], [30, 30]];
    for (const [tx, tz] of towers) {
      addBox(8, 9, 8, concreteMat, tx, 4.5, tz);
      addBox(10, 0.8, 10, concreteMat, tx, 9.4, tz);
      sandbagWall(tx, tz + 4, 6, 0, 3);
      sandbagWall(tx, tz - 4, 6, Math.PI, 3);
    }

    // 大量弹坑（52 个）
    for (let i = 0; i < 52; i++) {
      const cx = (rand() - 0.5) * 170, cz = (rand() - 0.5) * 170;
      if (Math.abs(cx) < 6 && Math.abs(cz) < 6) continue;
      const crater = new THREE.Mesh(
        new THREE.RingGeometry(1.6 + rand() * 2, 3.5 + rand() * 3, 14),
        new THREE.MeshStandardMaterial({ color: 0x4a4232, roughness: 1, side: THREE.DoubleSide })
      );
      crater.rotation.x = -Math.PI / 2; crater.position.set(cx, 0.03, cz);
      scene.add(crater);
    }

    // 铁丝网 60 组 + 散落掩体 80 组
    for (let i = 0; i < 60; i++) {
      const wx = (rand() - 0.5) * 170, wz = (rand() - 0.5) * 170;
      if (Math.abs(wx) < 10 && Math.abs(wz) < 10) continue;
      const g = new THREE.Group();
      const a = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.6, 0.12), rustMat); a.rotation.z = 0.6;
      const b2 = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.6, 0.12), rustMat); b2.rotation.z = -0.6;
      const c2 = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 2), rustMat); c2.position.y = 0.5;
      g.add(a, b2, c2); g.position.set(wx, 0.8, wz); g.rotation.y = rand() * Math.PI;
      g.traverse(o => { if ((o as THREE.Mesh).isMesh) { (o as THREE.Mesh).castShadow = true; hitables.push(o); } });
      scene.add(g);
    }
    for (let i = 0; i < 80; i++) {
      const x = (rand() - 0.5) * 175, z = (rand() - 0.5) * 175;
      if (Math.abs(x) < 8 && Math.abs(z) < 8) continue;
      const h = 1 + rand() * 1.8;
      addBox(1.2 + rand() * 2, h, 1.2 + rand() * 2, rand() > 0.5 ? woodMat : rustMat, x, h / 2, z);
    }
  }

  /* 靶子（仅靶场模式产生） */
  const targets: Target[] = [];
  if (!isTrench) {
    const redTex = pixelTexture("#d94f4f", { size: 16, noise: 0.05, draw: (ctx) => { const p = (x:number,y:number,w:number,h:number,c:string)=>{ctx.fillStyle=c;ctx.fillRect(x,y,w,h)}; p(1,1,14,14,"#f2f2f2");p(3,3,10,10,"#d94f4f");p(5,5,6,6,"#f2f2f2");p(7,7,2,2,"#d94f4f"); } });
    const targetMat = new THREE.MeshStandardMaterial({ map: redTex, roughness: 0.8 });
    const postMat = stdMat(pixelTexture("#5c4529", { noise: 0.2 }));
    const spots: [number,number,number][] = [[-8,0,-18],[4,0,-22],[16,0,-14],[-20,0,-8],[22,0,4],[-24,0,16],[10,0,20],[-4,0,26],[28,0,-24],[-30,0,-26],[0,0,-32],[32,0,18]];
    spots.forEach((p,i)=>{const g=new THREE.Group();const post=new THREE.Mesh(new THREE.BoxGeometry(.25,1.4,.25),postMat);post.position.y=.7;post.castShadow=true;
      const panel=new THREE.Mesh(new THREE.BoxGeometry(1.25,1.25,.18),targetMat);panel.position.y=2;panel.castShadow=true;g.add(post,panel);g.position.set(p[0],0,p[2]);g.lookAt(0,0,0);scene.add(g);hitables.push(panel,post);
      targets.push({group:g,hitMesh:panel,alive:true,respawn:0,base:g.position.clone(),moveAxis:i%3===0?1:0,phase:i*1.3,range:4+(i%4)});});
  }

  /* 弹壳与弹孔特效 */
  const sparkGeo = new THREE.BoxGeometry(0.05,0.05,0.05);
  const sparkMat = new THREE.MeshBasicMaterial({color:0xffd27a,toneMapped:false});
  const holeGeo = new THREE.PlaneGeometry(0.16,0.16);
  const holeMat = new THREE.MeshBasicMaterial({color:0x1a1a1a,transparent:true,opacity:0.85,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-4});
  type Spark = {mesh:THREE.Mesh;vel:THREE.Vector3;life:number}; const sparks:Spark[]=[];
  const holes:{mesh:THREE.Mesh;life:number}[]=[];

  const casingGeo=new THREE.BoxGeometry(.024,.026,.065);
  const casingMat=new THREE.MeshStandardMaterial({color:0xe6ab38,roughness:.32,metalness:.85});
  type Casing={mesh:THREE.Mesh;vel:THREE.Vector3;rotVel:THREE.Vector3;life:number}; const casings:Casing[]=[];

  const spawnCasing=(pos:THREE.Vector3,vel:THREE.Vector3)=>{if(casings.length>=80){const o=casings.shift()!;scene.remove(o.mesh)}const mesh=new THREE.Mesh(casingGeo,casingMat.clone());mesh.position.copy(pos);mesh.rotation.set(Math.random()*6,Math.random()*6,Math.random()*6);mesh.castShadow=true;scene.add(mesh);casings.push({mesh,vel:vel.clone(),rotVel:new THREE.Vector3((Math.random()-.5)*36,(Math.random()-.5)*42,(Math.random()-.5)*36),life:9})};

  const spawnImpact=(point:THREE.Vector3,normal:THREE.Vector3,color=0xffd27a)=>{
    const hole=new THREE.Mesh(holeGeo,holeMat.clone());hole.position.copy(point).addScaledVector(normal,.012);hole.lookAt(point.clone().add(normal));scene.add(hole);holes.push({mesh:hole,life:9});
    for(let i=0;i<7;i++){const m=new THREE.Mesh(sparkGeo,sparkMat.clone());(m.material as THREE.MeshBasicMaterial).color.setHex(color);m.position.copy(point);m.scale.setScalar(.6+Math.random());scene.add(m);sparks.push({mesh:m,vel:normal.clone().multiplyScalar(1.6+Math.random()*2.2).add(new THREE.Vector3((Math.random()-.5)*3,Math.random()*2.2,(Math.random()-.5)*3)),life:.5+Math.random()*.35})}
  };

  const update=(dt:number,time:number)=>{
    for(const t of targets){
      if(t.moveAxis===1&&t.alive){const off=Math.sin(time*.7+t.phase)*t.range;t.group.position.set(t.base.x+off*.9,t.base.y,t.base.z+off*.2)}
      if(!t.alive){t.respawn-=dt;if(t.respawn<=0){const k=Math.min(1,-t.respawn/.35);t.group.visible=true;t.group.scale.setScalar(.05+k*k*(3-2*k)*.95);if(t.respawn<=-.35){t.alive=true;t.group.scale.setScalar(1)}}}
    }
    for(let i=sparks.length-1;i>=0;i--){const s=sparks[i];s.life-=dt;s.vel.y-=12*dt;s.mesh.position.addScaledVector(s.vel,dt);s.mesh.rotation.x+=dt*8;s.mesh.rotation.y+=dt*6;if(s.life<=0){scene.remove(s.mesh);(s.mesh.material as THREE.Material).dispose();sparks.splice(i,1)}}
    for(let i=holes.length-1;i>=0;i--){const h=holes[i];h.life-=dt;const m=h.mesh.material as THREE.MeshBasicMaterial;if(h.life<2)m.opacity=Math.max(0,(h.life/2)*.85);if(h.life<=0){scene.remove(h.mesh);m.dispose();holes.splice(i,1)}}
    for(let i=casings.length-1;i>=0;i--){const c=casings[i];c.life-=dt;
      if(c.life<=0){scene.remove(c.mesh);(c.mesh.material as THREE.Material).dispose();casings.splice(i,1);continue}
      if(c.vel.lengthSq()>.001||c.mesh.position.y>.03){c.vel.y-=22*dt;c.mesh.position.addScaledVector(c.vel,dt);
        c.mesh.rotation.x+=c.rotVel.x*dt;c.mesh.rotation.y+=c.rotVel.y*dt;c.mesh.rotation.z+=c.rotVel.z*dt;
        if(c.mesh.position.y<.02){c.mesh.position.y=.02;if(Math.abs(c.vel.y)>.4){c.vel.y=-c.vel.y*.45;c.vel.x*=.65;c.vel.z*=.65;c.rotVel.multiplyScalar(.55)}else{c.vel.set(0,0,0);c.rotVel.set(0,0,0);c.mesh.rotation.x=0;c.mesh.rotation.z=0}}}
    }
  };

  return {scene,colliders,targets,hitables,update,spawnImpact,spawnCasing};
}
