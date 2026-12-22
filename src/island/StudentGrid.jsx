// 4x4 roster grid shown alongside the island — one tile per student
// (Taylor's real classes max out at 16), showing their GROWING tama (not
// their chosen display tama — see the asymmetric-design note below),
// growth meter, name, and current gotchiPts balance (the spendable
// currency — see TeacherDashboard.jsx's file header for the
// gotchiPts/lifetimePts split; the meter above it tracks lifetimePts
// instead, so spending never moves it). Tamadex progress isn't shown here
// — that lives inside the toast (TamadexToast.jsx) a tile opens on click,
// so it's not duplicated in two places. Empty slots render as plain
// placeholders, matching the mockup. Tamas play the "walking_forward"
// animation state (a face-the-camera walk-in-place, body frames [4,5],
// static eyes/mouth) in place — no roaming/movement, this is a dashboard
// panel, not part of the island canvas itself.
//
// Asymmetric by design: the island field shows whatever tama a student
// has chosen to display (resolveDisplayTama in growth.js — 'current'
// growing tama by default, or a specific completed adult they picked in
// the tamadex toast), but this tile always shows growth.currentTama
// directly regardless of that choice — it's a progress/status readout
// (paired with the meter right below it), not the showcase. A student
// mid-toddler can proudly display a finished adult on the island while
// this tile still tracks the toddler actually growing.
//
// The exception: once a student is retired (every tama collected — see
// growth.js's isCollectionComplete) there's nothing growing left to track,
// so the tile shows their display tama too. Only the resting sprite
// switches — the job queue below still keys off growth.currentTama, so the
// final reveal plays honestly and changing the display pick later just
// swaps the sprite, no evolution sequence.
//
// Tapping a tile opens the tamadex toast (see TamadexToast.jsx), where a
// student can change their display tama; a future item shop could pop
// out from here too.
//
// Evolution overlay: whenever a tile's growth.currentTama identity changes
// (egg->baby, baby->toddler, ..., adult->a fresh egg next cycle), it plays
// a short transformation sequence — cycle idle/happy (or, for an egg, the
// real egg_hatch crack/burst frames), shake, white flash-hold-reveal —
// before settling back into the normal walking_forward loop. Ported from
// the old gotchigarden.html's triggerEvolve() (see that repo's EVOLVE
// SEQUENCE section): same cycle -> shake -> flash -> reveal shape, same
// sine-wave shake, just the ANIMATION choreography — none of the old
// cost/feeding/wait-days gating carried over, since growth here already
// advances the moment points land (see growth.js). Unlike the old code
// (which only animated baby->adult; egg hatching was a wholly separate
// flow there), this plays for every stage change here including
// egg->baby, using egg_hatch's actual crack/burst frames in place of the
// idle/happy cycle (an egg has no face to cycle/shake).
//
// The flash itself is a silhouette of the sprite being shown, not a plain
// white box — a second copy of the same TamaComposite, CSS-filtered to
// brightness(0) invert(1) (turns every opaque pixel white, same alpha
// shape the sprite already has — see TamadexToast's brightness(0) for the
// black-silhouette half of this trick), faded in/out via opacity. That
// keeps the flash shaped to whatever's actually on screen — including
// transparent pixels around it — instead of flashing a hard-edged square.
//
// adult->new-egg is its own separate sequence (runNewCycleSequence, not
// runEvolution) — no flash at all. A finished adult wrapping around to a
// fresh egg isn't really "transforming into" the egg the way baby/
// toddler/teen/adult stages are, so instead: the adult waves goodbye,
// walks off (slides out using walk_left's frames, mirrored to face the
// direction of travel — the same frame data the island's roamers walk
// with), a brief empty beat once it's off-tile (clipped by the tile's own
// overflow:hidden, no extra work needed), then the new egg appears.
//
// Tile-only, by request — the island field's roamers are untouched.
//
// Coin rain ("Tama Time" — see TeacherDashboard.jsx/useClassroomStore.js's
// pendingPts/distributeClass): whenever a write increases a student's
// gotchiPts, a shower of falling coin icons plays — one drop per point,
// capped at RAIN_MAX_DROPS, staggered so several are visibly falling at
// once (that's the "raining," not one-at-a-time), each firing
// playAddPoint() as it spawns.
//
// A JOB QUEUE, not a timer, drives all of this. Each realtime write this
// tile sees (a plain point add, or one stage of a multi-stage distribute —
// see distributeOneStudent) becomes a "job" — its own complete before/after
// snapshot — pushed onto a per-tile queue. A single processor drains that
// queue one job at a time, always letting the current job's ENTIRE reveal
// (coin rain, meter, and/or evolution) finish before starting the next,
// no matter how close together the underlying writes actually land.
// There's deliberately no gap constant to keep in sync with anything on
// the server anymore, and no cancellation logic either — a newer write
// just queues up behind whatever's already playing instead of interrupting
// it. (Two things this doesn't need to solve: the RANDOM stage a student
// lands on — toddler/teen/adult picks in growth.js's advanceGrowth — is
// still decided server-side and only ever arrives via these writes, so the
// queue never has to guess at it; and since distributeOneStudent now
// writes each stage's own proportional share of points rather than
// front-loading everything into one write, the coin shower plays once per
// job/write — reading as "a little more, again" through a chain of stages
// rather than a big shower repeating.)
//
// The growth meter (see runMeterJob below) is driven by this SAME queue,
// not live props — while an earlier job is still animating, live props may
// already reflect a LATER job's result, so both the sprite and the meter
// read their identity/position from the CURRENT job's own snapshot, not
// from student.growth/gotchiPts directly.

import { memo, useEffect, useRef, useState } from 'react';
import { isCollectionComplete, meterFraction, resolveDisplayTama, POINTS_PER_GROWTH } from '../game/growth.js';
import { resolveAnimState, spriteUrl } from '../game/spriteData.js';
import { TamaComposite } from '../game/spriteCompositor.jsx';
import { playAddPoint } from '../sound.js';
import { findFrameColor } from '../game/frameColors.js';
import { FRAME_FALLBACK_COLOR, tileBgStyleFor } from './tileAppearance.js';

const GRID_SIZE = 16; // 4x4 — matches the real max class size, not just the current roster
const TILE_SCALE = 2; // mini sprites are 32x32 native; on-screen size within the tile
const TILE_ANIM_FPS = 2; // was 4 — read as too fast for a small in-place idle bob

const WALKING_FORWARD = resolveAnimState('walking_forward');
const EGG_ROCK = resolveAnimState('egg_rock');
const EGG_HATCH = resolveAnimState('egg_hatch');
const IDLE = resolveAnimState('idle');
const HAPPY = resolveAnimState('happy');
const WALK = resolveAnimState('walk_left'); // reused for the adult->new-egg "walks off" beat, mirrored to face right

// Evolution sequence timings (ms), adapted from triggerEvolve()'s
// stand/cycle/shake/flash/wave beats — shortened a bit since this is a
// small dashboard tile, not a full-screen moment. These no longer need to
// fit inside any particular gap — the job queue above lets each reveal run
// exactly as long as it takes — so these are free to lengthen again if a
// more dramatic reveal is wanted; nothing downstream depends on the total.
const EVO_CYCLE_STEP_MS = 150;
const EVO_CYCLE_STEPS = 4; // 4 * 150ms = 0.6s
const EVO_HATCH_WOBBLE_MS = 400; // suspense beat on the resting egg (raw frame 0, not part of egg_hatch's own body array) before cracking starts, sliding side to side
const EVO_HATCH_FRAME_MS = 300; // egg_hatch has 3 frames — 3 * 300ms = 0.9s
const EVO_SHAKE_MS = 500;
const EVO_FLASH_IN_MS = 300;
const EVO_FLASH_HOLD_MS = 200; // a beat held at full white before the reveal starts
const EVO_FLASH_OUT_MS = 400;
const EVO_CELEBRATE_MS = 600; // a brief happy pose, not a full wave animation

// adult->new-egg sequence timings (ms) — see runNewCycleSequence. Not
// ported from the original (it had no equivalent; a wrap-to-a-new-egg
// cycle doesn't exist in the old game), so these are new.
const EVO_WAVE_MS = 900; // static happy pose before setting off
const EVO_WALKOFF_MS = 900; // duration of the slide-out
const EVO_WALK_STEP_MS = 130; // walk-cycle frame swap rate while sliding — quicker than the island's roam pace, reads better over a short distance
const EVO_WALKOFF_DISTANCE_PX = 100; // comfortably past a tile's sprite-area width, so it's fully clipped by the tile's overflow:hidden before the beat ends
const EVO_GONE_MS = 250; // empty beat once it's off-tile, before the egg appears
const EVO_EGG_APPEAR_MS = 450; // holds on the new egg before handing back to normal play

// Coin-rain timings — one drop per point gotchiPts went up by IN THIS ONE
// JOB (not the whole distribute — see the file header), capped so a big
// single step still reads as "a lot of coins" without going on forever.
// Coins spawn faster than they fall (SPAWN < FALL), so several are always
// mid-fall together — that overlap is what makes it read as rain instead
// of a metronome of single coins.
const RAIN_MAX_DROPS = 8;
const RAIN_SPAWN_INTERVAL_MS = 70; // stagger between coins starting to fall
const RAIN_FALL_MS = 450; // how long one coin takes to fall through the tile
const RAIN_SPREAD_PX = 70; // horizontal jitter range each coin's fall path is randomized within

// One "climb" segment of the growth meter's job-driven animation (see
// runMeterJob) — how long it takes to animate from wherever it's sitting
// up to a target fraction. A job that crosses a stage uses two of these
// (climb to full, then — after an instant reset — climb to the leftover);
// a job that doesn't just uses one.
const METER_CLIMB_MS = 700;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// 0-1 progress toward the next growth stage, computed straight from a
// job's own snapshot ({stage, tamaId, gotchiPts, growthConsumedPts,
// lifetimePts} — see the file header) rather than growth.js's meterFraction
// (which expects a full progress object) — a job only ever carries these
// few plain fields.
function snapshotFraction(snapshot) {
  return Math.max(0, Math.min(1, (snapshot.lifetimePts - snapshot.growthConsumedPts) / POINTS_PER_GROWTH));
}

// The in-universe "gotchi coin" icon (16x16), used instead of a generic ★
// so the currency reads as an actual game item rather than an abstract
// rating symbol.
const COIN_URL = spriteUrl('image-95.png');

// Wrapped in memo: IslandView re-renders this component's parent 60x/sec
// (its physics loop bumps a tick to move the field's roamers), but this
// grid's own content only actually needs to update when the roster data
// itself changes — its tiles drive their own animation independently
// (see StudentTile below). Without this, all 16 tiles (each running its
// own meter/sprite-composite/evolution logic) were being torn down and
// re-diffed on every physics frame for no reason — a real perf drag with
// a full class on screen. Relies on the caller passing a stable
// `onSelectStudent` (useCallback) — IslandView.jsx does — since a new
// function reference every render would defeat this the same way.
//
// Note this only protects against IslandView's OWN re-renders (the 60fps
// tick) — it does NOT stop StudentGrid re-rendering when `students` itself
// changes, which it genuinely does on every realtime update. That's fine
// as long as each individual StudentTile still bails out on its own (see
// its own memo below) for every OTHER student whose row didn't change —
// without that, a single point landing for one student would still
// re-render and re-composite all 16 tiles' sprites.
const StudentGrid = memo(function StudentGrid({ students, onSelectStudent }) {
  const tiles = Array.from({ length: GRID_SIZE }, (_, i) => students[i] ?? null);

  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(4, 1fr)',
        gridAutoRows: '1fr',
        gap: 8,
        width: 512,
        maxWidth: '100%',
      }}
    >
      {tiles.map((s, i) =>
        // onSelectStudent passed straight through (stable — see above)
        // rather than wrapped in a fresh `() => onSelectStudent(s)` here:
        // that per-tile arrow was recreated on every StudentGrid render
        // (any realtime update, for ANY student), which — since
        // StudentTile wasn't memoized against it — meant literally every
        // point given to literally anyone re-rendered all 16 tiles.
        s ? <StudentTile key={s.id} student={s} onSelectStudent={onSelectStudent} /> : <EmptyTile key={`empty-${i}`} />,
      )}
    </div>
  );
});

export default StudentGrid;

// Memoized: StudentGrid re-renders on every roster update (any student's
// row changing), but with a stable `onSelectStudent` and `applyRowChange`
// (useClassroomStore.js) preserving reference equality for rows that
// DIDN'T change, memo lets every OTHER tile bail out immediately instead
// of re-running its own meter/sprite-composite/evolution logic for no
// reason. The click handler is built HERE, not passed in as a prop,
// specifically so it doesn't have to be part of this comparison at all.
const StudentTile = memo(function StudentTile({ student, onSelectStudent }) {
  const growth = student.growth;
  const fraction = meterFraction(growth, student.lifetimePts ?? student.gotchiPts);
  const { stage, tamaId } = growth.currentTama; // deliberately the growing tama, not the display tama — see file header
  const isEgg = stage === 'egg';
  // Resting sprite only (never egg — a retired student's currentTama is an
  // adult); see the retired exception in the file header.
  const restingTamaId = isCollectionComplete(growth) ? resolveDisplayTama(student).tamaId : tamaId;

  // --- Job queue: coin rain / meter / evolution ---------------------------
  // See the file header for the full picture. `evo` (the sprite overlay)
  // and `meterDisplay` (the growth meter's own animated position) are both
  // driven by whatever job the queue is currently playing — null/live-prop-
  // driven whenever the queue is empty. prevSnapshotRef remembers the props
  // as of the LAST detected change (not the last one PLAYED — a snapshot
  // is captured the instant it's seen, whether or not the queue has gotten
  // around to animating it yet), so a burst of realtime events still chains
  // into correctly-ordered jobs (each one's "before" is exactly the
  // previous one's "after") no matter how the processor's pace compares to
  // how fast they arrived.
  const prevSnapshotRef = useRef(null);
  const queueRef = useRef([]); // FIFO of {oldSnapshot, newSnapshot} jobs waiting to play
  const processingRef = useRef(false);
  const [evo, setEvo] = useState(null);
  const [meterDisplay, setMeterDisplay] = useState(() => ({ fraction, instant: false }));

  // Cycles walking_forward's 2 body frames in place — no position movement
  // (this is a static tile, not the roaming island), just a "still alive"
  // animation. Eggs get the same treatment via egg_rock instead (no face
  // to animate, so faceOffset stays unused for them).
  //
  // Paused for the whole time evo is active (bug fix: this used to tick
  // unconditionally, completely decoupled from the reveal sequence below
  // — `showing`'s evo-vs-normal branch meant it never actually rendered
  // during a reveal, but it kept firing/re-rendering underneath the whole
  // time regardless, which is exactly the "walking/evolving/coin
  // animations competing" Taylor reported. Depending on `evo` here makes
  // "pause the idle loop for a reveal, resume once it's back to null" an
  // explicit guarantee instead of something render logic just happened to
  // paper over).
  const [animFrame, setAnimFrame] = useState(0);
  useEffect(() => {
    if (evo) return;
    const id = setInterval(() => setAnimFrame((f) => f + 1), 1000 / TILE_ANIM_FPS);
    return () => clearInterval(id);
  }, [evo]);

  // Drains queueRef one job at a time, always awaiting a job's FULL reveal
  // (sprite + meter together) before starting the next — see runJob below.
  // Idempotent/re-entrant safe: called every time something new is queued,
  // but processingRef means only one drain loop is ever actually running;
  // whichever call finds the queue non-empty and processingRef false just
  // keeps going until it's drained everything, including anything pushed
  // on WHILE it was working.
  async function processQueue() {
    if (processingRef.current) return;
    processingRef.current = true;
    while (queueRef.current.length > 0) {
      const job = queueRef.current.shift();
      await runJob(job, setEvo, setMeterDisplay);
    }
    processingRef.current = false;
  }

  useEffect(() => {
    const newSnapshot = {
      stage,
      tamaId,
      gotchiPts: student.gotchiPts,
      growthConsumedPts: growth.growthConsumedPts,
      lifetimePts: student.lifetimePts ?? student.gotchiPts,
    };
    const prev = prevSnapshotRef.current;
    prevSnapshotRef.current = newSnapshot;
    if (prev == null) return; // initial mount — this render already shows it correctly, nothing to animate

    const tamaChanged = prev.tamaId !== newSnapshot.tamaId || prev.stage !== newSnapshot.stage;
    const ptsIncreased = newSnapshot.gotchiPts > prev.gotchiPts;
    const growthAdvanced = newSnapshot.growthConsumedPts > prev.growthConsumedPts;
    if (!tamaChanged && !ptsIncreased && !growthAdvanced) return; // e.g. a pure deduction — nothing to play

    queueRef.current.push({ oldSnapshot: prev, newSnapshot });
    processQueue();
    // Only re-run when something in the snapshot actually changes —
    // intentionally not depending on setEvo/setMeterDisplay (both stable)
    // or processQueue/runJob (pure aside from those stable setters).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, tamaId, student.gotchiPts, growth.growthConsumedPts, student.lifetimePts]);

  const eggFrameIdx = animFrame % EGG_ROCK.body.length;
  const normalFrames = isEgg
    ? { body: EGG_ROCK.body[eggFrameIdx], eyes: 0, mouth: 0 }
    : {
        body: WALKING_FORWARD.body[animFrame % WALKING_FORWARD.body.length],
        eyes: WALKING_FORWARD.eyes[animFrame % WALKING_FORWARD.eyes.length],
        mouth: WALKING_FORWARD.mouth[animFrame % WALKING_FORWARD.mouth.length],
      };
  const normalFaceOffset = isEgg
    ? undefined
    : {
        x: WALKING_FORWARD.faceOffsetX[animFrame % WALKING_FORWARD.faceOffsetX.length],
        y: WALKING_FORWARD.faceOffsetY[animFrame % WALKING_FORWARD.faceOffsetY.length],
      };
  const normalMirrored = isEgg && EGG_ROCK.bodyMirror[eggFrameIdx % EGG_ROCK.bodyMirror.length];

  // While evolving, override what's shown — see evoSpriteFor below for the
  // per-phase logic (which pet, which pose, whether it's shaking/walking,
  // or (the 'gone' phase, adult->new-egg only) hidden entirely). Reads the
  // CURRENT job's own oldTama/newTama (carried on `evo` itself), not live
  // props — while an earlier job is still animating, live props may
  // already reflect a LATER job's result.
  const showing = evo
    ? evoSpriteFor(evo)
    : { tamaId: isEgg ? 'egg' : restingTamaId, frames: normalFrames, mirrored: normalMirrored, faceOffset: normalFaceOffset, shakeX: 0, walkX: 0 };

  // Full opacity through both flashIn and the flashHold beat (the "swap
  // happens while fully white" moment — see evoSpriteFor); only flashOut
  // actually animates back down to reveal what's underneath.
  const flashOpacity = evo?.phase === 'flashIn' || evo?.phase === 'flashHold' ? 1 : 0;
  const flashMs = evo?.phase === 'flashIn' ? EVO_FLASH_IN_MS : evo?.phase === 'flashOut' ? EVO_FLASH_OUT_MS : 0;

  // Gotchi Shop's "Customization" category (see frameColors.js) — a
  // purely cosmetic ring around this tile, the growing tama's own
  // "frame." Drawn as `outline` (with a negative outlineOffset so it sits
  // right where the default 1px border is, instead of adding to it), NOT
  // `border` — outline is paint-only and never participates in the box
  // model, so equipping a frame color can't change tileStyle's own
  // content-box size. It used to be a `border` override, which DID: with
  // tileStyle's boxSizing:'border-box', a 3px frame border vs. the default
  // 1px ate 4px of vertical space that this layout's name/sprite/meter
  // stack doesn't have to spare, intermittently clipping the meter bar
  // (overflow:hidden) for framed tiles only — see the bug report that
  // caught this ("progress bars look different... has to do with when
  // frames are applied").
  const equippedColor = student.equippedFrameColor ? findFrameColor(student.equippedFrameColor) : null;
  const frameColorStyle = equippedColor
    ? { outline: `3px solid ${equippedColor.color}`, outlineOffset: -3, boxShadow: `0 0 6px ${equippedColor.color}` }
    : null;

  return (
    <div
      role="button"
      style={{ ...tileStyle, ...tileBgStyleFor(student.equippedBackground), ...frameColorStyle, cursor: 'pointer' }}
      onClick={() => onSelectStudent(student)}
    >
      <div style={topBarStyle}>
        <div style={nameStyle}>{student.name}</div>
        <div style={ptsStyle}>
          <img src={COIN_URL} alt="" style={coinIconStyle} />
          {student.gotchiPts}
        </div>
      </div>
      {/* marginTop:'15%' pushes the tama down from the top bar — a
          percentage, not a fixed px, so it scales with the tile (percentage
          margins resolve against the containing block's WIDTH per the CSS
          spec, which equals this tile's height too since tileStyle is a
          square — aspectRatio: '1 / 1'). Started at 30% (per the original
          request), but that pushed the sprite + meter bar below it past
          the tile's bottom edge — tileStyle's overflow:hidden was clipping
          the meter out of view entirely. Dialed back down to 15%. */}
      <div style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center', height: 32 * TILE_SCALE, marginTop: '15%' }}>
        {!showing.hidden && (
          <div style={{ position: 'relative', transform: `translateX(${(showing.shakeX || 0) + (showing.walkX || 0)}px)` }}>
            {/* shakeX and walkX are both driven per-frame via rAF (see runEvolution/runNewCycleSequence), so no CSS transition here — it would just add lag on top of already-smooth manual animation. */}
            <TamaComposite
              tamaId={showing.tamaId}
              variant="mini"
              frames={showing.frames}
              scale={TILE_SCALE}
              mirrored={showing.mirrored}
              faceOffset={showing.faceOffset}
            />
            <div style={{ ...flashMaskStyle, opacity: flashOpacity, transition: `opacity ${flashMs}ms linear` }}>
              <TamaComposite
                tamaId={showing.tamaId}
                variant="mini"
                frames={showing.frames}
                scale={TILE_SCALE}
                mirrored={showing.mirrored}
                faceOffset={showing.faceOffset}
              />
            </div>
            {showing.rainDrops?.map((d) => (
              <img
                key={d.id}
                src={COIN_URL}
                alt=""
                style={{
                  ...coinDropStyle,
                  left: `calc(50% + ${d.x}px)`,
                  opacity: d.opacity,
                  transform: `translate(-50%, ${d.y}px)`,
                }}
              />
            ))}
          </div>
        )}
      </div>
      {isCollectionComplete(growth) ? (
        // Retired — every tama collected, growth stopped (see growth.js's
        // isCollectionComplete), so there's no next stage to meter toward.
        <div style={completeStyle} title="Every tama collected!">
          ★ Complete!
        </div>
      ) : (
        <div style={meterTrackStyle} title={`${Math.round(fraction * POINTS_PER_GROWTH)}/${POINTS_PER_GROWTH} pts to next stage`}>
          <div
            style={{
              ...meterFillStyle,
              width: `${meterDisplay.fraction * 100}%`,
              ...(meterDisplay.instant ? { transition: 'none' } : null),
            }}
          />
        </div>
      )}
    </div>
  );
});

// Runs ONE queued job's ENTIRE reveal (sprite + meter, together) and
// resolves only once both are fully finished — see StudentTile's
// processQueue, which awaits this once per job before starting the next.
// No cancellation to worry about here: the queue guarantees jobs never
// overlap, so each one always gets to play out completely.
async function runJob({ oldSnapshot, newSnapshot }, setEvo, setMeterDisplay) {
  const tamaChanged = oldSnapshot.tamaId !== newSnapshot.tamaId || oldSnapshot.stage !== newSnapshot.stage;
  const ptsDelta = newSnapshot.gotchiPts > oldSnapshot.gotchiPts ? newSnapshot.gotchiPts - oldSnapshot.gotchiPts : 0;
  const growthAdvanced = newSnapshot.growthConsumedPts > oldSnapshot.growthConsumedPts;

  const tasks = [runMeterJob(oldSnapshot, newSnapshot, growthAdvanced, setMeterDisplay)];
  if (ptsDelta > 0 || tamaChanged) tasks.push(runSpriteJob(oldSnapshot, newSnapshot, tamaChanged, ptsDelta, setEvo));
  await Promise.all(tasks);
  setEvo(null); // back to normal play until the next job (if any) starts
}

// Animates the growth meter for one job. A plain points-only job (no
// stage crossed) just climbs directly from wherever it's sitting to the
// new fraction. A job that DID cross a stage always plays climb-to-full,
// instant-reset, climb-to-leftover — regardless of what the raw before/
// after fraction NUMBERS happen to be (an exact multiple of
// POINTS_PER_GROWTH lands the leftover back at the same fraction it
// started at, which is exactly why this can't be driven by comparing
// values: the journey is real even when the destination coincides with
// the origin — see the file header for the concrete "10 points" example).
async function runMeterJob(oldSnapshot, newSnapshot, growthAdvanced, setMeterDisplay) {
  const newFraction = snapshotFraction(newSnapshot);
  if (!growthAdvanced) {
    setMeterDisplay({ fraction: newFraction, instant: false });
    await sleep(METER_CLIMB_MS);
    return;
  }
  setMeterDisplay({ fraction: 1, instant: false });
  await sleep(METER_CLIMB_MS);
  setMeterDisplay({ fraction: 0, instant: true });
  // Double rAF: waits for the browser to actually PAINT the instant reset
  // before the next line re-enables the transition — otherwise React/the
  // browser can coalesce both style changes into one paint and it'd just
  // animate straight from full to the leftover, skipping the reset.
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  setMeterDisplay({ fraction: newFraction, instant: false });
  await sleep(METER_CLIMB_MS);
}

// The sprite half of a job: coin rain (if this job's own points went up —
// see the file header for why this no longer needs to be suppressed on
// later jobs) then the evolution/hatch/wave-off sequence (if this job's
// own tama identity changed).
async function runSpriteJob(oldSnapshot, newSnapshot, tamaChanged, ptsDelta, setEvo) {
  if (ptsDelta > 0) {
    await runCoinRain(oldSnapshot, ptsDelta, setEvo);
  }
  if (tamaChanged) {
    // adult -> a fresh egg (the one path that ever lands back on 'egg'
    // from something other than an egg) gets its own wave/walk-off
    // sequence instead of the generic cycle/shake/flash one — see the
    // file header.
    const sequence = newSnapshot.stage === 'egg' && oldSnapshot.stage !== 'egg'
      ? runNewCycleSequence(oldSnapshot, newSnapshot, setEvo)
      : runEvolution(oldSnapshot, newSnapshot, setEvo);
    await sequence;
  }
}

// One drop per point gotchiPts went up by in THIS job (capped at
// RAIN_MAX_DROPS), each falling independently — playAddPoint() firing the
// moment a drop starts, so a big step reads as a rapid-fire shower of
// successive coin sounds rather than one lump-sum beep. A single rAF loop
// drives every drop's fall at once (each drop's own progress computed
// from how long ago IT spawned, not a shared clock) rather than awaiting
// one drop before starting the next — that overlap is the whole "rain"
// effect. Same manual-per-frame-value approach as the shake/wobble beats
// below (see their own comments for why: already smooth frame by frame,
// a CSS transition would just add lag on top).
async function runCoinRain(oldTama, delta, setEvo) {
  const dropCount = Math.min(delta, RAIN_MAX_DROPS);
  // Each drop's horizontal jitter and spawn offset are fixed up front so
  // they don't change frame to frame — only x is randomized (not y/timing),
  // giving a scattered-but-still-orderly rain instead of a single column.
  const dropPlan = Array.from({ length: dropCount }, (_, i) => ({
    id: i,
    x: (Math.random() - 0.5) * RAIN_SPREAD_PX,
    spawnAt: i * RAIN_SPAWN_INTERVAL_MS,
  }));
  const soundPlayed = new Set();
  const totalMs = (dropCount - 1) * RAIN_SPAWN_INTERVAL_MS + RAIN_FALL_MS;

  await new Promise((resolve) => {
    const start = performance.now();
    function frame(ts) {
      const elapsed = ts - start;

      const drops = [];
      for (const d of dropPlan) {
        if (elapsed < d.spawnAt) continue; // not falling yet
        if (!soundPlayed.has(d.id)) {
          playAddPoint();
          soundPlayed.add(d.id);
        }
        const t = (elapsed - d.spawnAt) / RAIN_FALL_MS;
        if (t >= 1) continue; // finished falling
        const y = -10 + t * 55; // starts just above the sprite, falls past its bottom
        const opacity = t < 0.12 ? t / 0.12 : t > 0.8 ? Math.max(0, (1 - t) / 0.2) : 1; // quick fade in, hold, fade out near the ground
        drops.push({ id: d.id, x: d.x, y, opacity });
      }
      setEvo({ phase: 'coinRain', oldTama, newTama: oldTama, drops });

      if (elapsed >= totalMs) {
        resolve();
        return;
      }
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  });
}

// Runs the ported triggerEvolve() choreography, pushing each beat into
// setEvo as it happens (the caller renders off that state). oldTama/
// newTama are this job's own before/after snapshots — the cycle/shake/
// hatch beats show oldTama (the pet transforming, not the result); the
// flashHold/flashOut/celebrate beats show newTama, NOT live props, since
// live props may already reflect a LATER queued job's result while this
// one is still playing.
async function runEvolution(oldTama, newTama, setEvo) {
  if (oldTama.stage === 'egg') {
    // Suspense beat before cracking starts: the resting egg (raw frame 0,
    // not part of egg_hatch's own [2,3,4] body array) wobbles side to
    // side — same shape as IslandView's own lead-in wobble.
    await new Promise((resolve) => {
      const start = performance.now();
      function frame(ts) {
        const elapsed = ts - start;
        if (elapsed >= EVO_HATCH_WOBBLE_MS) {
          resolve();
          return;
        }
        const shakeX = Math.sin((elapsed / 90) * Math.PI * 2) * 3;
        setEvo({ phase: 'hatchWobble', oldTama, newTama, shakeX });
        requestAnimationFrame(frame);
      }
      requestAnimationFrame(frame);
    });

    // Play the real hatch crack/burst frames (egg_hatch — see
    // animationStates.json) instead of the idle/happy cycle an egg has no
    // face for. Same per-frame timing IslandView uses for its own
    // one-shot hatch playback.
    for (let i = 0; i < EGG_HATCH.body.length; i++) {
      setEvo({ phase: 'hatch', oldTama, newTama, hatchFrameIdx: i });
      await sleep(EVO_HATCH_FRAME_MS);
    }
  } else {
    for (let i = 0; i < EVO_CYCLE_STEPS; i++) {
      setEvo({ phase: 'cycle', oldTama, newTama, cycleIdx: i });
      await sleep(EVO_CYCLE_STEP_MS);
    }

    await new Promise((resolve) => {
      const start = performance.now();
      function frame(ts) {
        const elapsed = ts - start;
        if (elapsed >= EVO_SHAKE_MS) {
          resolve();
          return;
        }
        // Same sine shape as the original's shake, scaled down (*3 vs *4)
        // for this tile's smaller size.
        const shakeX = Math.sin((elapsed / 60) * Math.PI * 2) * 3;
        setEvo({ phase: 'shake', oldTama, newTama, shakeX });
        requestAnimationFrame(frame);
      }
      requestAnimationFrame(frame);
    });
  }

  setEvo({ phase: 'flashIn', oldTama, newTama });
  await sleep(EVO_FLASH_IN_MS);

  // Hold at full white for a beat — the suspenseful pause right before the
  // reveal. The new pet is already what's rendered underneath from here on
  // (see evoSpriteFor), just fully hidden until flashOut fades the white
  // back down.
  setEvo({ phase: 'flashHold', oldTama, newTama });
  await sleep(EVO_FLASH_HOLD_MS);

  setEvo({ phase: 'flashOut', oldTama, newTama });
  await sleep(EVO_FLASH_OUT_MS);

  setEvo({ phase: 'celebrate', oldTama, newTama });
  await sleep(EVO_CELEBRATE_MS);
}

// adult -> new egg: no flash, no transformation-in-place — the finished
// adult waves, walks off the tile, and once it's gone the new egg just
// appears. See the file header for why this is separate from
// runEvolution. oldTama is the completed adult (still has a real tamaId,
// unlike egg->baby's oldTama); newTama is always a fresh egg here.
async function runNewCycleSequence(oldTama, newTama, setEvo) {
  setEvo({ phase: 'wave', oldTama, newTama });
  await sleep(EVO_WAVE_MS);

  await new Promise((resolve) => {
    const start = performance.now();
    function frame(ts) {
      const elapsed = ts - start;
      if (elapsed >= EVO_WALKOFF_MS) {
        resolve();
        return;
      }
      const walkX = (elapsed / EVO_WALKOFF_MS) * EVO_WALKOFF_DISTANCE_PX;
      const walkStep = Math.floor(elapsed / EVO_WALK_STEP_MS);
      setEvo({ phase: 'walkoff', oldTama, newTama, walkX, walkStep });
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  });

  // Fully off-tile now (clipped by the tile's own overflow:hidden) — a
  // beat of nothing before the new egg shows up.
  setEvo({ phase: 'gone', oldTama, newTama });
  await sleep(EVO_GONE_MS);

  setEvo({ phase: 'eggAppear', oldTama, newTama });
  await sleep(EVO_EGG_APPEAR_MS);
}

// Resolves an in-progress evolution's phase into what TamaComposite should
// render. cycle/shake/hatchWobble/hatch/flashIn/wave/walkoff still show
// the OLD pet (idle/happy alternating for cycle, a static idle pose while
// shaking, the resting egg sliding side to side during hatchWobble, the
// live egg_hatch frame while hatching, a happy pose while waving, walking
// frames while sliding off); flashHold/flashOut/celebrate/eggAppear show
// the NEW one — this job's own newTama (see the file header for why not
// live props); 'gone' is hidden entirely.
function evoSpriteFor(evo) {
  const { phase, oldTama, newTama, cycleIdx = 0, shakeX = 0, hatchFrameIdx = 0, walkX = 0, walkStep = 0 } = evo;
  const showingOld = phase === 'cycle' || phase === 'shake' || phase === 'hatch' || phase === 'flashIn';

  if (phase === 'coinRain') {
    // `rainDrops` tells the tile which falling coins to render on top (see
    // coinDropStyle) — already-positioned {id,x,y,opacity} objects,
    // nothing left to compute in the render itself.
    const base = oldTama.stage === 'egg'
      ? { tamaId: 'egg', frames: { body: 0, eyes: 0, mouth: 0 }, mirrored: false, faceOffset: undefined }
      : { tamaId: oldTama.tamaId, frames: { body: IDLE.body[0], eyes: IDLE.eyes[0], mouth: IDLE.mouth[0] }, mirrored: false, faceOffset: { x: 0, y: 0 } };
    return { ...base, shakeX: 0, walkX: 0, rainDrops: evo.drops ?? [] };
  }
  if (phase === 'hatchWobble') {
    return { tamaId: 'egg', frames: { body: 0, eyes: 0, mouth: 0 }, mirrored: false, faceOffset: undefined, shakeX, walkX: 0 };
  }
  if (phase === 'hatch') {
    return { tamaId: 'egg', frames: { body: EGG_HATCH.body[hatchFrameIdx], eyes: 0, mouth: 0 }, mirrored: false, faceOffset: undefined, shakeX: 0, walkX: 0 };
  }
  if (phase === 'wave') {
    return {
      tamaId: oldTama.tamaId,
      frames: { body: HAPPY.body[0], eyes: HAPPY.eyes[0], mouth: HAPPY.mouth[0] },
      mirrored: false,
      faceOffset: { x: 0, y: 0 },
      shakeX: 0,
      walkX: 0,
    };
  }
  if (phase === 'walkoff') {
    const idx = walkStep % WALK.body.length;
    return {
      tamaId: oldTama.tamaId,
      frames: { body: WALK.body[idx], eyes: WALK.eyes[idx % WALK.eyes.length], mouth: WALK.mouth[idx % WALK.mouth.length] },
      mirrored: true, // faces right, the direction it's sliding — TamaComposite/resolveAnimState already account for mirroring flipping faceOffsetX's visual direction, no manual sign flip needed (same pattern IslandView's roamers use)
      faceOffset: { x: WALK.faceOffsetX[idx % WALK.faceOffsetX.length], y: WALK.faceOffsetY[idx % WALK.faceOffsetY.length] },
      shakeX: 0,
      walkX,
    };
  }
  if (phase === 'gone') {
    return { hidden: true, shakeX: 0, walkX: 0 };
  }
  if (phase === 'eggAppear') {
    return { tamaId: 'egg', frames: { body: 0, eyes: 0, mouth: 0 }, mirrored: false, faceOffset: undefined, shakeX: 0, walkX: 0 };
  }
  if (showingOld && oldTama.stage === 'egg') {
    // flashIn right after an egg->baby hatch — hold on egg_hatch's final
    // (burst) frame instead of snapping back to a plain egg.
    return { tamaId: 'egg', frames: { body: EGG_HATCH.body.at(-1), eyes: 0, mouth: 0 }, mirrored: false, faceOffset: undefined, shakeX: 0 };
  }
  if (showingOld) {
    const pose = phase === 'cycle' ? (cycleIdx % 2 === 0 ? IDLE : HAPPY) : IDLE;
    return {
      tamaId: oldTama.tamaId,
      frames: { body: pose.body[0], eyes: pose.eyes[0], mouth: pose.mouth[0] },
      mirrored: false,
      faceOffset: { x: 0, y: 0 },
      shakeX: phase === 'shake' ? shakeX : 0,
    };
  }

  // flashHold / flashOut / celebrate — the new pet, from this job's own
  // newTama.
  if (newTama.stage === 'egg') {
    return { tamaId: 'egg', frames: { body: 0, eyes: 0, mouth: 0 }, mirrored: false, faceOffset: undefined, shakeX: 0 };
  }
  const pose = phase === 'celebrate' ? HAPPY : IDLE;
  return {
    tamaId: newTama.tamaId,
    frames: { body: pose.body[0], eyes: pose.eyes[0], mouth: pose.mouth[0] },
    mirrored: false,
    faceOffset: { x: 0, y: 0 },
    shakeX: 0,
  };
}

function EmptyTile() {
  return <div style={{ ...tileStyle, border: '1px dashed #2e2e4e', background: 'transparent' }} />;
}

const tileStyle = {
  // Not used by anything currently rendered here — kept because it's
  // exactly what TileOverlay.jsx's inset:0 needs to cover the whole card
  // again if the Overlays Customization category (disabled/removed from
  // the shop for now, per request — see TamadexToast.jsx) comes back.
  position: 'relative',
  aspectRatio: '1 / 1',
  backgroundColor: FRAME_FALLBACK_COLOR, // fallback beneath the image/scrim (StudentTile) or plain background (EmptyTile) — see tileAppearance.js
  border: '1px solid #2e2e4e',
  borderRadius: 6,
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  // flex-start, not center — name/pts anchor to the very top (topBarStyle)
  // and the sprite is pushed down from there via its own marginTop, not
  // centered as a group with everything else (see the request that moved
  // name/pts to the top and shifted the tama down).
  justifyContent: 'flex-start',
  gap: 4,
  padding: 6,
  boxSizing: 'border-box',
  overflow: 'hidden',
  fontFamily: 'ui-monospace, monospace',
};

// Name (left) + pts (right), anchored to the very top of the tile — see
// tileStyle's justifyContent:'flex-start' and the sprite wrapper's own
// marginTop below it.
const topBarStyle = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  width: '100%',
  gap: 4,
};

const nameStyle = {
  fontSize: 10,
  color: '#e0e0f0',
  textAlign: 'left',
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  // flex:1 (not maxWidth:'100%') + minWidth:0 — this now shares
  // topBarStyle's row with ptsStyle instead of being the row's only
  // child, so it needs to shrink to make room for pts rather than
  // claiming the full row width itself (minWidth:0 is what lets a flex
  // item's text-overflow ellipsis actually kick in instead of just
  // overflowing the row).
  flex: 1,
  minWidth: 0,
  textShadow: '0 1px 2px rgba(0, 0, 0, 0.8)',
};

const meterTrackStyle = {
  width: '85%',
  height: 5,
  background: '#1a1a2e',
  border: '1px solid #2e2e4e',
  borderRadius: 3,
  overflow: 'hidden',
};

const completeStyle = {
  fontSize: 8,
  lineHeight: '7px',
  color: '#ffe066',
  textShadow: '0 1px 2px rgba(0, 0, 0, 0.8)',
};

const meterFillStyle = {
  height: '100%',
  background: '#4ef0d8',
  // Was 0.2s — imperceptible at that speed, just snapped to the new width.
  // Slowed way down so the meter visibly GROWS toward the next stage
  // instead of instantly appearing there, including across a multi-stage
  // distribute's per-step writes (each write's width jump gets its own
  // gradual fill, one after another).
  transition: 'width 1.2s ease-out',
};

const ptsStyle = {
  fontSize: 8,
  color: '#ffe066', // matches the teacher dashboard's ★-prefixed currency styling (Award button, tamadex star)
  textShadow: '0 1px 2px rgba(0, 0, 0, 0.8)',
  display: 'flex',
  alignItems: 'center',
  gap: 3,
  flexShrink: 0, // holds its own width in topBarStyle's row regardless of how much nameStyle gets squeezed
};

const coinIconStyle = {
  width: 10,
  height: 10,
  imageRendering: 'pixelated',
};

// The evolution sequence's white flash — a second copy of whatever
// TamaComposite is showing, filtered to a white silhouette (brightness(0)
// turns every opaque pixel black while leaving alpha untouched — same
// trick TamadexToast uses for its uncollected entries — then invert(1)
// flips that black to white) and cross-faded via opacity. Shaped exactly
// to the sprite's own transparency, not a hard-edged box. inset:0 against
// the sprite's own wrapper (position:relative) keeps it pixel-aligned
// regardless of tile scale or the shake offset it inherits from its
// parent.
const flashMaskStyle = {
  position: 'absolute',
  inset: 0,
  pointerEvents: 'none',
  filter: 'brightness(0) invert(1)',
};

// One coin-rain drop — see runCoinRain. `left` is overridden per-drop
// (horizontal jitter); top/transform give it a starting point just above
// the sprite that the per-frame translateY then falls away from.
// opacity/transform driven directly per-rAF-frame by that function (not a
// CSS transition — same reasoning as shakeX/walkX above: it's already
// being driven smoothly frame by frame, a transition would just add lag
// on top).
const coinDropStyle = {
  position: 'absolute',
  top: '15%',
  width: 12,
  height: 12,
  imageRendering: 'pixelated',
  pointerEvents: 'none',
};
