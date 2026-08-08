import { useEffect, useRef, useState, useCallback } from "react";
import { Game, type HudState, type GameMode } from "./game/Game";
import { Hud, ModeSelect, DeployScreen } from "./components/Hud";
import { WEAPON_ROASTER } from "./game/weapons";

const initialHud: HudState = {
  currentWeapon: WEAPON_ROASTER[0], allWeapons: WEAPON_ROASTER,
  ammo: 30, reserve: 180, score: 0, hits: 0, shots: 0,
  reloading: false, ads: 0, sprint: 0, sliding: false, spread: .012,
  fps: 60, locked: false, hitMarker: 0, posture: 0, partCount: 220,
  gameMode: "practice", playerHp: 100, playerMaxHp: 100,
  capturePoints: [], roundTime: 360, botsAlive: 0, botsTotal: 0,
  gameOver: false, gameResult: "",
  playerDead: false, respawnTimer: 0,
  diving: false, damageFlash: 0,
  hitDirection: null, hitDirectionTimer: 0,
  botQueueLeft: 0,
  deployed: false, spawnPoints: [], previewSpawn: 0, loadoutWeapon: "ar",
  inVehicle: false, vehType: "apc", vehSpeed: 0, vehRPM: 0, vehGear: "-",
  vehThrottle: 0, vehBrake: 0, vehHandbrake: false, vehHp: 0,
  vehAlt: 0, vehVsi: 0, nearVehicle: false,
};

export default function App() {
  const mountRef = useRef<HTMLDivElement>(null);
  const gameRef = useRef<Game | null>(null);
  const [hud, setHud] = useState<HudState>(initialHud);
  const [sens, setSens] = useState(1);
  const [mode, setMode] = useState<GameMode | null>(null);

  const startGame = useCallback((m: GameMode) => {
    if (gameRef.current) { gameRef.current.dispose(); gameRef.current = null; }
    setHud({ ...initialHud, gameMode: m });
    setMode(m);
    requestAnimationFrame(() => {
      if (!mountRef.current) return;
      const game = new Game(mountRef.current, (s) => setHud({ ...s }), m);
      game.sensitivity = sens;
      gameRef.current = game;
    });
  }, [sens]);

  const quitToMenu = useCallback(() => {
    if (gameRef.current) { gameRef.current.dispose(); gameRef.current = null; }
    setMode(null);
    setHud(initialHud);
  }, []);

  useEffect(() => () => { if (gameRef.current) { gameRef.current.dispose(); gameRef.current = null; } }, []);
  useEffect(() => { if (gameRef.current) gameRef.current.sensitivity = sens; }, [sens]);

  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.code === "Escape" && hud.gameOver) quitToMenu(); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [hud.gameOver, quitToMenu]);

  const modeTitle = mode === "practice" ? "🎯 练习场 · 靶场地图"
    : mode === "bot_attack" ? "⚔️ 人机对战 · 进攻方"
    : "🛡️ 人机对战 · 防守方";

  return (
    <div className="relative h-screen w-screen select-none overflow-hidden bg-slate-950 font-sans">
      <div ref={mountRef} className="absolute inset-0 [&>canvas]:block [&>canvas]:h-full [&>canvas]:w-full" />

      {/* 部署阶段：选择出生点 + 单一武器 */}
      {mode && !hud.deployed && !hud.gameOver && (
        <DeployScreen
          hud={hud}
          onHoverSpawn={(i) => gameRef.current?.setPreviewSpawn(i)}
          onDeploy={(weaponId, spawnIndex) => {
            gameRef.current?.deploy(weaponId, spawnIndex);
            gameRef.current?.requestLock();
          }}
          onQuit={quitToMenu}
        />
      )}

      {/* 已部署：游戏内 HUD */}
      {mode && hud.deployed && <Hud hud={hud} />}

      {/* 已部署但鼠标未锁定：暂停/恢复提示 */}
      {mode && hud.deployed && !hud.locked && !hud.gameOver && (
        <div className="absolute inset-0 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm z-50 p-4">
          <div className="w-[440px] max-w-[92vw] rounded-2xl border border-white/10 bg-slate-900/95 p-7 text-white text-center">
            <div className="text-xl font-extrabold mb-2">{modeTitle}</div>
            <div className="mb-5">
              <div className="mb-2 flex justify-between text-xs text-slate-400"><span>鼠标灵敏度</span><span className="font-mono text-amber-400">{sens.toFixed(2)}x</span></div>
              <input type="range" min={.2} max={3} step={.05} value={sens} onChange={e => setSens(parseFloat(e.target.value))} className="w-full accent-amber-400" />
            </div>
            <button onClick={() => gameRef.current?.requestLock()} className="w-full rounded-xl bg-gradient-to-r from-amber-500 to-amber-400 py-3 text-base font-black text-slate-950 transition hover:brightness-110 active:scale-[0.98]">点击恢复战斗 · 锁定鼠标</button>
            <button onClick={quitToMenu} className="mt-3 w-full rounded-xl border border-white/15 bg-white/5 py-2.5 text-sm font-bold text-slate-300 transition hover:bg-white/10">← 返回模式选择</button>
          </div>
        </div>
      )}

      {/* 游戏结束 */}
      {mode && hud.gameOver && (
        <div className="absolute bottom-10 left-1/2 -translate-x-1/2 z-[60]">
          <button onClick={quitToMenu} className="rounded-xl bg-amber-500 px-8 py-3 font-black text-slate-950 shadow-2xl transition hover:brightness-110 active:scale-95">返回模式选择 (ESC)</button>
        </div>
      )}

      {/* 模式选择 */}
      {!mode && <ModeSelect onSelect={startGame} />}
    </div>
  );
}
