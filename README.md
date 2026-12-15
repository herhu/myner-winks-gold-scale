# MYNER · Mr. Winks' Gold Scale

A browser-playable **Phase 1 feature demo** built for MYNER's new **"Scan a product at home & answer a short review survey"** activity.

Members scan a household product (via live camera barcode, hands-free photo, or sample items), give **Miss Kiss** a 2-tap honest review, and step over to **Mr. Winks' assay shop** to play a chaotic 2D physics push-your-luck game for variable gold nugget rewards—ending with MYNER's **Review Summary Receipt** and **5/5 Weekly Streak** celebration.

---

## 1. The Game Loop

1. **Home Product Scan (Live Camera Barcode + Photo or Sample Items)**
   - Uses `@zxing/browser` to decode real EAN-13 / EAN-8 / UPC-A / UPC-E / Code-128 / QR barcodes and queries the free **Open Food Facts API** to auto-fill product name, brand, pack size, and weight tier (`light`, `moderate`, `hefty`).
   - Includes a **Hands-Free Steady-Hold Photo** mode and **Upload Photo** fallback so *any* item at home can be scanned and placed physically onto Mr. Winks' brass pan.
2. **Miss Kiss's Quick Honest Review (`+0.50` Base Nuggets)**
   - Members pick a `1★–5★` rating and a standout tag (*Daily staple*, *Feels overpriced*, *Annoying packaging*, *Might switch brands*, *Better than expected*).
   - **Merchant Value Rule:** Honest `1★` critiques earn the exact same `+0.50` base reward and full Assay Weight as `5★` ratings—eliminating fake 5-star farming so MYNER delivers unbiased post-purchase insights to CPG brands.
3. **Mr. Winks' Gold Scale (2D Rigid-Body Physics via `matter-js`)**
   - Your scanned product sits on the left brass pan with a **hidden weight limit** calibrated to its product tier.
   - Across up to **5 drops** (tap a weight or aim directly above the right pan), choose from 3 iconic pieces:
     - **Nugget (`+2.5`)** — steady, low swing
     - **Gold Bar (`+5.0`)** — heavy impact, faster payout jump, hops the opposite pan
     - **Mystery Geode (`???`)** — cracks open on impact into 2 bouncing pieces (from hollow `+0.5` quartz to a `+6.5` motherlode)
   - **3 Variable Endings:**
     - **Smart Cash-Out (Win):** Collect your stacked gold before the scale breaks.
     - **Golden Balance (`2×` Eureka):** Cash out inside `[85%, 100%]` of hidden capacity to **double your bonus**.
     - **Chain Snap (Lose):** Exceed capacity → 75ms hit-stop → Matter.js severs the right chain constraints and flings the pan and gold across the counter (`0.00` game bonus, while preserving your `+0.50` review payout).
4. **Summary Receipt & 5/5 Weekly Streak**
   - Uses **Mort** & **Muffin** across win, 2× celebration, and snap poses, followed by an itemized **Review Summary Receipt** (with captured Brand Insight) and an animated **5/5 Weekly Streak** (`+5.00` bonus nuggets + confetti).

---

## 2. The MYNER Way (Architecture & Hiring Playbook)

This demo is intentionally structured around MYNER's 3-phase product engineering model:

| Phase | Focus | How This Project Demonstrates It |
|---|---|---|
| **1. Value Creation = WHAT** *(this case study)* | Demo first, taste, unique things, product work | Original 2D physics balance mechanic using MYNER's **unused characters** (**Miss Kiss** & **Mr. Winks**) + business thesis (unbiased CPG reviews) |
| **2. Engineering = HOW** | Scalable, robust, clean separation of concerns | Pure, framework-agnostic TypeScript game & economy engine (`src/engine/scaleEngine.ts`) decoupled from `matter-js` physics (`src/physics/`) and React UI (`src/components/`) — ready to swap the Canvas renderer for native Rive/Skia |
| **3. Proof of Work = WE GOOD?** | Attention to detail, edge cases, UX feel | Synthesized Web Audio frontier music + velocity-scaled collision clinks (`src/audio/soundEngine.ts`), native `<dialog>` accessibility, `prefers-reduced-motion` support, and 0-drop/post-snap state guards |
| **The Harness** | **Test the non-deterministic deterministically** | Seeded Mulberry32 PRNG (`src/engine/prng.ts`) + automated **1,000-play Monte Carlo Economy Harness** (`src/engine/harness.ts`) across *Cautious*, *Balanced*, and *Greedy* policies, runnable via Vitest and live inside the collapsed **`PM & Harness`** drawer |

---

## 3. Project Structure

```text
winks-gold-scale/
├── public/assets/characters/   # MYNER character sprites (Mort, Muffin, Miss Kiss, Mr. Winks, Pinch McGee)
├── src/
│   ├── audio/soundEngine.ts    # Zero-dependency Web Audio music loop + velocity-scaled SFX
│   ├── engine/
│   │   ├── prng.ts             # Deterministic Mulberry32 seeded PRNG
│   │   ├── catalog.ts          # Home products & unbiased sentiment tags
│   │   ├── scaleEngine.ts      # Pure game state machine & economy formulas
│   │   ├── harness.ts          # 1,000-play Monte Carlo invariant harness
│   │   └── scaleEngine.test.ts # Vitest unit & economy invariant suite
│   ├── physics/
│   │   └── scalePhysicsWorld.ts # Matter.js 2D rigid-body scale, chains, geode splits & snap chaos
│   ├── services/
│   │   └── barcodeLookup.ts    # Open Food Facts v2 API lookup & weight-tier inference
│   └── components/             # Phone shell, Camera scanner, Miss Kiss review, Scale canvas, Endings, Receipt, PM & Harness drawer
└── vercel.json                 # Zero-config static deployment
```

---

## 4. Run Locally, Test & Deploy

```bash
# Install dependencies
npm install

# Run unit tests + deterministic 1,000-play Economy Harness
npm test

# Start local dev server
npm run dev

# Typecheck & build production bundle
npm run build
```

Deploy as a static site in one command:

```bash
npx vercel --prod
```
