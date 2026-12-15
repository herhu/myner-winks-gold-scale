import Matter from 'matter-js';
import { useEffect, useRef, useState } from 'react';
import { soundEngine } from '../audio/soundEngine';
import {
  computeBeamTargetAngle,
  type ScaleRoundState,
  type WeightKind,
} from '../engine/scaleEngine';
import {
  BEAM_HALF_LEN,
  COUNTER_Y,
  PIVOT_X,
  PIVOT_Y,
  ScalePhysicsWorld,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  type WeightBodyMeta,
} from '../physics/scalePhysicsWorld';

interface BrassScaleCanvasProps {
  roundState: ScaleRoundState;
  selectedWeight: WeightKind;
  canDrop: boolean;
  onAimDrop: (normalizedOffsetX: number) => void;
}

const INK = '#1F1A17';

function drawPolygonBody(
  ctx: CanvasRenderingContext2D,
  body: Matter.Body,
  fill: string,
  highlight: string,
  meta: WeightBodyMeta,
): void {
  const verts = body.vertices;
  if (!verts.length) return;

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(verts[0].x, verts[0].y);
  for (let i = 1; i < verts.length; i++) {
    ctx.lineTo(verts[i].x, verts[i].y);
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = 2.6;
  ctx.strokeStyle = INK;
  ctx.lineJoin = 'round';
  ctx.stroke();

  // Comic highlight glint inside the piece
  ctx.translate(body.position.x, body.position.y);
  ctx.rotate(body.angle);

  if (meta.kind === 'bar') {
    ctx.fillStyle = highlight;
    ctx.fillRect(-11, -5, 22, 4);
    ctx.fillStyle = '#6E3416';
    ctx.font = '800 8px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('AU', 0, 2);
  } else if (meta.kind === 'nugget' || meta.subKind === 'geode-gold') {
    ctx.fillStyle = highlight;
    ctx.beginPath();
    ctx.arc(-3, -3, 3.2, 0, Math.PI * 2);
    ctx.fill();
  } else if (meta.subKind === 'geode-whole') {
    // Purple crystal crack line across intact geode
    ctx.strokeStyle = '#C4B5FD';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(-6, -4);
    ctx.lineTo(0, 1);
    ctx.lineTo(5, -3);
    ctx.stroke();
  } else if (meta.subKind === 'geode-quartz') {
    ctx.fillStyle = '#F5F3FF';
    ctx.beginPath();
    ctx.arc(-2, -2, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawProductOnLeftPan(
  ctx: CanvasRenderingContext2D,
  pan: Matter.Body,
  roundState: ScaleRoundState,
  photoImg: HTMLImageElement | null,
): void {
  const { product, review } = roundState;
  ctx.save();
  ctx.translate(pan.position.x, pan.position.y - 2);
  ctx.rotate(pan.angle);

  const w = 48;
  const h = 50;
  const x = -w / 2;
  const y = -h;

  if (photoImg && photoImg.complete && photoImg.naturalWidth > 0) {
    // Comic-outlined Polaroid frame showing the user's real scanned item photo!
    ctx.fillStyle = '#FDF6E3';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 7);
    ctx.fill();
    ctx.stroke();

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x + 4, y + 4, w - 8, h - 12, 4);
    ctx.clip();
    ctx.drawImage(photoImg, x + 4, y + 4, w - 8, h - 12);
    ctx.restore();

    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(x + 4, y + 4, w - 8, h - 12, 4);
    ctx.stroke();
  } else {
    // Cute comic product carton / package sitting in the left brass pan
    ctx.fillStyle = product.accentColor;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 7);
    ctx.fill();
    ctx.stroke();

    // Cream product label band
    ctx.fillStyle = '#FDF6E3';
    ctx.beginPath();
    ctx.roundRect(x + 5, y + 12, w - 10, 22, 4);
    ctx.fill();
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // Top cap / lid detail
    ctx.fillStyle = product.secondaryColor;
    ctx.beginPath();
    ctx.roundRect(x + 9, y - 6, w - 18, 8, 3);
    ctx.fill();
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // Product icon mark
    ctx.fillStyle = product.accentColor;
    ctx.font = '800 10px "Fredoka", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const shortCode =
      product.badgeIcon === 'coffee'
        ? 'JAVA'
        : product.badgeIcon === 'seltzer'
          ? 'FIZZ'
          : product.badgeIcon === 'soap'
            ? 'SUDS'
            : product.badgeIcon === 'custom'
              ? 'SCAN'
              : 'CRISP';
    ctx.fillText(shortCode, 0, y + 23);
  }

  // Review star seal stamp
  ctx.fillStyle = '#FFD447';
  ctx.beginPath();
  ctx.arc(x + w - 4, y + 6, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = INK;
  ctx.stroke();
  ctx.fillStyle = INK;
  ctx.font = '800 9px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${review.stars}★`, x + w - 4, y + 6.5);

  ctx.restore();
}

function drawBrassPan(ctx: CanvasRenderingContext2D, pan: Matter.Body, isGolden: boolean): void {
  ctx.save();
  ctx.translate(pan.position.x, pan.position.y);
  ctx.rotate(pan.angle);

  // Brass bowl silhouette matching compound collider
  ctx.beginPath();
  ctx.moveTo(-49, -15);
  ctx.lineTo(-42, 11);
  ctx.quadraticCurveTo(0, 17, 42, 11);
  ctx.lineTo(49, -15);
  ctx.lineTo(41, -15);
  ctx.lineTo(36, 4);
  ctx.lineTo(-36, 4);
  ctx.lineTo(-41, -15);
  ctx.closePath();

  const grad = ctx.createLinearGradient(-48, -14, 48, 14);
  if (isGolden) {
    grad.addColorStop(0, '#FFE066');
    grad.addColorStop(0.5, '#F5B82E');
    grad.addColorStop(1, '#D98A16');
  } else {
    grad.addColorStop(0, '#E8B85A');
    grad.addColorStop(0.5, '#C88B2B');
    grad.addColorStop(1, '#9E6418');
  }
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = INK;
  ctx.lineJoin = 'round';
  ctx.stroke();

  // Inner brass shadow floor
  ctx.fillStyle = '#7A4B12';
  ctx.fillRect(-35, 1, 70, 5);

  ctx.restore();
}

function drawChain(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  strained: boolean,
): void {
  ctx.save();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();

  ctx.strokeStyle = strained ? '#FDE047' : '#D9A036';
  ctx.lineWidth = 2.2;
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.restore();
}

export function BrassScaleCanvas({
  roundState,
  selectedWeight,
  canDrop,
  onAimDrop,
}: BrassScaleCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const worldRef = useRef<ScalePhysicsWorld | null>(null);
  const roundRef = useRef(roundState);
  const spawnedCountRef = useRef(0);
  const prevBonusRef = useRef(0);
  const cashedFountainFiredRef = useRef(false);
  const roundKeyRef = useRef(`${roundState.seed}-${roundState.product.id}`);
  const [aimX, setAimX] = useState<number | null>(null);
  const aimXRef = useRef<number | null>(null);
  const canDropRef = useRef(canDrop);
  const selectedWeightRef = useRef(selectedWeight);
  const photoImgRef = useRef<HTMLImageElement | null>(null);

  roundRef.current = roundState;
  canDropRef.current = canDrop;
  selectedWeightRef.current = selectedWeight;
  aimXRef.current = aimX;

  useEffect(() => {
    const url = roundState.product.photoDataUrl;
    if (!url) {
      photoImgRef.current = null;
      return;
    }
    const img = new Image();
    img.src = url;
    photoImgRef.current = img;
  }, [roundState.product.photoDataUrl]);

  // Rebuild Matter.js world whenever a fresh round begins
  const roundKey = `${roundState.seed}-${roundState.product.id}`;

  useEffect(() => {
    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const physics = new ScalePhysicsWorld(
      {
        onCollisionClink: (speed, tier) => soundEngine.playCollisionClink(speed, tier),
        onGeodeCrack: (isHollow) => soundEngine.playGeodeCrack(isHollow),
      },
      reducedMotion,
    );
    worldRef.current = physics;
    spawnedCountRef.current = 0;
    prevBonusRef.current = 0;
    cashedFountainFiredRef.current = false;
    roundKeyRef.current = roundKey;

    // If entering an already-populated preset state, pre-spawn existing drops
    if (roundRef.current.drops.length > 0) {
      for (const drop of roundRef.current.drops) {
        physics.spawnWeightDrop(drop);
      }
      spawnedCountRef.current = roundRef.current.drops.length;
      physics.setTargetState(
        computeBeamTargetAngle(roundRef.current),
        roundRef.current.fillRatio,
        roundRef.current.isGoldenZone,
      );
      if (roundRef.current.status === 'snapped') {
        physics.triggerChainSnap();
      }
    }

    let rafId = 0;
    let lastTime = performance.now();

    const renderFrame = (now: number) => {
      const dtSec = (now - lastTime) / 1000;
      lastTime = now;

      physics.step(dtSec);

      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const dpr = Math.min(2, window.devicePixelRatio || 1);
          const targetW = Math.round(WORLD_WIDTH * dpr);
          const targetH = Math.round(WORLD_HEIGHT * dpr);
          if (canvas.width !== targetW || canvas.height !== targetH) {
            canvas.width = targetW;
            canvas.height = targetH;
          }

          ctx.save();
          ctx.scale(dpr, dpr);
          ctx.clearRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

          // Screen shake during chain snap
          if (physics.shakeTime > 0) {
            const mag = physics.shakeIntensity * (physics.shakeTime / 0.42);
            ctx.translate((Math.random() - 0.5) * mag * 2, (Math.random() - 0.5) * mag * 2);
          }

          // Warm wooden assay shop backdrop vignette
          const bg = ctx.createLinearGradient(0, 0, 0, WORLD_HEIGHT);
          bg.addColorStop(0, '#5A2C14');
          bg.addColorStop(0.65, '#3E1E0D');
          bg.addColorStop(1, '#2B1408');
          ctx.fillStyle = bg;
          ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

          // Subtle wooden plank lines on back wall
          ctx.strokeStyle = 'rgba(0, 0, 0, 0.22)';
          ctx.lineWidth = 1.5;
          for (let px = 44; px < WORLD_WIDTH; px += 58) {
            ctx.beginPath();
            ctx.moveTo(px, 0);
            ctx.lineTo(px, COUNTER_Y);
            ctx.stroke();
          }

          // Golden ambient halo behind scale when in 2x Golden Balance Zone
          if (physics.isGoldenZone && !physics.snapped) {
            const halo = ctx.createRadialGradient(PIVOT_X, PIVOT_Y + 35, 14, PIVOT_X, PIVOT_Y + 35, 130);
            halo.addColorStop(0, 'rgba(255, 212, 71, 0.34)');
            halo.addColorStop(1, 'rgba(255, 212, 71, 0)');
            ctx.fillStyle = halo;
            ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
          }

          // Wooden counter top
          ctx.fillStyle = '#8A4922';
          ctx.fillRect(0, COUNTER_Y, WORLD_WIDTH, WORLD_HEIGHT - COUNTER_Y);
          ctx.fillStyle = '#A65C2E';
          ctx.fillRect(0, COUNTER_Y, WORLD_WIDTH, 6);
          ctx.strokeStyle = INK;
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(0, COUNTER_Y);
          ctx.lineTo(WORLD_WIDTH, COUNTER_Y);
          ctx.stroke();

          // Diegetic brass tension arc dial behind center fulcrum
          const arcR = 36;
          ctx.save();
          ctx.translate(PIVOT_X, PIVOT_Y);
          // Background brass arc
          ctx.beginPath();
          ctx.arc(0, 0, arcR, Math.PI * 1.15, Math.PI * 1.85);
          ctx.strokeStyle = 'rgba(253, 246, 227, 0.22)';
          ctx.lineWidth = 7;
          ctx.lineCap = 'round';
          ctx.stroke();

          // Golden Balance sweet-spot arc highlight on the right side
          ctx.beginPath();
          ctx.arc(0, 0, arcR, Math.PI * 1.63, Math.PI * 1.81);
          ctx.strokeStyle = physics.isGoldenZone && !physics.snapped ? '#FFE066' : 'rgba(255, 212, 71, 0.6)';
          ctx.lineWidth = physics.isGoldenZone ? 9 : 7;
          ctx.stroke();

          // Danger red tip past Golden Zone
          ctx.beginPath();
          ctx.arc(0, 0, arcR, Math.PI * 1.82, Math.PI * 1.87);
          ctx.strokeStyle = '#EF4444';
          ctx.lineWidth = 7;
          ctx.stroke();
          ctx.restore();

          // Center brass pillar & wooden pedestal
          ctx.fillStyle = '#C98E2B';
          ctx.strokeStyle = INK;
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.roundRect(PIVOT_X - 8, PIVOT_Y, 16, COUNTER_Y - PIVOT_Y - 12, 4);
          ctx.fill();
          ctx.stroke();

          // Pedestal base
          ctx.fillStyle = '#A96D1C';
          ctx.beginPath();
          ctx.roundRect(PIVOT_X - 38, COUNTER_Y - 16, 76, 16, 6);
          ctx.fill();
          ctx.stroke();

          // Left & right brass chains
          const leftHook = physics.getHookPosition('left');
          const rightHook = physics.getHookPosition('right');
          for (const c of physics.leftChains) {
            const pB = Matter.Constraint.pointBWorld(c);
            drawChain(ctx, leftHook.x, leftHook.y, pB.x, pB.y, false);
          }
          for (const c of physics.rightChains) {
            const pB = Matter.Constraint.pointBWorld(c);
            drawChain(ctx, rightHook.x, rightHook.y, pB.x, pB.y, physics.strainLevel >= 0.65);
          }

          // Broken dangling chain stub when snapped
          if (physics.snapped) {
            ctx.strokeStyle = '#EF4444';
            ctx.lineWidth = 3;
            ctx.setLineDash([4, 4]);
            ctx.beginPath();
            ctx.moveTo(rightHook.x, rightHook.y);
            ctx.lineTo(rightHook.x + 8, rightHook.y + 22);
            ctx.stroke();
            ctx.setLineDash([]);
          }

          // Pivoting brass beam + pointer needle
          ctx.save();
          ctx.translate(PIVOT_X, PIVOT_Y);
          ctx.rotate(physics.beamAngle);

          // Center brass needle pointing up into the arc
          ctx.beginPath();
          ctx.moveTo(-4, -4);
          ctx.lineTo(0, -34);
          ctx.lineTo(4, -4);
          ctx.closePath();
          ctx.fillStyle = physics.isGoldenZone ? '#FFE066' : '#FDF6E3';
          ctx.fill();
          ctx.lineWidth = 2.4;
          ctx.strokeStyle = INK;
          ctx.stroke();

          // Main horizontal brass beam
          const beamGrad = ctx.createLinearGradient(0, -7, 0, 7);
          beamGrad.addColorStop(0, '#F5CB5C');
          beamGrad.addColorStop(1, '#B8781A');
          ctx.fillStyle = beamGrad;
          ctx.beginPath();
          ctx.roundRect(-BEAM_HALF_LEN - 6, -6.5, (BEAM_HALF_LEN + 6) * 2, 13, 6);
          ctx.fill();
          ctx.lineWidth = 3;
          ctx.strokeStyle = INK;
          ctx.stroke();

          // End brass rings
          [-BEAM_HALF_LEN, BEAM_HALF_LEN].forEach((ex) => {
            ctx.fillStyle = '#FFE066';
            ctx.beginPath();
            ctx.arc(ex, 0, 6, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          });

          // Center fulcrum medallion
          ctx.fillStyle = '#FFE066';
          ctx.beginPath();
          ctx.arc(0, 0, 11, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#7C3F1D';
          ctx.beginPath();
          ctx.arc(0, 0, 4, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();

          // Scanned home product sitting in left pan
          drawProductOnLeftPan(ctx, physics.leftPan, roundRef.current, photoImgRef.current);

          // Dropped rigid-body gold weights
          for (const { body, meta } of physics.weightBodies.values()) {
            if (meta.kind === 'bar') {
              drawPolygonBody(ctx, body, '#E59A1A', '#FFF3B0', meta);
            } else if (meta.kind === 'nugget') {
              drawPolygonBody(ctx, body, '#F7C948', '#FFFBEB', meta);
            } else if (meta.subKind === 'geode-whole') {
              drawPolygonBody(ctx, body, '#6D4C9E', '#DDD6FE', meta);
            } else if (meta.subKind === 'geode-quartz') {
              drawPolygonBody(ctx, body, '#A78BFA', '#F5F3FF', meta);
            } else {
              drawPolygonBody(ctx, body, '#FBBF24', '#FEF3C7', meta);
            }
          }

          // Brass pans drawn over lower edges so weights nest inside
          drawBrassPan(ctx, physics.leftPan, false);
          drawBrassPan(ctx, physics.rightPan, physics.isGoldenZone && !physics.snapped);

          // Interactive drop-aim guide over right pan
          if (canDropRef.current && aimXRef.current !== null && !physics.snapped) {
            const clampedX = Math.max(
              rightHook.x - 36,
              Math.min(rightHook.x + 36, aimXRef.current),
            );
            ctx.save();
            ctx.strokeStyle = 'rgba(255, 224, 102, 0.65)';
            ctx.lineWidth = 2;
            ctx.setLineDash([4, 4]);
            ctx.beginPath();
            ctx.moveTo(clampedX, 24);
            ctx.lineTo(clampedX, physics.rightPan.position.y - 16);
            ctx.stroke();
            ctx.setLineDash([]);

            // Ghost weight indicator
            ctx.fillStyle =
              selectedWeightRef.current === 'geode'
                ? 'rgba(139, 92, 246, 0.78)'
                : selectedWeightRef.current === 'bar'
                  ? 'rgba(217, 138, 22, 0.82)'
                  : 'rgba(247, 201, 72, 0.85)';
            ctx.strokeStyle = INK;
            ctx.lineWidth = 2.2;
            ctx.beginPath();
            if (selectedWeightRef.current === 'bar') {
              ctx.roundRect(clampedX - 16, 14, 32, 14, 4);
            } else {
              ctx.arc(clampedX, 21, 11, 0, Math.PI * 2);
            }
            ctx.fill();
            ctx.stroke();
            ctx.restore();
          }

          // Particles (sparks, golden motes, spinning cash-out coins, snapped brass links)
          for (const p of physics.particles) {
            const alpha = Math.max(0, p.life / p.maxLife);
            ctx.save();
            ctx.globalAlpha = alpha;
            ctx.translate(p.x, p.y);
            ctx.rotate(p.rotation);
            if (p.shape === 'coin') {
              ctx.fillStyle = '#FFD447';
              ctx.strokeStyle = INK;
              ctx.lineWidth = 2;
              ctx.beginPath();
              ctx.ellipse(0, 0, p.size, p.size * (0.45 + 0.55 * Math.abs(Math.cos(p.rotation * 2))), 0, 0, Math.PI * 2);
              ctx.fill();
              ctx.stroke();
            } else if (p.shape === 'link') {
              ctx.strokeStyle = INK;
              ctx.lineWidth = 3.5;
              ctx.beginPath();
              ctx.roundRect(-p.size / 2, -3, p.size, 6, 3);
              ctx.stroke();
              ctx.strokeStyle = p.color;
              ctx.lineWidth = 1.6;
              ctx.stroke();
            } else if (p.shape === 'circle') {
              ctx.fillStyle = p.color;
              ctx.beginPath();
              ctx.arc(0, 0, p.size, 0, Math.PI * 2);
              ctx.fill();
            } else {
              ctx.fillStyle = p.color;
              ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size);
            }
            ctx.restore();
          }

          // Floating comic callouts (Geode reveal, SNAP!!)
          for (const c of physics.callouts) {
            const alpha = Math.min(1, c.life / 0.45);
            ctx.save();
            ctx.globalAlpha = alpha;
            ctx.font = '700 13px "Fredoka", sans-serif';
            ctx.textAlign = 'center';
            ctx.lineWidth = 4;
            ctx.strokeStyle = INK;
            ctx.strokeText(c.text, c.x, c.y);
            ctx.fillStyle = c.color;
            ctx.fillText(c.text, c.x, c.y);
            ctx.restore();
          }

          // Subtle "Tap above pan to aim" hint when empty
          if (roundRef.current.drops.length === 0 && !physics.snapped) {
            ctx.save();
            ctx.font = '700 10.5px "Plus Jakarta Sans", sans-serif';
            ctx.textAlign = 'center';
            ctx.fillStyle = 'rgba(253, 246, 227, 0.72)';
            ctx.fillText('TAP WEIGHT OR AIM HERE ↓', rightHook.x, 22);
            ctx.restore();
          }

          ctx.restore();
        }
      }

      rafId = requestAnimationFrame(renderFrame);
    };

    rafId = requestAnimationFrame(renderFrame);

    return () => {
      cancelAnimationFrame(rafId);
      physics.destroy();
      worldRef.current = null;
    };
  }, [roundKey]);

  // Synchronize newly dropped weights & snap/tension updates into live Matter.js world
  useEffect(() => {
    const physics = worldRef.current;
    if (!physics || roundKeyRef.current !== roundKey) return;

    const addedDrops = roundState.drops.length - spawnedCountRef.current;
    while (spawnedCountRef.current < roundState.drops.length) {
      const nextDrop = roundState.drops[spawnedCountRef.current];
      physics.spawnWeightDrop(nextDrop);
      spawnedCountRef.current++;
    }

    if (addedDrops > 0 && roundState.status !== 'snapped') {
      const deltaBonus = Math.max(0, roundState.currentBonus - prevBonusRef.current);
      if (deltaBonus > 0) {
        window.setTimeout(() => {
          if (worldRef.current === physics && !physics.snapped) {
            physics.spawnPayoutCallout(deltaBonus, roundState.isGoldenZone);
          }
        }, 250);
      }
    }
    prevBonusRef.current = roundState.currentBonus;

    physics.setTargetState(
      computeBeamTargetAngle(roundState),
      roundState.fillRatio,
      roundState.isGoldenZone,
    );

    if ((roundState.status === 'won' || roundState.status === 'eureka') && !cashedFountainFiredRef.current) {
      cashedFountainFiredRef.current = true;
      physics.triggerCashOutFountain(roundState.status === 'eureka');
    }

    if (roundState.status === 'snapped' && !physics.snapped) {
      // Slight delay so the final overweight drop visibly lands on the pan right before SNAP!
      const timer = window.setTimeout(() => {
        if (worldRef.current === physics && !physics.snapped) {
          physics.triggerChainSnap();
          soundEngine.playChainSnap();
        }
      }, 280);
      return () => window.clearTimeout(timer);
    }
  }, [roundState, roundKey]);

  const mapClientToWorldX = (clientX: number): number | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width) return null;
    return ((clientX - rect.left) / rect.width) * WORLD_WIDTH;
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!canDrop) {
      setAimX(null);
      return;
    }
    const wx = mapClientToWorldX(e.clientX);
    if (wx !== null && wx > PIVOT_X - 10) {
      setAimX(wx);
    } else {
      setAimX(null);
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!canDrop) return;
    const wx = mapClientToWorldX(e.clientX);
    if (wx === null || wx < PIVOT_X - 20) return;
    const rightCenter = PIVOT_X + BEAM_HALF_LEN;
    const normalized = Math.max(-0.8, Math.min(0.8, (wx - rightCenter) / 36));
    onAimDrop(normalized);
  };

  return (
    <div className="scale-stage-wrap">
      <canvas
        ref={canvasRef}
        className={`scale-canvas ${canDrop ? 'is-interactive' : ''}`}
        aria-label="Mr. Winks' interactive brass balance scale. Choose a weight or tap above the right pan to drop gold."
        onPointerMove={handlePointerMove}
        onPointerLeave={() => setAimX(null)}
        onPointerDown={handlePointerDown}
      />
      {roundState.isGoldenZone && roundState.status === 'playing' && (
        <div className="golden-zone-pill" role="status" aria-live="polite">
          ✦ GOLDEN BALANCE · 2× BONUS! ✦
        </div>
      )}
    </div>
  );
}
