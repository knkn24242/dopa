// CRASH RACER の描画。ゲームの状態は読むだけで変えない。
import { CRASH_RACER as C } from '../../config.js';
import { hash01 } from '../../utils/random.js';
import { GAME_FONT, clamp } from '../../utils/animation.js';
import { drawCarShape, roundRect } from './obstacles.js';

export class RacerRenderer {
  constructor(game) {
    this.g = game;
    this.vignette = null;
  }

  onResize() {
    const g = this.g;
    const r = Math.hypot(g.W, g.H) / 2;
    const grad = g.ctx.createRadialGradient(g.W / 2, g.H * 0.6, r * 0.35, g.W / 2, g.H * 0.55, r * 1.05);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, 'rgba(0,0,0,0.6)');
    this.vignette = grad;
  }

  palette() {
    const g = this.g;
    const s = g.stageIndex;
    const st = C.stages[s];
    let shift = 0;
    if (s === 1 && g.peakLevel >= C.backgroundShiftAt) shift = -30; // 5回目で背景の色が変わる
    const cycle = (st.cycle + (g.fx.chaos > 0 ? 30 : 0)) * g.stim.hueSpeed;
    shift += g.t * cycle;
    const bg = ((st.bg + shift) % 360 + 360) % 360;
    const ed = ((st.edge + shift) % 360 + 360) % 360;
    const ln = ((st.lane + shift) % 360 + 360) % 360;
    return {
      bg: `hsl(${bg},${st.sat}%,8%)`,
      bld: `hsl(${bg},${st.sat + 6}%,15%)`,
      win: `hsla(${ed},100%,70%,0.55)`,
      road: `hsl(${bg},${Math.max(6, st.sat - 10)}%,15%)`,
      edge: `hsl(${ed},100%,60%)`,
      lane: s >= 2 ? `hsl(${ln},100%,72%)` : 'rgba(228,232,242,0.85)',
      grid: `hsla(${ed},100%,60%,0.16)`,
      edgeHue: ed,
      neon: s >= 2,
    };
  }

  draw() {
    const g = this.g;
    const ctx = g.ctx;
    const W = g.W, H = g.H;
    const pal = this.palette();
    const glow = g.quality >= 1;
    ctx.setTransform(g.dpr, 0, 0, g.dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, W, H);

    const sh = g.shake();
    ctx.save();
    ctx.translate(sh.x, sh.y);
    this.drawScenery(pal);
    this.drawRoad(pal, glow);
    this.drawSpeedLines();
    this.drawGiants();
    for (const o of g.obstacles) this.drawObstacle(o);
    this.drawTrail(pal);
    this.drawPlayer(pal, glow);
    this.drawExplosions(glow);
    g.particles.draw(ctx, glow);
    this.drawWarp();
    ctx.restore();

    g.texts.draw(ctx, W, H, glow);

    ctx.globalAlpha = 1;
    if (g.stageIndex >= 2 && this.vignette) {
      ctx.globalAlpha = Math.min(1, 0.45 + g.stageIndex * 0.12);
      ctx.fillStyle = this.vignette;
      ctx.fillRect(0, 0, W, H);
    }
    // ダメージ：画面のふちが赤く光る。HP が残り 2 割を切ったら、ゆっくり脈打つ
    const low = g.hp / C.hp.max < 0.2 && !g.wrecked ? 0.12 + 0.1 * Math.sin(g.t * Math.PI * 2) : 0;
    const red = Math.max(low, (g.dmgFlash || 0) * (g.stim.flash > 0 ? 0.55 : 0.25));
    if (red > 0.01) {
      if (!this.redVig || this.redVigW !== W || this.redVigH !== H) {
        const r = Math.hypot(W, H) / 2;
        const grd = ctx.createRadialGradient(W / 2, H / 2, r * 0.45, W / 2, H / 2, r);
        grd.addColorStop(0, 'rgba(255,0,30,0)');
        grd.addColorStop(1, 'rgba(255,20,40,0.85)');
        this.redVig = grd; this.redVigW = W; this.redVigH = H;
      }
      ctx.globalAlpha = Math.min(1, red);
      ctx.fillStyle = this.redVig;
      ctx.fillRect(0, 0, W, H);
    }
    // 速さの段階を超えた瞬間：画面いっぱいに広がる衝撃波の輪
    if (g.sonicBoom > 0) {
      const t = 1 - g.sonicBoom;
      ctx.globalAlpha = g.sonicBoom * 0.8;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3 + 14 * g.sonicBoom;
      ctx.beginPath();
      ctx.arc(W / 2, g.playerY * g.laneW, Math.hypot(W, H) * (0.08 + t * 0.9), 0, Math.PI * 2);
      ctx.stroke();
    }
    if (g.screenFlash > 0) {
      ctx.globalAlpha = g.screenFlash;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, W, H);
    }
    ctx.globalAlpha = 1;
  }

  /** 道路の両わき：遠くのビル（ゆっくり）と街灯（速い）のパララックス */
  drawScenery(pal) {
    const g = this.g, ctx = g.ctx, H = g.H, L = g.laneW;
    const sides = [[-20, g.roadX - 4], [g.roadX + g.roadW + 4, g.W + 20]];
    if (sides[0][1] - sides[0][0] < 24) return;
    const distPx = g.distance * L;
    // 速い時はブレとして縦に伸ばし、薄くする（コマ送りで止まって見えないように）
    const streak = clamp(g.frameTravel || 0, 0, H * 1.5);
    const fade1 = 1 / (1 + streak * 0.4 / (L * 1.3) * 3);

    // 遠景：ビル
    const sp1 = L * 1.3;
    const d1 = distPx * 0.4;
    const base1 = Math.floor(d1 / sp1);
    const off1 = d1 - base1 * sp1;
    const n1 = Math.ceil(H / sp1) + 2;
    for (let k = -1; k < n1; k++) {
      const id = base1 - k;
      const y = k * sp1 + off1 - sp1;
      for (let si = 0; si < 2; si++) {
        const [x0, x1] = sides[si];
        const w = x1 - x0;
        const h1 = hash01(id * 3 + si * 101);
        const bw = w * (0.35 + h1 * 0.5);
        const bx = si === 0 ? x0 + (w - bw) * hash01(id + 5) * 0.7 : x0 + (w - bw) * (0.3 + hash01(id + 9) * 0.7);
        const bh = sp1 * (0.55 + h1 * 0.35);
        ctx.globalAlpha = fade1;
        ctx.fillStyle = pal.bld;
        ctx.fillRect(bx, y - streak * 0.4, bw, bh + streak * 0.4);
        ctx.fillStyle = pal.win;
        const ww = Math.max(2, bw * 0.14);
        for (let r = 0; r < 3; r++) {
          for (let c = 0; c < 3; c++) {
            if (hash01(id * 13 + r * 7 + c + si * 31) > 0.55) {
              ctx.fillRect(bx + bw * (0.12 + c * 0.3), y + bh * (0.15 + r * 0.27) - streak * 0.4, ww, ww + streak * 0.4);
            }
          }
        }
      }
    }

    ctx.globalAlpha = 1;

    // 近景：街灯
    const sp2 = L * 2.4;
    if (streak > sp2 * 0.5) {
      // 速すぎる時は街灯が光の帯になる
      for (const lx of [g.roadX - 10, g.roadX + g.roadW + 10]) {
        ctx.globalAlpha = 0.35 + Math.random() * 0.3;
        ctx.fillStyle = pal.edge;
        ctx.fillRect(lx - 2.5, -10, 5, H + 20);
      }
      ctx.globalAlpha = 1;
      return;
    }
    const base2 = Math.floor(distPx / sp2);
    const off2 = distPx - base2 * sp2;
    const n2 = Math.ceil(H / sp2) + 2;
    for (let k = -1; k < n2; k++) {
      const y = k * sp2 + off2 - sp2;
      for (let si = 0; si < 2; si++) {
        const lx = si === 0 ? g.roadX - 10 : g.roadX + g.roadW + 10;
        ctx.fillStyle = 'rgba(160,165,185,0.5)';
        ctx.fillRect(lx - 1.5, y - streak, 3, L * 0.5 + streak);
        ctx.fillStyle = pal.edge;
        if (streak > 6) {
          ctx.fillRect(lx - 4, y - streak, 8, streak + 4); // 灯りがブレて縦の線に
        } else {
          ctx.beginPath();
          ctx.arc(lx, y, 4, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }

  drawRoad(pal, glow) {
    const g = this.g, ctx = g.ctx, H = g.H, L = g.laneW;
    const x0 = g.roadX, w = g.roadW;
    ctx.fillStyle = pal.road;
    ctx.fillRect(x0, -30, w, H + 60);

    const P = L * 1.5;
    const off = (g.distance * L) % P;

    // 1 フレームで動く距離。周期を超えると破線や横線がコマ送りで止まって見える（逆に遅く感じる）ので、
    // その分だけ縦に引き伸ばして「ブレ」として描く
    const streak = clamp(g.frameTravel || 0, 0, H * 1.5);
    const blurred = streak > P * 0.5;

    // TURBO 以降：レトロな横線グリッド（速すぎる時は消す。止まって見えるため）
    if (pal.neon && !blurred) {
      ctx.fillStyle = pal.grid;
      for (let y = off - P; y < H + 30; y += P / 2) ctx.fillRect(x0, y, w, 2);
    }

    // 道路の端（ネオン）
    if (glow && pal.neon) { ctx.shadowColor = pal.edge; ctx.shadowBlur = 14; }
    ctx.fillStyle = pal.edge;
    ctx.fillRect(x0 - 4, -30, 4, H + 60);
    ctx.fillRect(x0 + w, -30, 4, H + 60);
    ctx.shadowBlur = 0;

    // 車線の破線。速いほど長く伸びて、INFINITE ROAD 中は1本の線になる
    ctx.fillStyle = pal.lane;
    const continuous = g.fx.infinite > 0;
    const dash = continuous ? P : clamp(L * 0.55 + g.scrollSpeed * L * 0.05, L * 0.55, P * 0.92);
    for (let i = 1; i < C.lanes; i++) {
      const x = x0 + i * L - 2;
      if (continuous) { ctx.fillRect(x, -30, 4, H + 60); continue; }
      if (blurred) {
        // ブレて 1 本の光の線に。明るさをちらつかせて流れている感じを出す
        ctx.globalAlpha = 0.45 + Math.random() * 0.35;
        ctx.fillRect(x, -30, 4, H + 60);
        ctx.globalAlpha = 1;
        continue;
      }
      for (let y = off - P; y < H + 30; y += P) ctx.fillRect(x, y - streak, 4, dash + streak);
    }

    // 超高速：道路の上を走る細い光の筋（毎フレームばらばらに出る）
    const k = g.warpK || 0;
    if (k > 0) {
      ctx.fillStyle = '#ffffff';
      const n = Math.round(10 * k * (g.quality + 1));
      for (let j = 0; j < n; j++) {
        ctx.globalAlpha = 0.08 + Math.random() * 0.22 * k;
        const len = H * (0.15 + Math.random() * 0.5);
        ctx.fillRect(x0 + Math.random() * w, Math.random() * H - len / 2, 1 + Math.random() * 1.5, len);
      }
      ctx.globalAlpha = 1;
    }
  }

  /** 超高速：画面の上の消失点から外へ広がる放射状の線（真ん中は空けて、遊ぶ場所を隠さない） */
  drawWarp() {
    const g = this.g, ctx = g.ctx, W = g.W, H = g.H;
    const k = g.warpK || 0;
    if (k <= 0 || g.stim.shake === 0 && k < 0.5) return;
    const vx = W / 2, vy = H * 0.12;
    const maxR = Math.hypot(W, H);
    const n = Math.round(46 * k * (0.5 + g.quality * 0.25));
    ctx.save();
    ctx.globalCompositeOperation = g.quality >= 1 ? 'lighter' : 'source-over';
    ctx.strokeStyle = '#ffffff';
    for (let i = 0; i < n; i++) {
      // 下向き（進行方向の反対側）の半円に多めに出す
      const a = Math.PI * (0.05 + Math.random() * 0.9) + (Math.random() < 0.25 ? Math.PI : 0);
      const r0 = maxR * (0.32 + Math.random() * 0.45);
      const len = maxR * (0.12 + Math.random() * 0.35) * (0.5 + k);
      const ca = Math.cos(a), sa = Math.sin(a);
      ctx.globalAlpha = (0.12 + Math.random() * 0.35) * k;
      ctx.lineWidth = 1 + Math.random() * 2.5 * k;
      ctx.beginPath();
      ctx.moveTo(vx + ca * r0, vy + sa * r0);
      ctx.lineTo(vx + ca * (r0 + len), vy + sa * (r0 + len));
      ctx.stroke();
    }
    // 画面の左右のふちを白く流す
    const edge = W * 0.12;
    for (const [x, dir] of [[0, 1], [W, -1]]) {
      const grd = ctx.createLinearGradient(x, 0, x + dir * edge, 0);
      grd.addColorStop(0, `rgba(255,255,255,${(0.16 * k).toFixed(3)})`);
      grd.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.globalAlpha = 0.6 + Math.random() * 0.4;
      ctx.fillStyle = grd;
      ctx.fillRect(dir > 0 ? 0 : W - edge, 0, edge, H);
    }
    ctx.restore();
  }

  drawSpeedLines() {
    const g = this.g, ctx = g.ctx;
    if (!g.lines.length) return;
    ctx.strokeStyle = '#ffffff';
    for (const l of g.lines) {
      ctx.globalAlpha = l.a;
      ctx.lineWidth = l.w;
      ctx.beginPath();
      ctx.moveTo(l.x, l.y);
      ctx.lineTo(l.x, l.y + l.len);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  drawGiants() {
    const g = this.g, ctx = g.ctx;
    if (!g.giants.length) return;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.globalAlpha = g.stim.giantAlpha;
    for (const gi of g.giants) {
      ctx.font = `italic 900 ${gi.size}px ${GAME_FONT}`;
      ctx.fillStyle = gi.color;
      ctx.fillText(gi.text, gi.x, gi.y);
    }
    ctx.restore();
  }

  /** 爆発：煙 → 火の玉 → 火のかたまり → 衝撃波の輪（g.explosions は crash-racer.js が足す） */
  drawExplosions(glow) {
    const g = this.g, ctx = g.ctx;
    if (!g.explosions.length) return;
    const easeOut = (x) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);
    ctx.save();
    for (const e of g.explosions) {
      const t = e.age / e.life;
      const R = e.R;
      // 煙（ふつうの合成）
      ctx.globalCompositeOperation = 'source-over';
      for (const p of e.puffs) {
        const d = p.d * R * easeOut(e.age / 0.5);
        const x = e.x + Math.cos(p.a) * d, y = e.y + Math.sin(p.a) * d - e.age * R * 0.6;
        const r = R * p.r * (0.5 + t * 0.9);
        ctx.globalAlpha = 0.5 * (1 - t);
        ctx.fillStyle = p.c;
        ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      }
      if (glow) ctx.globalCompositeOperation = 'lighter';
      // 火の玉
      const ft = e.age / 0.55;
      if (ft < 1) {
        const r = R * (0.35 + 0.75 * easeOut(e.age / 0.16));
        const grd = ctx.createRadialGradient(e.x, e.y, 0, e.x, e.y, r);
        grd.addColorStop(0, '#ffffff');
        grd.addColorStop(0.25, '#fff2a8');
        grd.addColorStop(0.5, '#ffb11a');
        grd.addColorStop(0.78, 'rgba(255,72,20,0.85)');
        grd.addColorStop(1, 'rgba(255,40,20,0)');
        ctx.globalAlpha = 1 - ft * ft;
        ctx.fillStyle = grd;
        ctx.beginPath(); ctx.arc(e.x, e.y, r, 0, Math.PI * 2); ctx.fill();
      }
      // 外へ飛ぶ火のかたまり
      for (const b of e.blobs) {
        const d = b.d * R * easeOut(e.age / 0.4);
        const r = R * b.r * Math.max(0, 1 - t * 1.3);
        if (r <= 0.5) continue;
        ctx.globalAlpha = Math.max(0, 1 - t * 1.2);
        ctx.fillStyle = b.c;
        ctx.beginPath(); ctx.arc(e.x + Math.cos(b.a) * d, e.y + Math.sin(b.a) * d, r, 0, Math.PI * 2); ctx.fill();
      }
      // 衝撃波の輪
      const st = e.age / 0.42;
      if (st < 1) {
        ctx.globalAlpha = (1 - st) * 0.9;
        ctx.strokeStyle = st < 0.3 ? '#ffffff' : '#ffcf5a';
        ctx.lineWidth = Math.max(1.5, R * 0.2 * (1 - st));
        ctx.beginPath(); ctx.arc(e.x, e.y, R * (0.4 + 2.8 * easeOut(st)), 0, Math.PI * 2); ctx.stroke();
      }
    }
    ctx.restore();
  }

  drawObstacle(o) {
    const g = this.g, ctx = g.ctx, L = g.laneW, T = o.type;
    const w = T.w * L, h = T.h * L;
    const cx = g.roadX + o.x * L, cy = o.y * L;
    if (cy < -h || cy > g.H + h) return;
    ctx.save();
    ctx.translate(cx, cy);
    if (o.rot) ctx.rotate(o.rot);
    ctx.globalAlpha = Math.max(0, o.alpha);
    if (T.sprite && T.sprite.complete && T.sprite.naturalWidth) ctx.drawImage(T.sprite, -w / 2, -h / 2, w, h);
    else T.draw(ctx, w, h, o, g.t);
    ctx.restore();
  }

  /** 残像。少し前の横位置を、下にずらして重ねる */
  drawTrail(pal) {
    const g = this.g, ctx = g.ctx, L = g.laneW;
    const n = Math.round(C.trail[g.stageIndex] * g.fxl.trail * (g.quality === 0 ? 0.5 : 1));
    if (n <= 0) return;
    const w = C.player.w * L, h = C.player.h * L;
    const hist = g.history;
    const stepY = L * (0.14 + 0.04 * g.stageIndex);
    for (let i = n; i >= 1; i--) {
      const idx = hist.length - 1 - i * 2;
      if (idx < 0) continue;
      const cx = g.roadX + hist[idx] * L;
      const cy = g.playerY * L + i * stepY;
      ctx.globalAlpha = (1 - i / (n + 1)) * 0.35;
      ctx.fillStyle = g.stageIndex >= 3 ? `hsl(${(pal.edgeHue + i * 32) % 360},100%,60%)` : pal.edge;
      roundRect(ctx, cx - w / 2, cy - h / 2, w, h, w * 0.28);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  /**
   * 自車の傷（HP が減るほど増える）。dmg は 0〜1。位置は毎回同じ（hash）なので、傷が「積み重なって」見える
   * 引っかき傷 → 黒いこげ・へこみ → フロントガラスのひび → ボンネットの小さな炎
   */
  drawDamage(ctx, w, h, dmg) {
    if (dmg <= 0) return;
    const hx = (i) => hash01(i * 7.13 + 3) - 0.5, hy = (i) => hash01(i * 3.71 + 11) - 0.5;
    ctx.save();
    roundRect(ctx, -w / 2, -h / 2, w, h, w * 0.28);
    ctx.clip();
    // 引っかき傷：最大 14 本
    const nScr = Math.ceil(dmg * 14);
    ctx.lineCap = 'round';
    for (let i = 0; i < nScr; i++) {
      const x = hx(i) * w * 0.9, y = hy(i) * h * 0.9;
      const a = (hash01(i * 5.3) - 0.5) * 1.6, len = w * (0.25 + hash01(i * 9.1) * 0.35);
      const dx = Math.cos(a) * len / 2, dy = Math.sin(a) * len / 2;
      ctx.lineWidth = Math.max(1, w * 0.035);
      ctx.strokeStyle = 'rgba(10,20,30,0.55)';
      ctx.beginPath(); ctx.moveTo(x - dx, y - dy + 1); ctx.lineTo(x + dx, y + dy + 1); ctx.stroke();
      ctx.lineWidth = Math.max(0.8, w * 0.02);
      ctx.strokeStyle = 'rgba(235,245,255,0.75)';
      ctx.beginPath(); ctx.moveTo(x - dx, y - dy); ctx.lineTo(x + dx, y + dy); ctx.stroke();
    }
    // こげ・へこみ：2 割から、最大 6 つ
    const nDent = Math.floor(Math.max(0, dmg - 0.2) / 0.8 * 6.99);
    for (let i = 0; i < nDent; i++) {
      const x = hx(i + 40) * w * 0.8, y = hy(i + 40) * h * 0.85;
      const r = w * (0.12 + hash01(i * 2.7 + 40) * 0.14);
      const grd = ctx.createRadialGradient(x, y, 0, x, y, r);
      grd.addColorStop(0, 'rgba(0,0,0,0.75)');
      grd.addColorStop(0.6, 'rgba(20,10,10,0.45)');
      grd.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grd;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }
    // フロントガラスのひび：5 割から
    if (dmg >= 0.5) {
      const gx = w * 0.1, gy = -h * 0.15;
      ctx.strokeStyle = 'rgba(230,240,255,0.85)';
      ctx.lineWidth = Math.max(0.8, w * 0.018);
      const rays = 5 + Math.floor((dmg - 0.5) * 10);
      for (let i = 0; i < rays; i++) {
        const a = hash01(i * 4.4 + 70) * Math.PI * 2, r = w * (0.12 + hash01(i * 6.6 + 70) * 0.2);
        ctx.beginPath(); ctx.moveTo(gx, gy);
        ctx.lineTo(gx + Math.cos(a) * r * 0.5 + w * 0.03, gy + Math.sin(a) * r * 0.5);
        ctx.lineTo(gx + Math.cos(a) * r, gy + Math.sin(a) * r);
        ctx.stroke();
      }
    }
    ctx.restore();
    // ボンネットの小さな炎：7 割から（ゆらゆら）
    if (dmg >= 0.7) {
      const t = this.g.t;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 3; i++) {
        const fx = (i - 1) * w * 0.16, fh = h * (0.14 + 0.08 * Math.sin(t * 17 + i * 2)) * (0.6 + dmg);
        ctx.fillStyle = i === 1 ? 'rgba(255,220,90,0.9)' : 'rgba(255,110,30,0.85)';
        ctx.beginPath();
        ctx.moveTo(fx - w * 0.07, -h * 0.3);
        ctx.quadraticCurveTo(fx + Math.sin(t * 11 + i) * w * 0.05, -h * 0.3 - fh, fx + w * 0.07, -h * 0.3);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }
  }

  drawPlayer(pal, glow) {
    const g = this.g, ctx = g.ctx, L = g.laneW;
    const w = C.player.w * L, h = C.player.h * L;
    const cx = g.roadX + g.playerX * L, cy = g.playerY * L;
    ctx.save();
    ctx.translate(cx, cy);

    // 派手になってきたら、自車の周りを少し暗くして見失わないようにする
    if (g.stageIndex >= 2) {
      const r = h * 1.1;
      const sp = ctx.createRadialGradient(0, 0, r * 0.2, 0, 0, r);
      sp.addColorStop(0, 'rgba(0,0,0,0.55)');
      sp.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = sp;
      ctx.fillRect(-r, -r, r * 2, r * 2);
    }

    ctx.rotate(g.wrecked ? g.wreckSpin : clamp(g.tilt, -0.4, 0.4)); // 大クラッシュ中はくるくる回る
    if (g.wrecked) ctx.globalAlpha = Math.max(0.15, g.wreckTimer / C.hp.wreckTime);
    if (g.wrecked) {
      // 何もしない（オーラ・無敵の輪は出さない）
    } else if (g.fx.star > 0) {
      // スター中：虹色のオーラ（色が回るだけで点滅はしない）。残り 2 秒で薄くなっていく
      const k = Math.min(1, g.fx.star / 2);
      const hue = (g.t * 240) % 360;
      ctx.save();
      ctx.globalAlpha = 0.35 + 0.45 * k;
      ctx.shadowColor = `hsl(${hue},100%,60%)`;
      ctx.shadowBlur = 24;
      ctx.lineWidth = 4;
      ctx.strokeStyle = `hsl(${hue},100%,65%)`;
      ctx.beginPath();
      ctx.ellipse(0, 0, w * 1.0, h * 0.75, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    } else if (g.invincible > 0) {
      ctx.globalAlpha = g.stim.blink ? 0.6 + 0.4 * Math.cos(g.t * Math.PI * 3) ** 2 /* 3Hz のゆるい明滅 */ : 0.75;
      ctx.strokeStyle = pal.edge;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(0, 0, w * 0.9, h * 0.68, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    // 超高速：後ろから青白い炎が噴き出す（毎フレーム長さが揺れる）
    const k = g.wrecked ? 0 : (g.warpK || 0);
    if (k > 0) {
      ctx.save();
      if (glow) ctx.globalCompositeOperation = 'lighter';
      for (const sx of [-0.24, 0.24]) {
        const fl = h * (0.25 + 1.1 * k) * (0.75 + Math.random() * 0.5);
        const fw = w * 0.16;
        const grd = ctx.createLinearGradient(0, h * 0.46, 0, h * 0.46 + fl);
        grd.addColorStop(0, 'rgba(255,255,255,0.95)');
        grd.addColorStop(0.3, 'rgba(90,200,255,0.8)');
        grd.addColorStop(1, 'rgba(60,80,255,0)');
        ctx.fillStyle = grd;
        ctx.beginPath();
        ctx.moveTo(w * sx - fw / 2, h * 0.46);
        ctx.lineTo(w * sx + fw / 2, h * 0.46);
        ctx.lineTo(w * sx, h * 0.46 + fl);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }
    drawCarShape(ctx, w, h, {
      body: '#29e7ff', stripe: '#0b4f66', glass: 'rgba(6,24,40,0.9)',
      outline: g.stageIndex >= 3 ? '#ffffff' : null,
      glow: glow ? '#29e7ff' : null,
    });
    this.drawDamage(ctx, w, h, 1 - g.hp / C.hp.max);
    if (g.whiteFlash > 0) {
      ctx.globalAlpha = g.whiteFlash;
      ctx.fillStyle = '#ffffff';
      roundRect(ctx, -w / 2, -h / 2, w, h, w * 0.28);
      ctx.fill();
    }
    ctx.restore();
  }
}
