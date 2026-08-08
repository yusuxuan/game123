import * as THREE from "three";
import { pixelTexture } from "./utils";

export interface WeaponStats {
  id: string; name: string; type: string; magSize: number; reserveMax: number;
  fireRate: number; damageMultiplier: number; spread: number;
  recoilKickUp: number; recoilKickBack: number; recoilShake: number;
  isShotgun?: boolean; pelletCount?: number; isSniper?: boolean; hasMag?: boolean;
  zoomFov: number; icon: string; description: string;
}

/* 所有枪械伤害倍率已 ÷10（低伤害长交火节奏） */
export const WEAPON_ROASTER: WeaponStats[] = [
  { id:"ar", name:"AR-Voxel", type:"ASSAULT RIFLE", magSize:30, reserveMax:180, fireRate:0.095, damageMultiplier:0.1, spread:0.012, recoilKickUp:24, recoilKickBack:1.1, recoilShake:11, hasMag:true, zoomFov:48, icon:"▄█▀▄██▄", description:"全自动突击步枪" },
  { id:"smg", name:"Vector-PX", type:"SMG", magSize:35, reserveMax:210, fireRate:0.055, damageMultiplier:0.075, spread:0.018, recoilKickUp:14.5, recoilKickBack:0.75, recoilShake:9, hasMag:true, zoomFov:52, icon:"▄█▀▄██", description:"高射速冲锋枪" },
  { id:"sniper", name:"AWP-Craft", type:"SNIPER", magSize:5, reserveMax:30, fireRate:1.25, damageMultiplier:0.35, spread:0.001, recoilKickUp:72.5, recoilKickBack:2.4, recoilShake:32.5, isSniper:true, hasMag:true, zoomFov:20, icon:"▀█▀──▄", description:"重型狙击步枪" },
  { id:"shotgun", name:"M1014", type:"SHOTGUN", magSize:8, reserveMax:48, fireRate:0.65, damageMultiplier:0.065, spread:0.065, recoilKickUp:49, recoilKickBack:1.9, recoilShake:26, isShotgun:true, pelletCount:8, hasMag:false, zoomFov:54, icon:"▄█▀▀─██", description:"管式供弹霰弹枪" },
  { id:"pistol", name:"D.Eagle", type:"PISTOL", magSize:7, reserveMax:56, fireRate:0.26, damageMultiplier:0.18, spread:0.008, recoilKickUp:38, recoilKickBack:1.5, recoilShake:16, hasMag:true, zoomFov:52, icon:"▄██", description:"50口径手枪" },
];

const metalDark=()=>pixelTexture("#2a2d32",{noise:.14}),metalMid=()=>pixelTexture("#505862",{noise:.14}),
  polymer=()=>pixelTexture("#1b1e22",{noise:.1}),brass=()=>pixelTexture("#e6ab38",{noise:.08}),
  greenCamo=()=>pixelTexture("#3d4a36",{noise:.16}),gunmetal=()=>pixelTexture("#3d444d",{noise:.12}),
  screwTex=()=>pixelTexture("#71787f",{noise:.18}),silverTex=()=>pixelTexture("#b5bccc",{noise:.12});

function mat(t:THREE.Texture,r=.85,m=.05){return new THREE.MeshStandardMaterial({map:t,roughness:r,metalness:m})}
function box(w:number,h:number,d:number,mt:THREE.Material,x=0,y=0,z=0){const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mt);m.position.set(x,y,z);return m}

class D{
  c=0;
  constructor(public g:THREE.Group,public s:THREE.Material,public a:THREE.Material,public d:THREE.Material){}
  add(m:THREE.Object3D){this.g.add(m);this.c++}
  rail(x:number,y:number,z0:number,z1:number,w=.09,n=14){const s=(z1-z0)/n;for(let i=0;i<n;i++)this.add(box(w,.014,s*.55,this.d,x,y,z0+i*s))}
  vents(x:number,y:number,z0:number,z1:number,n=8,sz=.02){const s=(z1-z0)/n;for(let i=0;i<n;i++)this.add(box(sz,sz,sz,this.d,x,y,z0+i*s))}
  screws(p:[number,number,number][]){for(const[x,y,z]of p){const s=new THREE.Mesh(new THREE.CylinderGeometry(.008,.008,.006,6),this.s);s.rotation.z=Math.PI/2;s.position.set(x,y,z);this.add(s)}}
  lines(x:number,ys:number,z:number,l=.2,n=5,g=.012){for(let i=0;i<n;i++)this.add(box(.002,.004,l,this.a,x,ys+i*g,z))}
  cyl(r1:number,r2:number,h:number,m:THREE.Material,x:number,y:number,z:number){const c=new THREE.Mesh(new THREE.CylinderGeometry(r1,r2,h,12),m);c.rotation.x=Math.PI/2;c.position.set(x,y,z);this.add(c)}
  fill(t:number,r:{x:number,y:number,z:number,w:number,h:number,d:number}){while(this.c<t){this.add(box(.006+Math.random()*.01,.004,.006+Math.random()*.01,this.a,r.x+(Math.random()-.5)*r.w,r.y+(Math.random()-.5)*r.h,r.z+(Math.random()-.5)*r.d))}}
}

export interface GunParts{
  id:string;gun:THREE.Group;magazine:THREE.Group;spareMag:THREE.Group;bolt:THREE.Mesh;
  muzzle:THREE.Object3D;ejectionPort:THREE.Object3D;flash:THREE.Group;
  sightHeight:number;rearSightZ:number;hasMag:boolean;partCount:number;
  leftHandPos:THREE.Vector3;rightHandPos:THREE.Vector3;
}

export function buildWeaponModel(id:string):GunParts{
  const gun=new THREE.Group(),dk=mat(polymer(),.8,.1),md=mat(metalMid(),.5,.65),dm=mat(metalDark(),.6,.55),
    sv=mat(silverTex(),.35,.85),br=mat(brass(),.3,.85),cm=mat(greenCamo(),.9,.05),gm=mat(gunmetal(),.45,.7),sc=mat(screwTex(),.4,.8);
  const B=new D(gun,sc,md,dm),st=WEAPON_ROASTER.find(w=>w.id===id)??WEAPON_ROASTER[0];
  let sh=.098;const lhp=new THREE.Vector3(-.24,.02,.02),rhp=new THREE.Vector3(.12,-.05,.4);
  const ej=new THREE.Object3D();ej.position.set(.06,.03,.05);B.add(ej);
  const buildMag=(w:number,h:number,d:number,m:THREE.Material)=>{const mg=new THREE.Group();mg.add(box(w,h,d,m,0,-h/2,0));mg.add(box(w*1.05,.02,d*1.05,md,0,-h+.01,0));mg.add(box(w*.75,.035,d*.75,br,0,.015,0));mg.add(box(w*.55,.02,d*.6,br,0,.032,0));for(let i=0;i<5;i++)mg.add(box(.004,.012,d*.55,br,w/2+.001,-.03-i*.03,0));return mg};
  let mag:THREE.Group,smag:THREE.Group,bolt:THREE.Mesh;const muz=new THREE.Object3D();

  if(id==="smg"){
    sh=.088;B.add(box(.082,.14,.32,dk,0,-.02,0));B.add(box(.086,.05,.3,gm,0,.04,-.01));B.add(box(.065,.1,.18,dk,0,-.06,-.22));
    B.rail(0,.07,-.16,.14,.086,16);B.cyl(.019,.019,.22,dm,0,.02,-.32);B.cyl(.026,.026,.09,md,0,.02,-.46);B.vents(.026,.02,-.5,-.42,6,.008);
    muz.position.set(0,.02,-.52);B.add(box(.04,.07,.2,md,0,0,.26));B.add(box(.055,.12,.03,dk,0,-.02,.37));
    B.screws([[.041,.02,.2],[.041,-.02,.32],[-.041,.02,.2],[-.041,-.02,.32]]);
    const g=box(.065,.14,.068,dk,0,-.12,.12);g.rotation.x=.2;B.add(g);B.lines(.033,-.16,.12,.05,6,.014);B.lines(-.033,-.16,.12,.05,6,.014);
    B.add(box(.025,.012,.08,md,0,-.06,.04));B.add(box(.014,.04,.014,md,0,-.04,.05));
    mag=buildMag(.048,.26,.06,md);smag=buildMag(.048,.26,.06,md);mag.position.set(0,-.06,-.08);mag.rotation.x=-.15;
    bolt=box(.02,.022,.06,sv,.05,.04,.05);
    B.add(box(.012,.042,.016,md,-.022,sh-.025,.12));B.add(box(.012,.042,.016,md,.022,sh-.025,.12));B.add(box(.056,.014,.016,md,0,sh-.045,.12));B.add(box(.012,.048,.014,md,0,sh-.025,-.4));
    lhp.set(-.21,0,.08);B.fill(210,{x:0,y:-.02,z:-.05,w:.08,h:.14,d:.5});
  }else if(id==="sniper"){
    sh=.138;B.add(box(.096,.12,.55,cm,0,-.01,.05));B.add(box(.1,.05,.5,gm,0,.05,.02));B.add(box(.084,.08,.45,cm,0,0,-.4));
    B.cyl(.023,.023,.75,dm,0,.03,-.6);B.vents(0,.055,-.9,-.35,12,.016);B.cyl(.033,.033,.12,dm,0,.03,-1);muz.position.set(0,.03,-1.06);
    B.add(box(.082,.14,.35,cm,0,-.02,.4));B.add(box(.086,.16,.04,dk,0,-.03,.58));B.add(box(.07,.04,.2,dk,0,.06,.42));
    const g=box(.075,.16,.08,dk,0,-.13,.18);g.rotation.x=.28;B.add(g);B.lines(.038,-.18,.18,.06,6,.016);
    B.cyl(.032,.032,.38,dm,0,sh,0);B.cyl(.04,.04,.06,dk,0,sh,-.18);B.cyl(.036,.036,.05,dk,0,sh,.17);
    B.cyl(.03,.03,.03,md,0,sh+.035,.02);B.add(box(.03,.05,.06,md,0,sh-.04,-.08));B.add(box(.03,.05,.06,md,0,sh-.04,.1));
    mag=buildMag(.068,.16,.12,dk);smag=buildMag(.068,.16,.12,dk);mag.position.set(0,-.08,0);
    bolt=box(.03,.028,.1,sv,.065,.045,.1);lhp.set(-.28,.04,-.1);rhp.set(.14,-.06,.46);B.fill(240,{x:0,y:0,z:-.1,w:.09,h:.12,d:.9});
  }else if(id==="shotgun"){
    sh=.075;B.add(box(.09,.11,.44,dm,0,0,.05));B.add(box(.094,.05,.4,gm,0,.04,.04));B.add(box(.078,.078,.42,dk,0,-.01,-.36));
    B.lines(.04,-.03,-.36,.36,8,.012);B.lines(-.04,-.03,-.36,.36,8,.012);B.cyl(.023,.023,.56,dm,0,.03,-.5);B.cyl(.019,.019,.48,md,0,-.02,-.44);
    B.add(box(.02,.02,.05,br,0,-.02,-.68));muz.position.set(0,.03,-.82);
    B.add(box(.075,.11,.3,dk,0,-.02,.38));B.add(box(.08,.14,.04,dm,0,-.03,.52));B.add(box(.06,.035,.16,dk,0,.06,.4));
    const g=box(.072,.15,.075,dk,0,-.12,.16);g.rotation.x=.25;B.add(g);
    B.add(box(.016,.035,.016,md,-.02,sh-.02,.16));B.add(box(.016,.035,.016,md,.02,sh-.02,.16));B.add(box(.014,.04,.014,mat(pixelTexture("#b83232",{noise:.1}),.6,.2),0,sh-.015,-.75));
    mag=new THREE.Group();mag.visible=false;smag=new THREE.Group();smag.visible=false;
    bolt=box(.025,.025,.08,sv,.058,.03,.06);lhp.set(-.25,.03,-.06);B.fill(215,{x:0,y:0,z:-.1,w:.09,h:.1,d:.6});
  }else if(id==="pistol"){
    sh=.078;B.add(box(.068,.085,.28,sv,0,-.01,-.02));B.add(box(.074,.065,.32,sv,0,.055,-.05));B.add(box(.076,.02,.3,gm,0,.085,-.05));
    B.lines(.038,.03,-.02,.14,7,.008);B.lines(-.038,.03,-.02,.14,7,.008);B.cyl(.021,.021,.12,dm,0,.045,-.25);
    muz.position.set(0,.045,-.34);const g=box(.066,.14,.08,dk,0,-.11,.06);g.rotation.x=.2;B.add(g);
    B.lines(.034,-.15,.06,.08,8,.01);B.lines(-.034,-.15,.06,.08,8,.01);B.add(box(.02,.01,.07,sv,0,-.05,.01));
    mag=buildMag(.05,.15,.065,sv);smag=buildMag(.05,.15,.065,sv);mag.position.set(0,-.11,.06);mag.rotation.x=.2;
    bolt=box(.02,.03,.06,dm,.042,.06,.05);
    B.add(box(.012,.03,.014,dm,-.018,sh-.015,.08));B.add(box(.012,.03,.014,dm,.018,sh-.015,.08));B.add(box(.014,.035,.014,dm,0,sh-.015,-.2));
    lhp.set(-.14,-.05,.22);rhp.set(.08,-.05,.32);B.fill(205,{x:0,y:0,z:-.05,w:.07,h:.1,d:.3});
  }else{
    sh=.098;B.add(box(.088,.1,.4,dk,0,0,0));B.add(box(.092,.05,.36,gm,0,.04,-.01));B.add(box(.082,.06,.34,dm,0,-.04,-.02));
    B.rail(0,.058,-.18,.16,.09,20);B.add(box(.076,.078,.24,dk,0,.006,-.31));B.vents(.04,.02,-.4,-.24,6,.014);B.vents(-.04,.02,-.4,-.24,6,.014);
    B.cyl(.018,.018,.34,dm,0,.014,-.42);B.cyl(.026,.026,.07,dm,0,.014,-.6);muz.position.set(0,.014,-.66);
    B.add(box(.07,.1,.22,dk,0,-.006,.3));B.add(box(.076,.13,.035,dk,0,-.01,.42));B.add(box(.05,.03,.16,dk,0,.05,.32));
    B.screws([[.045,.02,.28],[.045,-.04,.4],[-.045,.02,.28],[-.045,-.04,.4]]);
    const g=box(.07,.15,.075,dk,0,-.115,.11);g.rotation.x=.26;B.add(g);B.lines(.036,-.15,.11,.06,7,.014);B.lines(-.036,-.15,.11,.06,7,.014);
    B.add(box(.03,.012,.09,md,0,-.062,.02));B.add(box(.014,.04,.014,md,0,-.04,.03));B.add(box(.01,.035,.08,gm,.046,.025,.06));
    mag=buildMag(.058,.22,.095,dk);smag=buildMag(.058,.22,.095,dk);mag.position.set(0,-.05,-.06);mag.rotation.x=-.06;
    bolt=box(.02,.024,.075,md,.056,.03,.08);
    B.add(box(.014,.05,.016,md,-.026,sh-.03,.14));B.add(box(.014,.05,.016,md,.026,sh-.03,.14));B.add(box(.066,.014,.016,md,0,sh-.052,.14));
    B.add(box(.012,.055,.014,md,0,sh-.03,-.55));B.add(box(.042,.012,.014,md,0,sh-.004,-.55));
    B.fill(220,{x:0,y:0,z:-.1,w:.08,h:.1,d:.7});
  }
  if(st.hasMag){gun.add(mag);smag.visible=false;gun.add(smag)}
  gun.add(muz);gun.add(bolt);B.c+=2;
  const flash=new THREE.Group(),ft=pixelTexture("#ffd35a",{size:16,noise:0,draw:ctx=>{const p=(x:number,y:number,w:number,h:number,c:string)=>{ctx.fillStyle=c;ctx.fillRect(x,y,w,h)};p(6,2,4,12,"#fff3b0");p(2,6,12,4,"#fff3b0");p(4,4,8,8,"#ffd35a");p(6,6,4,4,"#fff")}});
  const fm=new THREE.MeshBasicMaterial({map:ft,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,toneMapped:false});
  for(let i=0;i<3;i++){const p=new THREE.Mesh(new THREE.PlaneGeometry(.35,.35),fm);p.rotation.z=i*Math.PI/3;flash.add(p)}
  flash.add(new THREE.PointLight(0xffcc66,0,6,2));flash.position.copy(muz.position);flash.visible=false;gun.add(flash);
  return{id,gun,magazine:mag,spareMag:smag,bolt,muzzle:muz,ejectionPort:ej,flash,sightHeight:sh,rearSightZ:.14,hasMag:!!st.hasMag,partCount:B.c,leftHandPos:lhp,rightHandPos:rhp};
}
