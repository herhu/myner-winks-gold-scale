import Matter from 'matter-js';
import type { DroppedWeight, WeightKind } from '../engine/scaleEngine';

export const WORLD_WIDTH = 350;
export const WORLD_HEIGHT = 276;
export const PIVOT_X = WORLD_WIDTH / 2;
export const PIVOT_Y = 98;
export const BEAM_HALF_LEN = 96;
export const CHAIN_LEN = 74;
export const COUNTER_Y = 256;

export interface WeightBodyMeta {
  kind: WeightKind;
  subKind?: 'geode-whole' | 'geode-quartz' | 'geode-gold';
  dropIndex: number;
  actualWeight: number;
  isHollow?: boolean;
  cracked?: boolean;
  geodeLabel?: string;
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  shape: 'circle' | 'spark' | 'shard' | 'coin' | 'link';
  rotation: number;
  vRot: number;
}

export interface FloatingCallout {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
}

export interface ScalePhysicsCallbacks {
  onCollisionClink: (speed: number, massTier: 'light' | 'medium' | 'heavy') => void;
  onGeodeCrack: (isHollow: boolean) => void;
}

/**
 * Real 2D Matter.js rigid-body physics world for Mr. Winks' Brass Scale.
 *
 * Architecture note:
 * - Beam angle tracks `targetAngle` via spring-damper + impact recoil so the
 *   player gets crisp, honest perceptual cues without frustrating lever flips.
 * - Left & right brass pans are genuine dynamic Matter.js compound bodies
 *   suspended by twin chain constraints from the moving beam hooks.
 * - Every dropped gold weight is a real rigid body that collides, bounces,
 *   stacks, imparts sway to the pan, and cracks open (for geodes).
 * - On overweight snap, the right chain constraints are literally severed so
 *   the pan and stacked gold bars tumble across Mr. Winks' wooden counter!
 */
export class ScalePhysicsWorld {
  public engine: Matter.Engine;
  public world: Matter.World;

  public leftPan: Matter.Body;
  public rightPan: Matter.Body;
  public leftChains: Matter.Constraint[];
  public rightChains: Matter.Constraint[];
  public weightBodies: Map<number, { body: Matter.Body; meta: WeightBodyMeta }> = new Map();
  public particles: Particle[] = [];
  public callouts: FloatingCallout[] = [];

  public beamAngle = -0.2;
  public beamAngularVelocity = 0;
  public targetBeamAngle = -0.2;
  public snapped = false;
  public isGoldenZone = false;
  public strainLevel = 0; // 0..1
  public shakeTime = 0;
  public shakeIntensity = 0;
  public hitStopRemaining = 0;
  public reducedMotion = false;

  private callbacks: ScalePhysicsCallbacks;
  private pendingGeodeSplits: { body: Matter.Body; meta: WeightBodyMeta }[] = [];

  constructor(callbacks: ScalePhysicsCallbacks, reducedMotion = false) {
    this.callbacks = callbacks;
    this.reducedMotion = reducedMotion;

    this.engine = Matter.Engine.create({
      gravity: { x: 0, y: 1.55, scale: 0.001 },
      positionIterations: 8,
      velocityIterations: 6,
    });
    this.world = this.engine.world;

    // Counter floor + offscreen side walls to keep bouncing debris in view
    const counter = Matter.Bodies.rectangle(WORLD_WIDTH / 2, COUNTER_Y + 18, WORLD_WIDTH + 80, 36, {
      isStatic: true,
      restitution: 0.35,
      friction: 0.65,
      label: 'counter',
    });
    const wallLeft = Matter.Bodies.rectangle(-18, WORLD_HEIGHT / 2, 36, WORLD_HEIGHT * 2, {
      isStatic: true,
      label: 'wall',
    });
    const wallRight = Matter.Bodies.rectangle(WORLD_WIDTH + 18, WORLD_HEIGHT / 2, 36, WORLD_HEIGHT * 2, {
      isStatic: true,
      label: 'wall',
    });

    const leftHook = this.getHookPosition('left');
    const rightHook = this.getHookPosition('right');

    this.leftPan = this.createBrassPan(leftHook.x, leftHook.y + CHAIN_LEN, 'left-pan');
    this.rightPan = this.createBrassPan(rightHook.x, rightHook.y + CHAIN_LEN, 'right-pan');

    this.leftChains = this.createPanChains(leftHook, this.leftPan);
    this.rightChains = this.createPanChains(rightHook, this.rightPan);

    Matter.Composite.add(this.world, [
      counter,
      wallLeft,
      wallRight,
      this.leftPan,
      this.rightPan,
      ...this.leftChains,
      ...this.rightChains,
    ]);

    Matter.Events.on(this.engine, 'collisionStart', (event) => {
      for (const pair of event.pairs) {
        const rootA = pair.bodyA.parent;
        const rootB = pair.bodyB.parent;
        const relVx = rootA.velocity.x - rootB.velocity.x;
        const relVy = rootA.velocity.y - rootB.velocity.y;
        const impactSpeed = Math.hypot(relVx, relVy);

        if (impactSpeed < 1.35) continue;

        const wA = this.weightBodies.get(rootA.id);
        const wB = this.weightBodies.get(rootB.id);
        const weightEntry = wA ?? wB;

        if (weightEntry) {
          const { body, meta } = weightEntry;
          const massTier =
            meta.kind === 'bar' || meta.actualWeight >= 4.5
              ? 'heavy'
              : meta.actualWeight <= 1.0
                ? 'light'
                : 'medium';

          this.callbacks.onCollisionClink(impactSpeed, massTier);

          // Recoil kick on the brass beam + shockwave hop into the left product pan!
          if (!this.snapped && (rootA.id === this.rightPan.id || rootB.id === this.rightPan.id)) {
            const kick = Math.min(0.055, impactSpeed * 0.0052 * (massTier === 'heavy' ? 1.65 : 1));
            this.beamAngularVelocity += kick;
            // Transmit a playful physical bounce to the product pan on the opposite side
            if (impactSpeed > 2.2) {
              Matter.Body.setVelocity(this.leftPan, {
                x: this.leftPan.velocity.x - (massTier === 'heavy' ? 0.45 : 0.18),
                y: Math.min(-0.8, -(impactSpeed * (massTier === 'heavy' ? 0.38 : 0.2))),
              });
            }
          }

          // Impact spark burst
          const contact = pair.collision.supports[0] ?? body.position;
          this.spawnSparks(
            contact.x,
            contact.y,
            massTier === 'heavy' ? 8 : 4,
            meta.subKind === 'geode-whole' ? '#A78BFA' : '#FFE066',
          );

          // Crack mystery geode on first hard impact!
          if (meta.kind === 'geode' && meta.subKind === 'geode-whole' && !meta.cracked) {
            meta.cracked = true;
            this.pendingGeodeSplits.push({ body, meta });
          }
        } else if (
          this.snapped &&
          (rootA.id === this.rightPan.id || rootB.id === this.rightPan.id) &&
          impactSpeed > 2.2
        ) {
          this.callbacks.onCollisionClink(impactSpeed, 'heavy');
          const contact = pair.collision.supports[0] ?? this.rightPan.position;
          this.spawnSparks(contact.x, contact.y, 6, '#F59E0B');
        }
      }
    });
  }

  private createBrassPan(x: number, y: number, label: string): Matter.Body {
    const base = Matter.Bodies.rectangle(x, y + 6, 94, 11, {
      chamfer: { radius: 4 },
    });
    const leftRim = Matter.Bodies.rectangle(x - 45, y - 8, 9, 29, {
      angle: -0.2,
      chamfer: { radius: 3 },
    });
    const rightRim = Matter.Bodies.rectangle(x + 45, y - 8, 9, 29, {
      angle: 0.2,
      chamfer: { radius: 3 },
    });

    return Matter.Body.create({
      parts: [base, leftRim, rightRim],
      friction: 0.72,
      frictionAir: 0.045,
      restitution: 0.22,
      density: 0.0055,
      label,
    });
  }

  private createPanChains(hook: { x: number; y: number }, pan: Matter.Body): Matter.Constraint[] {
    const cLeft = Matter.Constraint.create({
      pointA: { x: hook.x, y: hook.y },
      bodyB: pan,
      pointB: { x: -42, y: -12 },
      length: CHAIN_LEN,
      stiffness: 0.75,
      damping: 0.14,
    });
    const cRight = Matter.Constraint.create({
      pointA: { x: hook.x, y: hook.y },
      bodyB: pan,
      pointB: { x: 42, y: -12 },
      length: CHAIN_LEN,
      stiffness: 0.75,
      damping: 0.14,
    });
    return [cLeft, cRight];
  }

  public getHookPosition(side: 'left' | 'right'): { x: number; y: number } {
    const dir = side === 'left' ? -1 : 1;
    return {
      x: PIVOT_X + Math.cos(this.beamAngle) * BEAM_HALF_LEN * dir,
      y: PIVOT_Y + Math.sin(this.beamAngle) * BEAM_HALF_LEN * dir,
    };
  }

  public setTargetState(targetAngle: number, strainLevel: number, isGoldenZone: boolean): void {
    this.targetBeamAngle = targetAngle;
    this.strainLevel = strainLevel;
    this.isGoldenZone = isGoldenZone;
  }

  public spawnWeightDrop(dropped: DroppedWeight): void {
    const rightHook = this.getHookPosition('right');
    const dropX = Math.max(
      rightHook.x - 24,
      Math.min(rightHook.x + 24, rightHook.x + dropped.dropOffsetX * 24),
    );
    const dropY = Math.max(24, rightHook.y - 36);

    let body: Matter.Body;
    let meta: WeightBodyMeta;

    if (dropped.kind === 'nugget') {
      body = Matter.Bodies.polygon(dropX, dropY, 7, 13.5, {
        restitution: 0.28,
        friction: 0.78,
        frictionAir: 0.015,
        density: 0.004,
        angle: (dropped.dropIndex * 1.1) % Math.PI,
      });
      meta = {
        kind: 'nugget',
        dropIndex: dropped.dropIndex,
        actualWeight: dropped.actualWeight,
      };
    } else if (dropped.kind === 'bar') {
      body = Matter.Bodies.trapezoid(dropX, dropY, 38, 17, 0.22, {
        restitution: 0.2,
        friction: 0.85,
        frictionAir: 0.012,
        density: 0.0075,
        angle: dropped.dropOffsetX * 0.25,
      });
      meta = {
        kind: 'bar',
        dropIndex: dropped.dropIndex,
        actualWeight: dropped.actualWeight,
      };
    } else {
      body = Matter.Bodies.polygon(dropX, dropY, 6, 15, {
        restitution: 0.34,
        friction: 0.75,
        frictionAir: 0.014,
        density: 0.005,
        angle: 0.4,
      });
      meta = {
        kind: 'geode',
        subKind: 'geode-whole',
        dropIndex: dropped.dropIndex,
        actualWeight: dropped.actualWeight,
        isHollow: dropped.geodeOutcome?.isHollow ?? false,
        geodeLabel: dropped.geodeOutcome?.label ?? `+${dropped.actualWeight}`,
        cracked: false,
      };
    }

    // Small initial downward drop velocity for snappy feel
    Matter.Body.setVelocity(body, { x: dropped.dropOffsetX * 0.45, y: 2.2 });
    Matter.Body.setAngularVelocity(body, dropped.dropOffsetX * 0.06);

    this.weightBodies.set(body.id, { body, meta });
    Matter.Composite.add(this.world, body);
  }

  private processGeodeSplits(): void {
    while (this.pendingGeodeSplits.length > 0) {
      const item = this.pendingGeodeSplits.shift();
      if (!item) break;

      const { body, meta } = item;
      const pos = { x: body.position.x, y: body.position.y };
      const isHollow = Boolean(meta.isHollow);

      // Remove intact geode
      this.weightBodies.delete(body.id);
      Matter.Composite.remove(this.world, body);

      // Spawn two chaotic split halves!
      const radius = isHollow ? 8.5 : meta.actualWeight >= 4.5 ? 13 : 10.5;
      const subKind = isHollow ? 'geode-quartz' : 'geode-gold';

      [-1, 1].forEach((dir) => {
        const shard = Matter.Bodies.polygon(pos.x + dir * 7, pos.y - 3, 5, radius, {
          restitution: 0.42,
          friction: 0.72,
          frictionAir: 0.015,
          density: isHollow ? 0.0022 : 0.0055,
          angle: dir * 0.7,
        });
        Matter.Body.setVelocity(shard, { x: dir * (1.2 + Math.random() * 0.8), y: -2.4 });
        Matter.Body.setAngularVelocity(shard, dir * 0.14);

        this.weightBodies.set(shard.id, {
          body: shard,
          meta: {
            kind: 'geode',
            subKind,
            dropIndex: meta.dropIndex,
            actualWeight: meta.actualWeight / 2,
            isHollow,
            cracked: true,
          },
        });
        Matter.Composite.add(this.world, shard);
      });

      this.callbacks.onGeodeCrack(isHollow);
      this.spawnSparks(pos.x, pos.y, 14, isHollow ? '#C4B5FD' : '#FFD447', 'shard');
      this.callouts.push({
        x: Math.max(80, Math.min(WORLD_WIDTH - 80, pos.x)),
        y: Math.max(46, pos.y - 18),
        text: meta.geodeLabel ?? (isHollow ? 'Hollow +0.5!' : 'Gold Vein!'),
        color: isHollow ? '#DDD6FE' : '#FFE066',
        life: 1.35,
        maxLife: 1.35,
      });
    }
  }

  /**
   * Literally severs the right Matter.js chain constraints so the brass pan
   * and all piled gold bars launch and tumble across Mr. Winks' wooden counter!
   */
  public triggerChainSnap(): void {
    if (this.snapped) return;
    this.snapped = true;
    this.targetBeamAngle = -0.34; // Left side snaps down once right chain breaks!
    this.beamAngularVelocity = -0.14;
    this.hitStopRemaining = this.reducedMotion ? 0 : 0.075;
    this.shakeTime = this.reducedMotion ? 0 : 0.42;
    this.shakeIntensity = this.reducedMotion ? 0 : 7;

    const hookPos = this.getHookPosition('right');
    this.spawnSparks(hookPos.x, hookPos.y + 8, 18, '#F97316', 'spark');
    this.spawnSparks(hookPos.x, hookPos.y + 12, 12, '#FFE066', 'circle');
    // Flying snapped brass chain links!
    for (let i = 0; i < 6; i++) {
      this.particles.push({
        x: hookPos.x + (Math.random() - 0.5) * 14,
        y: hookPos.y + 8 + i * 9,
        vx: (Math.random() - 0.35) * 5.2,
        vy: -(1.8 + Math.random() * 2.8),
        life: 0.95,
        maxLife: 0.95,
        size: 7,
        color: '#E8B85A',
        shape: 'link',
        rotation: Math.random() * Math.PI,
        vRot: (Math.random() - 0.5) * 0.4,
      });
    }

    // Remove the right chains from the physics world!
    for (const chain of this.rightChains) {
      Matter.Composite.remove(this.world, chain);
    }
    this.rightChains = [];

    // Kick the right pan and every gold weight into chaotic tumbling flight
    Matter.Body.setVelocity(this.rightPan, { x: 2.8, y: -3.2 });
    Matter.Body.setAngularVelocity(this.rightPan, 0.24);

    for (const { body } of this.weightBodies.values()) {
      Matter.Body.setVelocity(body, {
        x: (Math.random() - 0.35) * 6.5,
        y: -(3.6 + Math.random() * 3.4),
      });
      Matter.Body.setAngularVelocity(body, (Math.random() - 0.5) * 0.45);
    }

    this.callouts.push({
      x: Math.min(WORLD_WIDTH - 70, hookPos.x - 10),
      y: Math.max(46, hookPos.y),
      text: 'SNAP!!',
      color: '#FCA5A5',
      life: 1.4,
      maxLife: 1.4,
    });
  }

  public spawnPayoutCallout(deltaBonus: number, isGolden: boolean): void {
    const pan = this.rightPan.position;
    this.callouts.push({
      x: Math.max(76, Math.min(WORLD_WIDTH - 76, pan.x)),
      y: Math.max(46, pan.y - 34),
      text: isGolden ? `✦ 2× GOLDEN! +${deltaBonus.toFixed(2)}` : `+${deltaBonus.toFixed(2)} GOLD`,
      color: isGolden ? '#FFE066' : '#FEF3C7',
      life: 1.35,
      maxLife: 1.35,
    });
  }

  public triggerCashOutFountain(isEureka: boolean): void {
    if (this.reducedMotion) return;
    const pan = this.rightPan.position;
    const count = isEureka ? 22 : 12;
    for (let i = 0; i < count; i++) {
      const spread = (Math.random() - 0.5) * 5.6;
      const lift = -(4.2 + Math.random() * (isEureka ? 4.2 : 2.6));
      const maxLife = 0.85 + Math.random() * 0.45;
      this.particles.push({
        x: pan.x + (Math.random() - 0.5) * 44,
        y: pan.y - 10,
        vx: spread,
        vy: lift,
        life: maxLife,
        maxLife,
        size: isEureka ? 7.5 : 6.2,
        color: '#FFD447',
        shape: 'coin',
        rotation: Math.random() * Math.PI,
        vRot: (Math.random() - 0.5) * 0.35,
      });
    }
    this.callouts.push({
      x: Math.max(84, Math.min(WORLD_WIDTH - 84, pan.x)),
      y: Math.max(48, pan.y - 42),
      text: isEureka ? '✦ 2× CASHED OUT! ✦' : 'CASHED OUT!',
      color: '#86EFAC',
      life: 1.2,
      maxLife: 1.2,
    });
  }

  public spawnSparks(
    x: number,
    y: number,
    count: number,
    color: string,
    shape: Particle['shape'] = 'spark',
  ): void {
    if (this.reducedMotion) return;
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 1.1 + Math.random() * 3.6;
      const maxLife = 0.32 + Math.random() * 0.35;
      this.particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 1.2,
        life: maxLife,
        maxLife,
        size: 2.5 + Math.random() * 3.5,
        color,
        shape,
        rotation: Math.random() * Math.PI,
        vRot: (Math.random() - 0.5) * 0.3,
      });
    }
  }

  public step(dtSec: number): void {
    const dt = Math.min(0.033, Math.max(0.008, dtSec));

    if (this.hitStopRemaining > 0) {
      this.hitStopRemaining = Math.max(0, this.hitStopRemaining - dt);
      return;
    }

    if (this.shakeTime > 0) {
      this.shakeTime = Math.max(0, this.shakeTime - dt);
    }

    // Spring-damper beam physics
    const stiffness = this.reducedMotion ? 16 : 9.5;
    const damping = this.reducedMotion ? 0.72 : 0.87;
    const tremor =
      !this.snapped && !this.reducedMotion && this.strainLevel >= 0.6
        ? Math.sin(performance.now() * 0.038) * (this.isGoldenZone ? 0.018 : 0.009)
        : 0;

    const diff = this.targetBeamAngle + tremor - this.beamAngle;
    this.beamAngularVelocity = (this.beamAngularVelocity + diff * stiffness * dt) * damping;
    this.beamAngle += this.beamAngularVelocity;

    // Update chain anchor hooks attached to the moving beam tips
    const leftHook = this.getHookPosition('left');
    for (const c of this.leftChains) {
      c.pointA = { x: leftHook.x, y: leftHook.y };
    }
    if (!this.snapped) {
      const rightHook = this.getHookPosition('right');
      for (const c of this.rightChains) {
        c.pointA = { x: rightHook.x, y: rightHook.y };
      }
    }

    // Ambient golden sparkle particles inside the 2x Golden Balance Zone
    if (this.isGoldenZone && !this.snapped && !this.reducedMotion && Math.random() < 0.25) {
      const p = this.rightPan.position;
      this.particles.push({
        x: p.x + (Math.random() - 0.5) * 74,
        y: p.y - 8,
        vx: (Math.random() - 0.5) * 0.4,
        vy: -(0.7 + Math.random() * 0.9),
        life: 0.75,
        maxLife: 0.75,
        size: 3 + Math.random() * 2.5,
        color: '#FFE066',
        shape: 'circle',
        rotation: 0,
        vRot: 0,
      });
    }

    Matter.Engine.update(this.engine, dt * 1000);
    this.processGeodeSplits();

    // Step particles & floating callouts
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.x += p.vx;
      p.y += p.vy;
      if (p.shape === 'coin' || p.shape === 'link') {
        p.vy += 0.22;
      } else if (p.shape !== 'circle') {
        p.vy += 0.14;
      }
      p.rotation += p.vRot;
    }

    for (let i = this.callouts.length - 1; i >= 0; i--) {
      const c = this.callouts[i];
      c.life -= dt;
      c.y -= 18 * dt;
      if (c.life <= 0) {
        this.callouts.splice(i, 1);
      }
    }
  }

  public destroy(): void {
    Matter.Events.off(this.engine, 'collisionStart');
    Matter.World.clear(this.world, false);
    Matter.Engine.clear(this.engine);
  }
}
