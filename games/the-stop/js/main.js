// 進入點
import { Game } from './game.js';
import './story.js';
const msg = document.getElementById('bootMsg');
const bar = document.getElementById('bootBar');
bar.style.width = '60%';
let game;
try {
  game = new Game();
  const params = new URLSearchParams(location.search);
  const start = params.get('level');
  if (start) {
    game.loadLevel(start, params.get('at') || 'start');
    game.state = 'play';
    game.hud.show(true);
  } else {
    game.loadLevel('market', 'start', true);
    game.titleScreen();
  }
  const unlock = () => game.audio.unlock();
  addEventListener('pointerdown', unlock); addEventListener('keydown', unlock); addEventListener('touchstart', unlock);
  game.audio.setVolume(game.save.volume, game.save.musicVol);
  try { window.claude?.hot?.snapshot?.(() => ({ save: game.save })); } catch (e) {}
  bar.style.width = '100%';
  const boot = document.getElementById('boot');
  boot.style.opacity = 0; setTimeout(() => boot.remove(), 900);
  game.hud.fade(false, 600);
  const loop = (t) => { game.frame(t); requestAnimationFrame(loop); };
  if (!params.has('test')) requestAnimationFrame(loop);
} catch (e) {
  console.error(e);
  msg.textContent = '啟動失敗：' + e.message;
}
