import React from "react";
import type { HudState, GameMode } from "../game/Game";
import type { CapturePoint } from "../game/bot";

const Key = ({ children }: { children: React.ReactNode }) => (
  <kbd className="inline-flex h-6 min-w-[24px] items-center justify-center rounded bg-gradient-to-t from-slate-800 to-slate-700 px-2 font-mono text-[11px] font-bold text-white shadow-[0_2px_0_#090d16,inset_0_1px_1px_rgba(255,255,255,0.2)]">{children}</kbd>
);

function Crosshair({ hud }: { hud: HudState }) {
  if ((hud.currentWeapon?.isSniper && hud.ads > .65)) return null;
  if (hud.inVehicle) {
    return (
      <div className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-20">
        <div className="relative h-24 w-24">
          <div className="absolute inset-0 rounded-full border-2 border-amber-400/70" />
          <div className="absolute left-1/2 top-0 h-6 w-[2px] -translate-x-1/2 bg-amber-400" />
          <div className="absolute left-1/2 bottom-0 h-6 w-[2px] -translate-x-1/2 bg-amber-400" />
          <div className="absolute top-1/2 left-0 w-6 h-[2px] -translate-y-1/2 bg-amber-400" />
          <div className="absolute top-1/2 right-0 w-6 h-[2px] -translate-y-1/2 bg-amber-400" />
          <div className="absolute left-1/2 top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-red-500 shadow-[0_0_8px_red]" />
        </div>
      </div>
    );
  }
  const gap = 3 + hud.spread * 460, len = 8 - hud.ads * 3, op = .9 - hud.ads * .6;
  const bar = "absolute bg-white shadow-[0_0_3px_rgba(0,0,0,0.9)]";
  return (
    <div className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2" style={{ opacity: op }}>
      <div className={bar} style={{ width: 2, height: len, left: -1, top: gap }} />
      <div className={bar} style={{ width: 2, height: len, left: -1, top: -gap - len }} />
      <div className={bar} style={{ height: 2, width: len, top: -1, left: gap }} />
      <div className={bar} style={{ height: 2, width: len, top: -1, left: -gap - len }} />
      <div className="absolute -left-[2px] -top-[2px] h-1 w-1 rounded-full bg-cyan-400 shadow-[0_0_4px_cyan]" />
      {hud.hitMarker > 0 && (
        <div className="absolute -left-4 -top-4 h-8 w-8" style={{ opacity: hud.hitMarker / .24 }}>
          <div className="absolute left-0 top-0 h-[2.5px] w-2.5 rotate-45 bg-red-500 shadow-[0_0_6px_red]" />
          <div className="absolute right-0 top-0 h-[2.5px] w-2.5 -rotate-45 bg-red-500 shadow-[0_0_6px_red]" />
          <div className="absolute bottom-0 left-0 h-[2.5px] w-2.5 -rotate-45 bg-red-500 shadow-[0_0_6px_red]" />
          <div className="absolute bottom-0 right-0 h-[2.5px] w-2.5 rotate-45 bg-red-500 shadow-[0_0_6px_red]" />
        </div>
      )}
    </div>
  );
}

function SniperScope({ hud }: { hud: HudState }) {
  if (!hud.currentWeapon?.isSniper || hud.ads <= .65) return null;
  return (
    <div className="pointer-events-none absolute inset-0 z-40 flex items-center justify-center overflow-hidden">
      <div className="relative h-[74vh] w-[74vh] rounded-full bg-transparent shadow-[0_0_0_100vw_rgba(0,0,0,0.97)] ring-[10px] ring-black">
        <div className="absolute inset-0 rounded-full shadow-[inset_0_0_60px_35px_rgba(0,0,0,0.85)]" />
        <div className="absolute left-1/2 top-0 h-full w-[1.5px] -translate-x-1/2 bg-red-600/90" />
        <div className="absolute top-1/2 left-0 h-[1.5px] w-full -translate-y-1/2 bg-red-600/90" />
        <div className="absolute top-1/2 left-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-amber-400 shadow-[0_0_8px_#f59e0b]" />
      </div>
    </div>
  );
}

function CapturePointHud({ cp }: { cp: CapturePoint }) {
  const col = cp.owner === "attacker" ? "text-red-400 border-red-500/40 bg-red-500/10" : cp.owner === "defender" ? "text-blue-400 border-blue-500/40 bg-blue-500/10" : "text-slate-400 border-white/20 bg-white/5";
  return (
    <div className={`flex items-center gap-2 rounded-lg border px-3 py-1.5 font-mono text-xs ${col}`}>
      <span className="text-lg font-black">{cp.id}</span>
      <div className="flex-1">
        <div className="font-bold">{cp.name}</div>
        {cp.progress > 0 && !cp.contested && (<div className="mt-1 h-1.5 w-full rounded-full bg-black/40 overflow-hidden"><div className="h-full bg-amber-400 transition-all" style={{ width: `${cp.progress * 100}%` }} /></div>)}
        {cp.contested && <div className="text-amber-400 text-[10px] animate-pulse">⚠ 争夺中</div>}
      </div>
      <span className="text-[10px] uppercase font-bold">{cp.owner === "attacker" ? "已攻占" : cp.owner === "defender" ? "防守中" : "中立"}</span>
    </div>
  );
}

function HitDirection({ hud }: { hud: HudState }) {
  if (!hud.hitDirection || hud.hitDirectionTimer <= 0) return null;
  const labels = {
    front: { text: "▲", cls: "left-1/2 top-8 -translate-x-1/2" },
    back: { text: "▼", cls: "bottom-8 left-1/2 -translate-x-1/2" },
    left: { text: "◀", cls: "left-8 top-1/2 -translate-y-1/2" },
    right: { text: "▶", cls: "right-8 top-1/2 -translate-y-1/2" },
  } as const;
  const marker = labels[hud.hitDirection];
  return (
    <div className={`pointer-events-none absolute z-40 ${marker.cls}`} style={{ opacity: Math.min(1, hud.hitDirectionTimer * 2) }}>
      <div className="text-5xl font-black text-red-500 drop-shadow-[0_0_8px_rgba(239,68,68,0.95)] animate-pulse">{marker.text}</div>
      <div className="-mt-1 text-center font-mono text-[9px] font-bold uppercase tracking-widest text-red-300">incoming</div>
    </div>
  );
}

function clampN(v: number, a: number, b: number) { return Math.max(a, Math.min(b, v)); }

function VehicleDash({ hud }: { hud: HudState }) {
  if (!hud.inVehicle) return null;
  const isHeli = hud.vehType === "heli";
  const rpmPct = clampN(hud.vehRPM / (isHeli ? 450 : 3200), 0, 1);
  const redline = isHeli ? hud.vehRPM > 410 : hud.vehRPM > 3000;
  const needleDeg = -120 + rpmPct * 240;
  return (
    <>
      <div className="pointer-events-none absolute inset-0 z-10" style={{ boxShadow: "inset 0 0 180px 60px rgba(0,0,0,0.75)" }} />
      <div className="pointer-events-none absolute top-0 left-0 right-0 h-[12vh] bg-gradient-to-b from-black/90 to-transparent z-10" />
      <div className="pointer-events-none absolute bottom-6 left-1/2 -translate-x-1/2 z-20 flex items-end gap-5">
        <div className="relative h-32 w-32 rounded-full border-4 border-[#2a2d3a] bg-[#0b0e16]/95 shadow-2xl">
          <div className="absolute inset-2 rounded-full border border-white/10" />
          {Array.from({ length: 9 }).map((_, i) => { const a = -120 + (i / 8) * 240; return (<div key={i} className="absolute left-1/2 top-1/2 origin-bottom" style={{ height: 50, width: 2, marginLeft: -1, marginTop: -50, transform: `rotate(${a}deg)` }}><div className={`h-3 w-full ${i >= 7 ? "bg-red-500" : "bg-white/60"}`} /></div>); })}
          <div className="absolute left-1/2 top-1/2 origin-bottom transition-transform duration-75" style={{ height: 46, width: 3, marginLeft: -1.5, marginTop: -46, transform: `rotate(${needleDeg}deg)` }}><div className={`h-full w-full rounded-t ${redline ? "bg-red-500 shadow-[0_0_8px_red]" : "bg-amber-400 shadow-[0_0_6px_#f59e0b]"}`} /></div>
          <div className="absolute left-1/2 top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-slate-600" />
          <div className="absolute bottom-4 left-1/2 -translate-x-1/2 font-mono text-[9px] text-slate-400">{isHeli ? "ROTOR" : "RPM"}</div>
          <div className="absolute bottom-9 left-1/2 -translate-x-1/2 font-mono text-xs font-bold text-white tabular-nums">{Math.round(hud.vehRPM)}</div>
        </div>
        <div className="flex flex-col items-center rounded-xl border-2 border-[#2a2d3a] bg-[#0b0e16]/95 px-6 py-3 shadow-2xl min-w-[140px]">
          <div className="font-mono text-5xl font-black tabular-nums text-white leading-none">{Math.round(hud.vehSpeed)}</div>
          <div className="font-mono text-[10px] tracking-[3px] text-slate-400 mt-1">KM/H</div>
          <div className={`mt-2 flex h-9 w-20 items-center justify-center rounded-lg border-2 font-mono text-xl font-black ${isHeli ? "border-cyan-500 text-cyan-400 bg-cyan-500/10" : hud.vehGear === "R" ? "border-red-500 text-red-400 bg-red-500/10" : "border-emerald-500 text-emerald-400 bg-emerald-500/10"}`}>{isHeli ? `${Math.round(hud.vehAlt)}m` : hud.vehGear}</div>
        </div>
        <div className="flex flex-col gap-2 rounded-xl border-2 border-[#2a2d3a] bg-[#0b0e16]/95 p-3 shadow-2xl w-36">
          {isHeli ? (
            <>
              <div><div className="flex justify-between font-mono text-[9px] text-slate-400 mb-1"><span>垂直升降速</span><span className={hud.vehVsi >= 0 ? "text-emerald-400" : "text-amber-400"}>{hud.vehVsi > 0 ? "+" : ""}{hud.vehVsi.toFixed(1)} m/s</span></div><div className="h-2 w-full rounded-full bg-slate-800 overflow-hidden"><div className="h-full bg-cyan-400 transition-all" style={{ width: `${clampN((hud.vehVsi + 10) / 20, 0, 1) * 100}%` }} /></div></div>
              <div className="rounded bg-cyan-500/20 px-2 py-1 text-center font-mono text-[10px] font-bold text-cyan-300 border border-cyan-500/40">🚁 战术武装直升机</div>
            </>
          ) : (
            <>
              <div><div className="flex justify-between font-mono text-[9px] text-slate-400 mb-1"><span>油门</span><span>{Math.round(hud.vehThrottle * 100)}%</span></div><div className="h-2 w-full rounded-full bg-slate-800 overflow-hidden"><div className="h-full bg-emerald-500 transition-all" style={{ width: `${hud.vehThrottle * 100}%` }} /></div></div>
              <div><div className="flex justify-between font-mono text-[9px] text-slate-400 mb-1"><span>制动</span><span>{Math.round(hud.vehBrake * 100)}%</span></div><div className="h-2 w-full rounded-full bg-slate-800 overflow-hidden"><div className="h-full bg-red-500 transition-all" style={{ width: `${hud.vehBrake * 100}%` }} /></div></div>
              <div className={`rounded px-2 py-1 text-center font-mono text-[10px] font-bold ${hud.vehHandbrake ? "bg-red-500/25 text-red-400 border border-red-500/50 animate-pulse" : "bg-slate-800 text-slate-500"}`}>{hud.vehHandbrake ? "⛔ 手刹已拉起" : "手刹释放"}</div>
            </>
          )}
        </div>
      </div>
      <div className="pointer-events-none absolute bottom-6 left-6 z-20 rounded-xl border border-white/10 bg-slate-950/85 p-3 text-[11px] text-slate-300 backdrop-blur-md space-y-1.5 w-[240px]">
        <div className="font-mono text-[10px] tracking-[2px] text-amber-400 font-bold border-b border-white/10 pb-1.5">{isHeli ? "直升机驾驶" : "装甲车驾驶"}</div>
        {isHeli ? (
          <>
            <div className="flex justify-between"><span>总距拉升/下降</span><span><Key>Space</Key>/<Key>Ctrl</Key></span></div>
            <div className="flex justify-between"><span>俯仰(前进/后退)</span><span><Key>W</Key>/<Key>S</Key></span></div>
            <div className="flex justify-between"><span>滚转(左右倾飞)</span><span><Key>A</Key>/<Key>D</Key></span></div>
            <div className="flex justify-between"><span>尾舵(偏航转向)</span><span><Key>Q</Key>/<Key>E</Key></span></div>
            <div className="flex justify-between"><span>加特林机枪开火</span><span><Key>M1</Key></span></div>
          </>
        ) : (
          <>
            <div className="flex justify-between"><span>油门 / 制动</span><span><Key>W</Key>/<Key>S</Key></span></div>
            <div className="flex justify-between"><span>转向</span><span><Key>A</Key>/<Key>D</Key></span></div>
            <div className="flex justify-between"><span>手刹(甩尾)</span><span><Key>Space</Key></span></div>
            <div className="flex justify-between"><span>发动机启停</span><span><Key>V</Key></span></div>
            <div className="flex justify-between"><span>炮塔开火</span><span><Key>M1</Key></span></div>
          </>
        )}
        <div className="flex justify-between text-amber-400 font-bold"><span>离开载具</span><span><Key>E</Key></span></div>
      </div>
    </>
  );
}

export function Hud({ hud }: { hud: HudState }) {
  const acc = hud.shots ? Math.round((hud.hits / hud.shots) * 100) : 0;
  const isCombat = hud.gameMode !== "practice";
  const mm = Math.floor(hud.roundTime / 60); const ss = Math.floor(hud.roundTime % 60);

  return (
    <>
      {hud.damageFlash > 0 && (
        <div className="pointer-events-none absolute inset-0 z-40 transition-opacity duration-75" style={{ opacity: hud.damageFlash, background: "radial-gradient(circle at 50% 50%, rgba(220, 38, 38, 0) 25%, rgba(220, 38, 38, 0.45) 65%, rgba(185, 28, 28, 0.85) 100%)", boxShadow: "inset 0 0 120px 40px rgba(220, 38, 38, 0.8)" }}><div className="absolute inset-0 bg-red-600/10 mix-blend-overlay animate-pulse" /></div>
      )}
      <SniperScope hud={hud} />
      <VehicleDash hud={hud} />
      <HitDirection hud={hud} />
      {!hud.inVehicle && (<div className="pointer-events-none absolute inset-0 transition-opacity" style={{ opacity: !hud.currentWeapon?.isSniper ? hud.ads : 0, background: "radial-gradient(circle at 50% 50%, rgba(0,0,0,0) 30%, rgba(0,0,0,0.5) 75%, rgba(0,0,0,0.95) 100%)" }} />)}
      <Crosshair hud={hud} />

      {hud.nearVehicle && !hud.inVehicle && !hud.playerDead && (
        <div className="pointer-events-none absolute left-1/2 top-[58%] -translate-x-1/2 z-20 rounded-lg border border-amber-400/50 bg-black/80 px-5 py-2.5 backdrop-blur-md"><span className="font-mono text-sm text-white">按 <Key>E</Key> 进入载具</span></div>
      )}

      {hud.playerDead && (
        <div className="pointer-events-none absolute inset-0 z-50 flex flex-col items-center justify-center bg-red-950/80 backdrop-blur-md">
          <div className="rounded-2xl border-2 border-red-500/50 bg-slate-950/90 p-8 text-center shadow-[0_0_80px_rgba(239,68,68,0.5)]">
            <div className="font-mono text-xs font-bold uppercase tracking-[4px] text-red-400 mb-2">CRITICAL DAMAGE · KIA</div>
            <div className="text-4xl font-black text-white tracking-tight mb-4">你已阵亡</div>
            <div className="flex items-center justify-center gap-3">
              <span className="text-sm text-slate-300">重新部署剩余:</span>
              <span className="font-mono text-5xl font-black text-amber-400 tabular-nums">{Math.ceil(hud.respawnTimer)}</span>
              <span className="text-sm text-slate-300">秒</span>
            </div>
            <div className="mt-6 h-1.5 w-64 rounded-full bg-slate-800 overflow-hidden mx-auto"><div className="h-full bg-gradient-to-r from-red-500 to-amber-400 transition-all duration-100" style={{ width: `${(hud.respawnTimer / 3) * 100}%` }} /></div>
          </div>
        </div>
      )}

      {hud.diving && (
        <div className="pointer-events-none absolute left-1/2 top-[62%] -translate-x-1/2 z-30">
          <div className="rounded-full border-2 border-violet-400 bg-violet-500/25 px-6 py-2 font-mono text-sm font-black text-violet-200 shadow-[0_0_30px_rgba(139,92,246,0.7)] backdrop-blur-md animate-pulse">🕊️ 空中飞扑 · DIVE</div>
        </div>
      )}
      {!hud.diving && (hud.sliding || hud.posture > 0) && !hud.inVehicle && (
        <div className="pointer-events-none absolute left-1/2 top-[64%] -translate-x-1/2 z-20">
          <div className={`rounded-full border px-4 py-1.5 font-mono text-xs font-bold backdrop-blur-md ${hud.sliding ? "border-cyan-400 bg-cyan-500/25 text-cyan-200 shadow-[0_0_20px_rgba(6,182,212,0.6)]" : hud.posture === 2 ? "border-amber-400/60 bg-amber-500/15 text-amber-300" : "border-blue-400/60 bg-blue-500/15 text-blue-300"}`}>{hud.sliding ? "⚡ 战术滑铲" : hud.posture === 2 ? "🔻 卧倒伏地" : "🔹 战术下蹲"}</div>
        </div>
      )}

      {isCombat && (
        <div className="pointer-events-none absolute left-1/2 bottom-32 -translate-x-1/2 w-64">
          <div className="h-3 w-full rounded-full bg-black/60 border border-white/10 overflow-hidden"><div className={`h-full transition-all ${hud.playerHp > 60 ? "bg-gradient-to-r from-emerald-500 to-emerald-400" : hud.playerHp > 30 ? "bg-gradient-to-r from-amber-500 to-amber-400" : "bg-gradient-to-r from-red-600 to-red-500 animate-pulse"}`} style={{ width: `${(hud.playerHp / hud.playerMaxHp) * 100}%` }} /></div>
          <div className="text-center mt-1 font-mono text-xs text-white/80">{Math.ceil(hud.playerHp)} / {hud.playerMaxHp} HP</div>
        </div>
      )}

      {isCombat && hud.botQueueLeft > 0 && (
        <div className="pointer-events-none absolute right-5 top-20 rounded-lg border border-amber-500/30 bg-slate-950/85 px-3 py-2 font-mono text-xs text-amber-300 backdrop-blur-md">
          <div className="flex items-center gap-2"><span className="inline-block h-1.5 w-1.5 rounded-full bg-amber-400 animate-ping" /><span>增援部署中 · 剩余 {hud.botQueueLeft} 名</span></div>
          <div className="mt-1.5 h-1 w-40 rounded-full bg-slate-800 overflow-hidden"><div className="h-full bg-amber-400 transition-all duration-500" style={{ width: `${((70 - hud.botQueueLeft) / 70) * 100}%` }} /></div>
        </div>
      )}

      {isCombat && hud.capturePoints.length > 0 && (
        <div className="pointer-events-none absolute top-4 left-1/2 -translate-x-1/2 flex items-center gap-3">
          <div className="rounded-lg border border-white/20 bg-black/60 px-4 py-2 font-mono text-2xl font-black text-white tabular-nums backdrop-blur-md">{mm}:{ss.toString().padStart(2, "0")}</div>
          <div className="flex gap-2">{hud.capturePoints.map(cp => <CapturePointHud key={cp.id} cp={cp} />)}</div>
        </div>
      )}

      {hud.gameOver && (
        <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-black/60 backdrop-blur-sm">
          <div className="rounded-2xl border border-amber-400/30 bg-slate-900/90 p-10 text-center">
            <div className="text-4xl font-extrabold text-amber-400 mb-3">ROUND OVER</div>
            <div className="text-xl text-white font-bold">{hud.gameResult}</div>
            <div className="mt-4 text-sm text-slate-300">得分: {hud.score} · 命中率: {acc}%</div>
            <div className="mt-4 text-sm text-slate-400">按 ESC 返回大厅</div>
          </div>
        </div>
      )}

      <div className="pointer-events-none absolute left-5 top-5 flex flex-col gap-2 font-mono text-white">
        <div className="flex items-center gap-3 rounded-xl border border-white/10 bg-slate-950/80 p-3 backdrop-blur-md">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-gradient-to-br from-amber-500 to-amber-600 text-slate-950 font-black text-lg">★</div>
          <div><div className="text-[10px] uppercase tracking-[0.3em] text-amber-400">Score</div><div className="text-2xl font-black tabular-nums">{hud.score.toLocaleString()}</div></div>
        </div>
        <div className="rounded-lg border border-white/5 bg-slate-900/60 px-3 py-1.5 text-xs text-slate-300 backdrop-blur-md">命中 {hud.hits}/{hud.shots} · 精准 {acc}%{isCombat && ` · Bot ${hud.botsAlive}/${hud.botsTotal}`}</div>
      </div>

      <div className="pointer-events-none absolute right-5 top-5 rounded-md border border-white/10 bg-slate-950/80 px-3 py-1 font-mono text-xs text-white backdrop-blur-md">{hud.fps} FPS · {hud.gameMode === "practice" ? "练习场" : hud.gameMode === "bot_attack" ? "人机·进攻" : "人机·防守"}</div>

      <div className={`pointer-events-none absolute bottom-6 right-6 flex flex-col items-end gap-2 font-mono ${hud.inVehicle ? "hidden" : ""}`}>
        <div className="flex w-[260px] flex-col rounded-xl border border-white/15 bg-gradient-to-t from-slate-950 via-slate-900/90 to-slate-900/70 p-3 backdrop-blur-md">
          <div className="flex items-center justify-between text-slate-400 border-b border-white/10 pb-1.5 mb-1.5"><span className="text-[10px] uppercase tracking-widest text-amber-400 font-bold">{hud.currentWeapon?.type}</span><span className="text-xs font-bold text-white">{hud.currentWeapon?.name}</span></div>
          <div className="flex items-baseline justify-between"><span className={`text-4xl font-black tabular-nums ${hud.ammo === 0 ? "text-red-500" : "text-white"}`}>{hud.ammo.toString().padStart(2, "0")}</span><span className="text-lg font-bold text-slate-500">/ <span className="text-amber-400/90">{hud.reserve}</span></span></div>
          <div className="mt-2 flex flex-wrap gap-[3px] justify-end">{Array.from({ length: Math.min(35, hud.currentWeapon?.magSize || 30) }).map((_, i) => (<span key={i} className={`h-3 w-[4px] rounded-sm ${i < hud.ammo ? "bg-gradient-to-t from-amber-500 to-amber-300 shadow-[0_0_4px_rgba(245,158,11,0.5)]" : "bg-white/10"}`} />))}</div>
          {hud.reloading && <div className="mt-2 text-center text-xs font-bold text-amber-400 animate-pulse">RELOADING...</div>}
        </div>
      </div>

      {!hud.inVehicle && (
        <div className="pointer-events-none absolute bottom-6 left-6 rounded-xl border border-white/10 bg-slate-950/80 p-3 text-[11px] text-slate-300 backdrop-blur-md space-y-1.5 w-[250px]">
          <div className="flex justify-between"><span>开火/开镜</span><span><Key>M1</Key>+<Key>M2</Key></span></div>
          <div className="flex justify-between"><span>换弹/检视</span><span><Key>R</Key>/<Key>F</Key></span></div>
          <div className="flex justify-between"><span>战术滑铲</span><span><Key>Shift+W</Key>+<Key>C</Key></span></div>
          <div className="flex justify-between"><span>蹲下/趴下</span><span><Key>C</Key>/<Key>Z</Key></span></div>
          <div className="flex justify-between text-violet-300"><span>空中飞扑</span><span><Key>Space</Key>+<Key>Z</Key></span></div>
          {isCombat && <div className="flex justify-between text-amber-400"><span>进入载具</span><span><Key>E</Key></span></div>}
        </div>
      )}
    </>
  );
}

/* ===================== 部署阶段界面（选择出生点 + 单一武器） ===================== */
export function DeployScreen({ hud, onDeploy, onHoverSpawn, onQuit }: {
  hud: HudState;
  onDeploy: (weaponId: string, spawnIndex: number) => void;
  onHoverSpawn: (index: number) => void;
  onQuit: () => void;
}) {
  const [spawn, setSpawn] = React.useState(0);
  const [weapon, setWeapon] = React.useState(hud.loadoutWeapon || "ar");
  const points = hud.spawnPoints;

  return (
    <div className="absolute inset-0 z-[80] flex flex-col bg-gradient-to-br from-slate-950/85 via-slate-900/80 to-slate-950/90 backdrop-blur-sm">
      <div className="flex flex-1 items-stretch gap-5 p-6 overflow-hidden">
        {/* 出生点选择 */}
        <div className="flex w-[280px] flex-col">
          <div className="mb-1 font-mono text-[10px] uppercase tracking-[3px] text-cyan-400 font-bold">STEP 1 · 选择出生点</div>
          <h2 className="mb-3 text-xl font-black text-white">部署位置</h2>
          <div className="flex flex-col gap-2 overflow-y-auto pr-1">
            {points.map((p, i) => {
              const sel = spawn === i;
              return (
                <button key={p.id} onClick={() => { setSpawn(i); onHoverSpawn(i); }} onMouseEnter={() => onHoverSpawn(i)}
                  className={`rounded-xl border p-3 text-left transition ${sel ? "border-cyan-400 bg-cyan-500/15 shadow-[0_0_18px_rgba(6,182,212,0.3)]" : "border-white/10 bg-white/[0.04] hover:border-white/25"}`}>
                  <div className="flex items-center justify-between">
                    <span className={`font-bold ${sel ? "text-cyan-300" : "text-slate-200"}`}>{p.name}</span>
                    <span className={`font-mono text-[10px] ${sel ? "text-cyan-400" : "text-slate-500"}`}>{p.x},{p.z}</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* 中央预览信息 */}
        <div className="flex flex-1 flex-col items-center justify-center">
          <div className="rounded-2xl border border-white/10 bg-slate-950/60 px-8 py-6 text-center backdrop-blur-md">
            <div className="font-mono text-[10px] uppercase tracking-[3px] text-amber-400 font-bold mb-1">DEPLOY PREVIEW</div>
            <div className="text-2xl font-black text-white">{points[spawn]?.name}</div>
            <div className="mt-1 text-xs text-slate-400">悬停或点击左侧出生点，相机将环绕预览</div>
            <div className="mt-4 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-2 font-mono text-xs text-amber-300">已选武器 · 仅可携带 1 件</div>
          </div>
        </div>

        {/* 武器选择（单一） */}
        <div className="flex w-[360px] flex-col">
          <div className="mb-1 font-mono text-[10px] uppercase tracking-[3px] text-amber-400 font-bold">STEP 2 · 选择武器（仅 1 件）</div>
          <h2 className="mb-3 text-xl font-black text-white">单兵主武器</h2>
          <div className="flex flex-col gap-2 overflow-y-auto pr-1">
            {hud.allWeapons.map(w => {
              const sel = weapon === w.id;
              return (
                <button key={w.id} onClick={() => setWeapon(w.id)}
                  className={`rounded-xl border p-3 text-left transition ${sel ? "border-amber-400 bg-amber-500/15 shadow-[0_0_18px_rgba(245,158,11,0.3)]" : "border-white/10 bg-white/[0.04] hover:border-white/25"}`}>
                  <div className="flex items-center justify-between">
                    <div>
                      <div className={`font-black ${sel ? "text-amber-300" : "text-white"}`}>{w.name}</div>
                      <div className="font-mono text-[10px] text-slate-500">{w.type}</div>
                    </div>
                    <div className="text-right font-mono text-[10px] text-slate-400">
                      <div>{w.magSize} 发</div><div>{w.fireRate.toFixed(2)}s</div>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* 底部确认 */}
      <div className="flex items-center justify-between border-t border-white/10 bg-slate-950/80 px-6 py-4">
        <button onClick={onQuit} className="rounded-lg border border-white/15 bg-white/5 px-5 py-2.5 text-sm font-bold text-slate-300 hover:bg-white/10">← 返回模式选择</button>
        <button onClick={() => onDeploy(weapon, spawn)} className="rounded-xl bg-gradient-to-r from-amber-500 to-amber-400 px-12 py-3.5 text-lg font-black tracking-wider text-slate-950 shadow-[0_0_30px_rgba(245,158,11,0.4)] transition hover:brightness-110 active:scale-[0.98]">► 确认部署 · 进入战场</button>
      </div>
    </div>
  );
}

/* ===================== 模式选择 ===================== */
export function ModeSelect({ onSelect }: { onSelect: (mode: GameMode) => void }) {
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-slate-950/95 z-50 p-4">
      <div className="relative w-[720px] max-w-[95vw] rounded-2xl border-2 border-white/15 bg-gradient-to-b from-slate-900 to-slate-950 p-8 text-white overflow-hidden">
        <div className="absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r from-amber-500 via-cyan-400 to-amber-500" />
        <div className="mb-2 font-mono text-[11px] uppercase tracking-[3px] text-amber-400 font-bold flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-amber-400 animate-ping" />VOXEL FPS · SELECT GAME MODE</div>
        <h1 className="text-3xl font-extrabold tracking-tight mb-2">选择游戏模式</h1>
        <p className="text-sm text-slate-400 mb-6">方块手臂射击 · 部署前选择出生点与单一武器</p>

        <div className="grid grid-cols-2 gap-4 mb-6">
          <button onClick={() => onSelect("practice")} className="flex flex-col rounded-xl border-2 border-white/15 bg-white/[0.04] p-5 text-left transition hover:border-amber-400 hover:bg-amber-400/10 active:scale-[0.98]">
            <div className="text-xl font-black text-amber-400 mb-1">🎯 练习场</div>
            <div className="text-sm text-slate-300">靶场地图 · 自由打靶练枪</div>
            <div className="mt-2 text-xs text-amber-400/70">选择射击位与武器后开始</div>
          </button>
          <button onClick={() => onSelect("bot_attack")} className="flex flex-col rounded-xl border-2 border-red-500/30 bg-red-500/[0.04] p-5 text-left transition hover:border-red-400 hover:bg-red-400/10 active:scale-[0.98]">
            <div className="text-xl font-black text-red-400 mb-1">⚔️ 人机对战 · 进攻</div>
            <div className="text-sm text-slate-300">战壕地图 · 攻占 3 个据点</div>
            <div className="mt-2 text-xs text-red-400/70">70 名 AI 逐秒入场 · 6 分钟</div>
          </button>
          <button onClick={() => onSelect("bot_defend")} className="flex flex-col rounded-xl border-2 border-blue-500/30 bg-blue-500/[0.04] p-5 text-left transition hover:border-blue-400 hover:bg-blue-400/10 active:scale-[0.98]">
            <div className="text-xl font-black text-blue-400 mb-1">🛡️ 人机对战 · 防守</div>
            <div className="text-sm text-slate-300">战壕地图 · 死守 3 个据点</div>
            <div className="mt-2 text-xs text-blue-400/70">70 名 AI 逐秒入场 · 6 分钟</div>
          </button>
          <div className="flex flex-col rounded-xl border-2 border-white/10 bg-white/[0.02] p-5 text-left opacity-60">
            <div className="text-xl font-black text-slate-500 mb-1">🌐 局域网联机</div>
            <div className="text-sm text-slate-500">已下线</div>
            <div className="mt-2 text-xs text-slate-600">爆破模式与联机已移除</div>
          </div>
        </div>

        <div className="rounded-xl border border-white/10 bg-black/30 p-4 text-xs text-slate-400 space-y-1">
          <div className="text-amber-400 font-bold font-mono">部署与战斗说明:</div>
          <div>· 进入游戏后先在<strong className="text-cyan-300">部署界面</strong>选择<strong>出生点</strong>与<strong>唯一主武器</strong>（仅可携带 1 件，无法切换）</div>
          <div>· 战壕地图可驾驶装甲车与战术直升机（按 <code className="text-amber-300">E</code> 上车）</div>
          <div>· 受击有方向指示、屏幕红闪与镜头反震；命中 AI 有击杀反馈</div>
        </div>
      </div>
    </div>
  );
}
