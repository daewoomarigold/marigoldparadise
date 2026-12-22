// Popup shown when a student's tile is clicked — a small sidebar of tabs
// (Tamadex / Gotchi Shop / My Bag) next to whichever one's content is
// active.
//
// Tamadex tab: a numbered grid of all 48 regular adults, plus a small row
// of the early-stage forms (the 1 baby + 3 toddlers — see growth.js's
// allBabiesAndToddlers) above it and a row of the 3 biome secrets (see
// allSecrets) below it — kept out of the numbered grid since that was
// asked for as "a numerical list of all adult tamas". All sections gate the
// same way: collected adults (growth.tamadex) / reached early stages
// (growth.js's visitedEarlyStageIds) show in normal color; anything not
// yet reached shows the same sprite silhouetted black via a CSS filter,
// so the shape/name is visible as a "not yet found" placeholder rather
// than a blank slot — a toddler a student hasn't actually grown into yet
// can't be picked just because every student could technically reach it
// eventually.
//
// Clicking a reached early stage OR a collected adult sets it as the
// student's display tama (the one shown roaming on the island field — see
// growth.js's resolveDisplayTama). The current display tama is highlighted
// yellow with a sweeping sheen (sheen.css — the same mark equipped items,
// frames and backgrounds get elsewhere in this file), in whichever section
// it's actually in. Anything not
// yet reached/collected isn't clickable — nothing to display.
//
// Gotchi Shop tab: its own secondary tab row — Accessories (see
// ShopTab/ACCESSORIES in accessories.js) and Customization. Customization
// itself (CustomizationTab) has two catalogs stacked on one page, not a
// further tab switch between them: "Frames" (FRAME_COLORS in
// frameColors.js — solid-color borders for the roster tile showing a
// student's growing tama, StudentGrid.jsx's tileStyle) and "Backgrounds"
// (BACKGROUNDS in backgrounds.js — full scene images that REPLACE the
// tile's default grass art outright, grouped into its own category
// subheadings since it's a much bigger catalog than Frames). Buying
// spends gotchiPts either way, and everything goes into the student's bag
// unequipped (see useClassroomStore.js's buyAccessory/buyFrameColor/
// buyBackground). The shop only sells: a bought item gets a red BOUGHT
// stamp (BoughtStamp) and isn't tappable, and nothing here shows what's
// equipped — equipping, and the sheen that marks it, live in My Bag.
//
// (There used to be a third Customization subcategory here, "Overlays" —
// small looping effects animated over the tile via TileOverlay.jsx, see
// overlays.js. Disabled/removed from this UI for now per request — the
// catalog/component/CSS/sprite assets and the student row's own
// owned_overlays/equipped_overlay columns are all still intact, just
// unwired, so turning it back on later is a quick re-wire rather than a
// rebuild. Search this file's git history for `onBuyOverlay` to find
// everything that touched it.)
//
// My Bag tab: a grid of owned accessories, then owned frame colors and
// backgrounds ("Customizations" — see frameColors.js/backgrounds.js)
// below it, all next to a single drag-anywhere frame (DragFrame) showing
// the student's own field tama. On open the frame already shows
// whatever's currently equipped (up to 3 accessories AND a frame color AND
// a background, independently — none are mutually exclusive), so the
// student's current look is visible straight away without tapping
// anything. Picking an unworn accessory equips it straight away, centered
// on the tama (spriteData.js's centeredAccessoryPos), alongside
// whatever's already worn (TamaComposite's `accessories` prop) — so a
// student can put on several first and arrange them after. Saving to the
// worn list (useClassroomStore.js's setEquippedAccessories) is what
// actually makes it show up on the island field. With every slot full, an
// unworn pick is just a preview until something comes off. Picking (or
// dragging) a worn one selects it to move. A row of slot boxes under the
// frame (WornSlots) shows what's in each of the 3 slots — tap one to
// select it, or its ✕ to take it off. No save buttons: a worn item's
// dragged spot saves on its own when it's dropped, and again (if still
// unsaved) when the student moves on — picks or grabs another item, or
// leaves the tab / closes the popup. Frame colors/
// backgrounds have no position to choose, so tapping an owned one just
// equips/unequips it immediately: a frame color draws as a border AROUND
// the frame's red bounding box (see DragFrame's `frameColor` prop) — the
// same treatment StudentGrid.jsx's real tile gets — and a background
// replaces the frame's own backdrop image (DragFrame's `backgroundId`
// prop, same tileBgStyleFor the real tile uses). Up to
// MAX_EQUIPPED_ACCESSORIES accessories at once (students asked to stack
// several); still only one frame color and one background.

import { useEffect, useRef, useState } from 'react';
import './sheen.css';
import { allAdults, allBabiesAndToddlers, allSecrets, isCollectionComplete, findTamaName, resolveDisplayTama, visitedEarlyStageIds } from '../game/growth.js';
import { ACCESSORIES, ACCESSORY_PRICE, MAX_EQUIPPED_ACCESSORIES, accessorySpriteFile, findAccessory } from '../game/accessories.js';
import { FRAME_COLORS, FRAME_COLOR_PRICE, findFrameColor } from '../game/frameColors.js';
import { BACKGROUNDS, BACKGROUND_CATEGORIES, BACKGROUND_PRICE, backgroundImageUrl, findBackground } from '../game/backgrounds.js';
import { TamaComposite } from '../game/spriteCompositor.jsx';
import { centeredAccessoryPos, spriteUrl } from '../game/spriteData.js';
import { FRAME_FALLBACK_COLOR, tileBgStyleFor } from './tileAppearance.js';

const CELL_SCALE = 1.5; // mini sprites are 32x32 native
// My Bag's positioning frame — base sprites are 64x64 native. Was 4 (a
// 256px tama); brought down a notch so the whole frame (see
// EDITOR_FRAME_SIZE below) comfortably fits alongside the items column
// without the card needing to be wide enough to clip on a smaller/narrower
// browser window — see the request that added this shrink.
const EDITOR_SCALE = 3.5;
const EDITOR_CHAR_SIZE = 64 * EDITOR_SCALE; // 224 — the tama's own rendered bounding box
// The drag frame itself is bigger than the tama's bounding box — extra
// room (split evenly on all sides) to drag an accessory past the tama's
// own edges, e.g. a hat sitting above the head, per the request that
// added this. The red rectangle drawn at EDITOR_CHAR_SIZE (see DragFrame)
// marks where that original bounding box actually is within the bigger
// frame.
const EDITOR_FRAME_SIZE = Math.round(EDITOR_CHAR_SIZE * 1.3);
const EDITOR_FRAME_PADDING = (EDITOR_FRAME_SIZE - EDITOR_CHAR_SIZE) / 2;

const TABS = [
  { id: 'tamadex', label: 'Tamadex' },
  { id: 'shop', label: 'Gotchi Shop' },
  { id: 'bag', label: 'My Bag' },
];

export default function TamadexToast({
  student,
  onSelectDisplay,
  onBuyAccessory,
  onSetEquippedAccessories,
  onSetNickname,
  onBuyFrameColor,
  onSetEquippedFrameColor,
  onBuyBackground,
  onSetEquippedBackground,
  onClose,
}) {
  const [activeTab, setActiveTab] = useState('tamadex');

  return (
    <div style={backdropStyle} onClick={onClose}>
      <div style={cardStyle} onClick={(e) => e.stopPropagation()}>
        <div style={headerStyle}>
          <div style={titleStyle}>{student.name}&rsquo;s Options</div>
          <div style={coinBalanceStyle}>★ {student.gotchiPts}</div>
          <button style={closeBtnStyle} onClick={onClose}>
            ✕
          </button>
        </div>
        <div style={bodyStyle}>
          <div style={sidebarStyle}>
            {TABS.map((tab) => (
              <button
                key={tab.id}
                style={{ ...tabBtnStyle, ...(activeTab === tab.id ? tabBtnActiveStyle : null) }}
                onClick={() => setActiveTab(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <div style={contentStyle}>
            {activeTab === 'tamadex' && <TamadexTab student={student} onSelectDisplay={onSelectDisplay} />}
            {activeTab === 'shop' && (
              <ShopTab student={student} onBuyAccessory={onBuyAccessory} onBuyFrameColor={onBuyFrameColor} onBuyBackground={onBuyBackground} />
            )}
            {activeTab === 'bag' && (
              <MyBagTab
                student={student}
                onSetEquippedAccessories={onSetEquippedAccessories}
                onSetNickname={onSetNickname}
                onSetEquippedFrameColor={onSetEquippedFrameColor}
                onSetEquippedBackground={onSetEquippedBackground}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function ComingSoon({ label }) {
  return <div style={comingSoonStyle}>🚧 {label} — coming soon.</div>;
}

// A frame color's preview — a hollow ring rather than a solid square, so
// it reads as "this becomes a BORDER around the tile" rather than a flat
// fill (see StudentGrid.jsx's tileStyle, what this actually colors).
// Thickness scales with size so it still reads clearly at the confirm
// dialog's bigger preview, not just the shop grid's small cells.
function FrameSwatch({ color, size = 32 }) {
  const thickness = Math.round(size * 0.22);
  return (
    <div
      style={{
        width: size,
        height: size,
        boxSizing: 'border-box',
        borderRadius: 6,
        border: `${thickness}px solid ${color}`,
        background: FRAME_FALLBACK_COLOR, // matches the real tile's own background fallback (StudentGrid.jsx's tileStyle) — see tileAppearance.js
      }}
    />
  );
}

// A background's preview — a small cropped thumbnail of the actual scene
// (unlike FrameSwatch, which is a plain color, these ARE real art — see
// backgrounds.js), object-fit: cover so it fills a square cell/preview
// regardless of size.
function BackgroundSwatch({ id, size = 32 }) {
  return (
    <img
      src={backgroundImageUrl(id)}
      alt=""
      style={{ width: size, height: size, borderRadius: 6, objectFit: 'cover', imageRendering: 'pixelated' }}
    />
  );
}

function TamadexTab({ student, onSelectDisplay }) {
  const earlyStages = allBabiesAndToddlers();
  const adults = allAdults();
  const collected = new Set(student.growth.tamadex);
  const visitedEarly = visitedEarlyStageIds(student);
  const collectedCount = adults.filter((a) => collected.has(a.tamaId)).length;
  const secrets = allSecrets();
  const secretCount = secrets.filter((t) => collected.has(t.tamaId)).length;
  const currentDisplayTamaId = resolveDisplayTama(student).tamaId;

  return (
    <div>
      <div style={countStyle}>
        {collectedCount}/{adults.length} adults · {secretCount}/{secrets.length} secrets collected
      </div>
      {isCollectionComplete(student.growth) && (
        <div style={completeBannerStyle}>
          <div style={{ fontSize: 13, marginBottom: 2 }}>★ Collection complete! ★</div>
          <div style={{ fontSize: 10, color: '#c8c8e0' }}>Every tama found. Tap any one below to show it on the island.</div>
        </div>
      )}
      <div style={sectionLabelStyle}>Baby &amp; toddler forms</div>
      <div style={{ ...gridStyle, marginBottom: 14 }}>
        {earlyStages.map((t) => {
          const got = visitedEarly.has(t.tamaId);
          const isDisplayed = got && t.tamaId === currentDisplayTamaId;
          return (
            <div
              key={t.tamaId}
              className={isDisplayed ? 'tile-sheen' : undefined}
              role={got ? 'button' : undefined}
              style={{
                ...cellStyle,
                ...(isDisplayed ? cellSheenStyle : null),
                cursor: got ? 'pointer' : 'default',
              }}
              title={got ? t.name : '???'}
              onClick={got ? () => onSelectDisplay(t.tamaId) : undefined}
            >
              <div style={{ filter: got ? 'none' : 'brightness(0)', opacity: got ? 1 : 0.6 }}>
                <TamaComposite tamaId={t.tamaId} variant="mini" frames={{ body: 0, eyes: 0, mouth: 0 }} scale={CELL_SCALE} />
              </div>
            </div>
          );
        })}
      </div>
      <div style={sectionLabelStyle}>Adults</div>
      <div style={gridStyle}>
        {adults.map((a, i) => {
          const got = collected.has(a.tamaId);
          const isDisplayed = got && a.tamaId === currentDisplayTamaId;
          return (
            <div
              key={a.tamaId}
              className={isDisplayed ? 'tile-sheen' : undefined}
              role={got ? 'button' : undefined}
              style={{
                ...cellStyle,
                ...(isDisplayed ? cellSheenStyle : null),
                cursor: got ? 'pointer' : 'default',
              }}
              title={got ? findTamaName(a.tamaId) : '???'}
              onClick={got ? () => onSelectDisplay(a.tamaId) : undefined}
            >
              <div style={numStyle}>
                {i + 1}
              </div>
              <div style={{ filter: got ? 'none' : 'brightness(0)', opacity: got ? 1 : 0.6 }}>
                <TamaComposite tamaId={a.tamaId} variant="mini" frames={{ body: 0, eyes: 0, mouth: 0 }} scale={CELL_SCALE} />
              </div>
            </div>
          );
        })}
      </div>
      <div style={{ ...sectionLabelStyle, marginTop: 14 }}>Secret characters</div>
      <div style={gridStyle}>
        {secrets.map((t) => {
          const got = collected.has(t.tamaId);
          const isDisplayed = got && t.tamaId === currentDisplayTamaId;
          return (
            <div
              key={t.tamaId}
              className={isDisplayed ? 'tile-sheen' : undefined}
              role={got ? 'button' : undefined}
              style={{
                ...cellStyle,
                ...(isDisplayed ? cellSheenStyle : null),
                cursor: got ? 'pointer' : 'default',
              }}
              title={got ? t.name : '???'}
              onClick={got ? () => onSelectDisplay(t.tamaId) : undefined}
            >
              <div style={{ filter: got ? 'none' : 'brightness(0)', opacity: got ? 1 : 0.6 }}>
                <TamaComposite tamaId={t.tamaId} variant="mini" frames={{ body: 0, eyes: 0, mouth: 0 }} scale={CELL_SCALE} />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

const SHOP_CATEGORIES = [
  { id: 'accessories', label: 'Accessories' },
  { id: 'customization', label: 'Customization' },
];

function ShopTab({ student, onBuyAccessory, onBuyFrameColor, onBuyBackground }) {
  const [category, setCategory] = useState('accessories');
  // The accessory id awaiting a Yes/No confirmation, or null — a click on
  // a buyable cell opens this instead of purchasing immediately.
  // CustomizationTab owns the equivalent state for its own items (frame
  // colors, etc.) separately, since it's a self-contained sub-panel.
  const [confirmAccessoryId, setConfirmAccessoryId] = useState(null);
  const owned = new Set(student.bag);
  const confirmAccessory = confirmAccessoryId != null ? findAccessory(confirmAccessoryId) : null;

  return (
    <div>
      <div style={subTabRowStyle}>
        {SHOP_CATEGORIES.map((c) => (
          <button
            key={c.id}
            style={{ ...subTabBtnStyle, ...(category === c.id ? subTabBtnActiveStyle : null) }}
            onClick={() => setCategory(c.id)}
          >
            {c.label}
          </button>
        ))}
      </div>
      {category === 'accessories' ? (
        <div style={gridStyle}>
          {ACCESSORIES.map((item) => {
            const got = owned.has(item.id);
            const canAfford = student.gotchiPts >= ACCESSORY_PRICE;
            return (
              <div
                key={item.id}
                role={!got ? 'button' : undefined}
                style={{
                  ...cellStyle,
                  ...(got ? boughtCellStyle : null),
                  cursor: got || !canAfford ? 'default' : 'pointer',
                  opacity: !got && !canAfford ? 0.5 : 1,
                }}
                title={got ? `${item.name} (bought — it's in My Bag)` : `${item.name} — ★${ACCESSORY_PRICE}`}
                onClick={!got && canAfford ? () => setConfirmAccessoryId(item.id) : undefined}
              >
                <img src={spriteUrl(accessorySpriteFile(item.id))} alt="" style={{ ...itemIconStyle, ...(got ? boughtContentStyle : null) }} />
                <div style={priceStyle}>{got ? 'In My Bag' : `★${ACCESSORY_PRICE}`}</div>
                {got && <BoughtStamp />}
              </div>
            );
          })}
        </div>
      ) : (
        <CustomizationTab student={student} onBuyFrameColor={onBuyFrameColor} onBuyBackground={onBuyBackground} />
      )}
      {confirmAccessory && (
        <BuyConfirmDialog
          name={confirmAccessory.name}
          price={ACCESSORY_PRICE}
          balance={student.gotchiPts}
          preview={<img src={spriteUrl(accessorySpriteFile(confirmAccessory.id))} alt="" style={{ ...itemIconStyle, width: 48, height: 48 }} />}
          onConfirm={() => {
            onBuyAccessory(confirmAccessory.id, ACCESSORY_PRICE);
            setConfirmAccessoryId(null);
          }}
          onCancel={() => setConfirmAccessoryId(null)}
        />
      )}
    </div>
  );
}

// Customization's two catalogs — "Frames" (colored tile borders, see
// frameColors.js) and "Backgrounds" (full scene images, see
// backgrounds.js) — stacked on one page rather than a further sub-tab
// switch between them, per the request that added this structure.
// Self-contained: owns its own confirm-dialog state rather than sharing
// ShopTab's, since each subcategory here is its own little catalog/flow.
// (A third catalog, "Overlays," used to sit between these two — disabled/
// removed from this UI for now per request. See this file's header
// comment.)
// Red "BOUGHT" rubber stamp over a shop tile the student already owns —
// tilted, double-bordered, like a SOLD stamp on a price tag. Decorative
// only (pointer-events: none). `large` for the bigger background tiles.
function BoughtStamp({ large = false }) {
  return (
    <div style={boughtStampWrapStyle}>
      <div style={{ ...boughtStampStyle, ...(large ? boughtStampLargeStyle : null) }}>BOUGHT</div>
    </div>
  );
}

const boughtStampWrapStyle = {
  position: 'absolute',
  inset: 0,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  pointerEvents: 'none',
};

const boughtStampStyle = {
  transform: 'rotate(-15deg)',
  color: '#ff4d4d',
  border: '3px double #ff4d4d',
  borderRadius: 4,
  padding: '1px 4px',
  fontSize: 9,
  fontWeight: 'bold',
  letterSpacing: 1,
  background: 'rgba(26, 26, 46, 0.55)',
  textShadow: '0 1px 1px rgba(0, 0, 0, 0.6)',
  whiteSpace: 'nowrap',
};

const boughtStampLargeStyle = {
  fontSize: 14,
  padding: '2px 8px',
  letterSpacing: 2,
};

function CustomizationTab({ student, onBuyFrameColor, onBuyBackground }) {
  const [confirmColorId, setConfirmColorId] = useState(null);
  const [confirmBackgroundId, setConfirmBackgroundId] = useState(null);
  const ownedColors = new Set(student.ownedFrameColors);
  const ownedBackgrounds = new Set(student.ownedBackgrounds);
  const confirmColor = confirmColorId != null ? findFrameColor(confirmColorId) : null;
  const confirmBackground = confirmBackgroundId != null ? findBackground(confirmBackgroundId) : null;

  return (
    <div>
      {/* Frames and Backgrounds both on one page (no sub-tab switch
          between them, per request) — same stacked-sections layout My
          Bag's own "Customizations" area already uses for the same two
          catalogs. */}
      <div style={sectionLabelStyle}>Frames</div>
      <div style={{ ...gridStyle, marginBottom: 16 }}>
        {FRAME_COLORS.map((c) => {
          const got = ownedColors.has(c.id);
          const canAfford = student.gotchiPts >= FRAME_COLOR_PRICE;
          return (
            <div
              key={c.id}
              role={!got && canAfford ? 'button' : undefined}
              style={{
                ...cellStyle,
                ...(got ? boughtCellStyle : null),
                cursor: !got && canAfford ? 'pointer' : 'default',
                opacity: !got && !canAfford ? 0.5 : 1,
              }}
              title={got ? `${c.name} (bought — it's in My Bag)` : `${c.name} — ★${FRAME_COLOR_PRICE}`}
              onClick={!got && canAfford ? () => setConfirmColorId(c.id) : undefined}
            >
              <div style={got ? boughtContentStyle : undefined}>
                <FrameSwatch color={c.color} />
              </div>
              <div style={priceStyle}>{got ? 'In My Bag' : `★${FRAME_COLOR_PRICE}`}</div>
              {got && <BoughtStamp />}
            </div>
          );
        })}
      </div>
      {/* Customization's second subcategory — see backgrounds.js. Grouped
          into its own mini-subheadings (spooky/rooms/outdoor) rather than
          one flat 41-item grid like Frames gets — that's a small catalog,
          this one isn't. */}
      <div style={sectionLabelStyle}>Backgrounds</div>
      {BACKGROUND_CATEGORIES.map((cat) => (
        <div key={cat.id}>
          <div style={subSectionLabelStyle}>{cat.label}</div>
          <div style={{ ...backgroundGridStyle, marginBottom: 16 }}>
            {BACKGROUNDS.filter((b) => b.category === cat.id).map((b) => {
              const got = ownedBackgrounds.has(b.id);
              const canAfford = student.gotchiPts >= BACKGROUND_PRICE;
              return (
                <div
                  key={b.id}
                  role={!got && canAfford ? 'button' : undefined}
                  style={{
                    ...cellStyle,
                    ...(got ? boughtCellStyle : null),
                    cursor: !got && canAfford ? 'pointer' : 'default',
                    opacity: !got && !canAfford ? 0.5 : 1,
                  }}
                  title={got ? `${b.name} (bought — it's in My Bag)` : `${b.name} — ★${BACKGROUND_PRICE}`}
                  onClick={!got && canAfford ? () => setConfirmBackgroundId(b.id) : undefined}
                >
                  <div style={got ? boughtContentStyle : undefined}>
                    <BackgroundSwatch id={b.id} size={96} />
                  </div>
                  <div style={priceStyle}>{got ? 'In My Bag' : `★${BACKGROUND_PRICE}`}</div>
                  {got && <BoughtStamp large />}
                </div>
              );
            })}
          </div>
        </div>
      ))}
      {confirmColor && (
        <BuyConfirmDialog
          name={confirmColor.name}
          price={FRAME_COLOR_PRICE}
          balance={student.gotchiPts}
          preview={<FrameSwatch color={confirmColor.color} size={48} />}
          onConfirm={() => {
            onBuyFrameColor(confirmColor.id, FRAME_COLOR_PRICE);
            setConfirmColorId(null);
          }}
          onCancel={() => setConfirmColorId(null)}
        />
      )}
      {confirmBackground && (
        <BuyConfirmDialog
          name={confirmBackground.name}
          price={BACKGROUND_PRICE}
          balance={student.gotchiPts}
          preview={<BackgroundSwatch id={confirmBackground.id} size={96} />}
          onConfirm={() => {
            onBuyBackground(confirmBackground.id, BACKGROUND_PRICE);
            setConfirmBackgroundId(null);
          }}
          onCancel={() => setConfirmBackgroundId(null)}
        />
      )}
    </div>
  );
}

// A small Yes/No confirmation — fixed to the viewport, centered over
// everything (see confirmBackdropStyle), shared by both ShopTab and
// CustomizationTab (each owns its own confirm-id state and renders this
// with its own catalog's item). `preview` is whatever image/swatch
// represents the item — different catalogs render their own (an
// accessory sprite vs. a FrameSwatch), this dialog doesn't need to know
// which.
function BuyConfirmDialog({ name, price, balance, preview, onConfirm, onCancel }) {
  return (
    <div style={confirmBackdropStyle} onClick={onCancel}>
      <div style={confirmCardStyle} onClick={(e) => e.stopPropagation()}>
        {preview}
        <div style={confirmTextStyle}>
          Buy {name} for ★{price}?
        </div>
        <div style={balanceTableStyle}>
          <span>Current Balance:</span>
          <span style={balanceValueStyle}>★{balance}</span>
          <span>Balance After Purchase:</span>
          <span style={balanceValueStyle}>★{balance - price}</span>
        </div>
        <div style={editorActionsStyle}>
          <button style={primaryBtnStyle} onClick={onConfirm}>
            Yes
          </button>
          <button style={secondaryBtnStyle} onClick={onCancel}>
            No
          </button>
        </div>
      </div>
    </div>
  );
}

function MyBagTab({ student, onSetEquippedAccessories, onSetNickname, onSetEquippedFrameColor, onSetEquippedBackground }) {
  const equipped = student.equippedAccessories;
  // Nothing pre-selected on open (no item highlighted in the grid, no
  // Equip button), but the frame still shows everything worn right now,
  // at its saved spots, so the current look is visible without a tap.
  // Dragging a worn item in the frame selects it, same as tapping it in
  // the grid would.
  const [selectedId, setSelectedId] = useState(null);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const selectedWorn = equipped.find((a) => a.id === selectedId) ?? null;
  const slotsFull = equipped.length >= MAX_EQUIPPED_ACCESSORIES;

  // What the frame draws: every worn item, with the selected one at its
  // in-progress drag position — plus the selected item on top if it isn't
  // worn yet (only possible with every slot full — a preview only).
  const previewItems = equipped.map((a) => (a.id === selectedId ? { ...a, ...pos } : a));
  if (selectedId != null && !selectedWorn) previewItems.push({ id: selectedId, ...pos });

  // The worn list with the selected item's in-progress drag spot written
  // in — or `equipped` itself (same reference) when there's nothing unsaved.
  function withSelectedSpot() {
    if (!selectedWorn || (selectedWorn.x === pos.x && selectedWorn.y === pos.y)) return equipped;
    return equipped.map((a) => (a.id === selectedId ? { id: a.id, ...pos } : a));
  }

  // Auto-save: moving on from a worn item keeps wherever it was dragged.
  function saveUnsavedSpot() {
    const next = withSelectedSpot();
    if (next !== equipped) onSetEquippedAccessories(next);
  }

  // Leaving the tab or closing the popup unmounts this — save then too.
  // A ref so the cleanup sees the latest state, not the first render's.
  const saveUnsavedSpotRef = useRef(null);
  useEffect(() => {
    saveUnsavedSpotRef.current = saveUnsavedSpot;
  });
  useEffect(() => () => saveUnsavedSpotRef.current?.(), []);

  // From the item grid / slot boxes. An unworn item is equipped right away,
  // centered, if a slot is free. One write covers both that and the
  // previous selection's unsaved spot — two separate writes would race,
  // the second built from a list that doesn't have the first's change yet.
  function selectItem(id) {
    if (id === selectedId) return;
    const base = withSelectedSpot();
    const worn = base.find((a) => a.id === id);
    let next = base;
    let nextPos;
    if (worn) {
      nextPos = { x: worn.x, y: worn.y };
    } else {
      nextPos = centeredAccessoryPos(stage === 'egg' ? 'egg' : tamaId);
      if (base.length < MAX_EQUIPPED_ACCESSORIES) next = [...base, { id, ...nextPos }];
    }
    if (next !== equipped) onSetEquippedAccessories(next);
    setSelectedId(id);
    setPos(nextPos);
  }

  // From the frame: select whatever was grabbed, keeping it exactly where
  // it's drawn (its in-progress spot if it's already selected).
  function grabItem(item) {
    if (item.id === selectedId) return;
    saveUnsavedSpot();
    setSelectedId(item.id);
    setPos({ x: item.x, y: item.y });
  }

  // Keeps the selected item's unsaved spot when a DIFFERENT slot is removed.
  function unequip(id) {
    onSetEquippedAccessories(withSelectedSpot().filter((a) => a.id !== id));
    if (id === selectedId) setSelectedId(null);
  }

  // Frame colors/backgrounds have no position to fine-tune, so there's no
  // equivalent "pick then drag then Equip here" flow — tapping an owned
  // one just toggles it equipped immediately (same as Customization's own
  // shop panel), and the frame preview below updates to match right away.
  function toggleColor(id) {
    onSetEquippedFrameColor(student.equippedFrameColor === id ? null : id);
  }

  function toggleBackground(id) {
    onSetEquippedBackground(student.equippedBackground === id ? null : id);
  }

  const { stage, tamaId } = resolveDisplayTama(student);
  const selected = selectedId != null ? findAccessory(selectedId) : null;
  const equippedColor = student.equippedFrameColor ? findFrameColor(student.equippedFrameColor) : null;

  return (
    <div style={bagLayoutStyle}>
      <div style={bagItemsColumnStyle}>
        <div style={sectionLabelStyle}>Your items</div>
        {student.bag.length === 0 ? (
          <ComingSoon label="Nothing in the bag yet — visit the Gotchi Shop" />
        ) : (
          <div style={{ ...bagGridStyle, marginBottom: 16 }}>
            {student.bag.map((id) => {
              const item = findAccessory(id);
              if (!item) return null;
              const isEquipped = equipped.some((a) => a.id === id);
              const isSelected = selectedId === id;
              return (
                <div
                  key={id}
                  className={isEquipped ? 'tile-sheen' : undefined}
                  role="button"
                  style={{ ...cellStyle, ...(isEquipped ? cellSheenStyle : null), ...(isSelected ? cellSelectedStyle : null), cursor: 'pointer' }}
                  title={item.name}
                  onClick={() => selectItem(id)}
                >
                  <img src={spriteUrl(accessorySpriteFile(id))} alt="" style={itemIconStyle} />
                </div>
              );
            })}
          </div>
        )}
        <div style={sectionLabelStyle}>Customizations — Frames</div>
        {student.ownedFrameColors.length === 0 ? (
          <ComingSoon label="No frame colors yet — visit the Gotchi Shop" />
        ) : (
          <div style={{ ...bagGridStyle, marginBottom: 16 }}>
            {student.ownedFrameColors.map((id) => {
              const color = findFrameColor(id);
              if (!color) return null;
              const isEquipped = student.equippedFrameColor === id;
              return (
                <div
                  key={id}
                  className={isEquipped ? 'tile-sheen' : undefined}
                  role="button"
                  style={{ ...cellStyle, ...(isEquipped ? cellSheenStyle : null), cursor: 'pointer' }}
                  title={isEquipped ? `${color.name} (equipped — tap to unequip)` : color.name}
                  onClick={() => toggleColor(id)}
                >
                  <FrameSwatch color={color.color} />
                </div>
              );
            })}
          </div>
        )}
        <div style={sectionLabelStyle}>Customizations — Backgrounds</div>
        {student.ownedBackgrounds.length === 0 ? (
          <ComingSoon label="No backgrounds yet — visit the Gotchi Shop" />
        ) : (
          <div style={bagGridStyle}>
            {student.ownedBackgrounds.map((id) => {
              const bg = findBackground(id);
              if (!bg) return null;
              const isEquipped = student.equippedBackground === id;
              return (
                <div
                  key={id}
                  className={isEquipped ? 'tile-sheen' : undefined}
                  role="button"
                  style={{ ...cellStyle, ...(isEquipped ? cellSheenStyle : null), cursor: 'pointer' }}
                  title={isEquipped ? `${bg.name} (equipped — tap to unequip)` : bg.name}
                  onClick={() => toggleBackground(id)}
                >
                  <BackgroundSwatch id={bg.id} size={64} />
                </div>
              );
            })}
          </div>
        )}
      </div>
      <div style={bagEditorColumnStyle}>
        {/* Above the drag frame, per request — a separate feature from
            accessories, so it stays available even with an empty bag. */}
        <NicknameEditor student={student} onSetNickname={onSetNickname} />
        <div style={sectionLabelStyle}>
          {selected ? (
            <>
              Drag {selected.name} onto {student.name}&rsquo;s tama
            </>
          ) : equipped.length > 0 ? (
            <>Wearing {equipped.length}/{MAX_EQUIPPED_ACCESSORIES} — drag one, or pick another item</>
          ) : (
            'Pick an item to position it'
          )}
        </div>
        <DragFrame
          stage={stage}
          tamaId={tamaId}
          items={previewItems}
          onGrab={grabItem}
          onPosChange={setPos}
          onDrop={saveUnsavedSpot}
          frameColor={equippedColor?.color}
          backgroundId={student.equippedBackground}
        />
        <WornSlots equipped={equipped} selectedId={selectedId} onSelect={selectItem} onRemove={unequip} />
        {selected && !selectedWorn && slotsFull && (
          <div style={slotsFullStyle}>All {MAX_EQUIPPED_ACCESSORIES} slots are full — take one off with its ✕ first</div>
        )}
      </div>
    </div>
  );
}

// One box per accessory slot (MAX_EQUIPPED_ACCESSORIES), under My Bag's
// drag frame — what's worn in each, at a glance. Tapping a filled slot
// selects that item (same as tapping it in the item grid); its ✕ unequips
// it outright. Empty slots are placeholders so the limit is visible.
function WornSlots({ equipped, selectedId, onSelect, onRemove }) {
  const slots = Array.from({ length: MAX_EQUIPPED_ACCESSORIES }, (_, i) => equipped[i] ?? null);
  return (
    <div style={wornSlotsRowStyle}>
      {slots.map((worn, i) => {
        if (!worn) {
          return (
            <div key={`empty-${i}`} style={{ ...cellStyle, ...wornSlotStyle, ...wornSlotEmptyStyle }}>
              <div style={numStyle}>Slot {i + 1}</div>
              <div style={wornSlotEmptyLabelStyle}>Empty</div>
            </div>
          );
        }
        const item = findAccessory(worn.id);
        return (
          <div
            key={worn.id}
            role="button"
            style={{ ...cellStyle, ...wornSlotStyle, ...(worn.id === selectedId ? cellSelectedStyle : null), cursor: 'pointer' }}
            title={item?.name}
            onClick={() => onSelect(worn.id)}
          >
            <div style={numStyle}>Slot {i + 1}</div>
            <img src={spriteUrl(accessorySpriteFile(worn.id))} alt="" style={itemIconStyle} />
            <div style={wornSlotNameStyle}>{item?.name}</div>
            <button
              style={wornSlotRemoveStyle}
              title={`Take off ${item?.name ?? 'item'}`}
              onClick={(e) => {
                e.stopPropagation(); // don't also select the slot
                onRemove(worn.id);
              }}
            >
              ✕
            </button>
          </div>
        );
      })}
    </div>
  );
}

// Lets a student rename what shows above their roaming tama on the island
// field (IslandView.jsx's NameTag) — separate from their real name (the
// `name` column, used everywhere else: the dashboard, the roster tile,
// this very toast's own title). Local draft state, saved explicitly
// (matching the app's other editors here — "Equip here" is the same
// pattern) rather than on every keystroke or on blur, so a student typing
// something silly doesn't briefly show up live on a projected field
// before they've actually committed to it.
function NicknameEditor({ student, onSetNickname }) {
  const [draft, setDraft] = useState(student.nickname ?? '');

  return (
    <div style={{ marginBottom: 16 }}>
      <div style={sectionLabelStyle}>Field nickname</div>
      <div style={nicknameRowStyle}>
        <input
          style={nicknameInputStyle}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={student.name}
          maxLength={20}
        />
        <button style={secondaryBtnStyle} onClick={() => onSetNickname(draft)}>
          Save
        </button>
      </div>
    </div>
  );
}

// The positioning editor — a frame showing the student's field tama at
// EDITOR_SCALE (base variant, static idle frame) with the selected
// accessory drawn on top, dragged via TamaComposite's own `accessory` prop
// (passing pointer handlers through it) rather than a second, separately-
// positioned image — that's what guarantees the position saved here means
// exactly the same thing when it's rendered later on the animated field
// roamer (see spriteCompositor.jsx's TamaComposite for the shared
// face-anchored positioning formula both places actually use). Pointer
// events (not separate mouse/touch handlers) so dragging works the same
// with a mouse or on a touchscreen — setPointerCapture keeps the drag
// going even if the pointer moves off the image mid-drag. Reports pos in
// the same base-resolution pixel units TamaComposite's `accessory` prop
// expects (dividing the on-screen drag delta by EDITOR_SCALE).
//
// The frame itself (EDITOR_FRAME_SIZE) is bigger than the tama's own
// bounding box (EDITOR_CHAR_SIZE) — extra room on every side so an
// accessory can be dragged past the tama's own edges (e.g. a hat sitting
// above the head) instead of getting clipped right at its border. The
// tama composite is offset by EDITOR_FRAME_PADDING to sit centered in
// that bigger frame; a red rectangle drawn at the same offset marks
// exactly where the tama's own bounding box is, so it's clear how far
// "past the edge" any given drag actually is.
function DragFrame({ stage, tamaId, items, onGrab, onPosChange, onDrop, frameColor, backgroundId }) {
  const dragRef = useRef(null); // {startClientX, startClientY, startPosX, startPosY} | null
  const isEgg = stage === 'egg';

  // Grabbing any item selects it (onGrab — MyBagTab moves its in-progress
  // pos to that item's spot) and drags from where it currently sits.
  //
  // Accessory art is a small drawing inside a mostly-transparent 64x64
  // square, so the squares overlap well beyond the visible art — whichever
  // is on top would otherwise catch every press inside its square, even on
  // a see-through pixel right over another item. So the press goes to the
  // topmost item with an OPAQUE pixel under the pointer (see
  // accessoryAtPoint), and a press on nothing but transparency grabs nothing.
  function handlePointerDown(e) {
    const id = accessoryAtPoint(e.clientX, e.clientY);
    const item = id != null ? items.find((it) => it.id === id) : null;
    if (!item) return;
    e.currentTarget.setPointerCapture(e.pointerId); // move/up handlers are shared, so capturing on whichever img was pressed is fine
    onGrab(item);
    dragRef.current = { startClientX: e.clientX, startClientY: e.clientY, startPosX: item.x, startPosY: item.y };
  }
  function handlePointerMove(e) {
    if (!dragRef.current) return;
    const dx = (e.clientX - dragRef.current.startClientX) / EDITOR_SCALE;
    const dy = (e.clientY - dragRef.current.startClientY) / EDITOR_SCALE;
    onPosChange({ x: Math.round(dragRef.current.startPosX + dx), y: Math.round(dragRef.current.startPosY + dy) });
  }
  function handlePointerUp() {
    if (!dragRef.current) return;
    dragRef.current = null;
    onDrop();
  }

  // Previewing a frame color (see frameColors.js) puts it around the
  // OUTSIDE of the red bounding box — dragFrameStyle's own outline, the
  // same treatment StudentGrid.jsx's real tile gets — rather than
  // replacing the red rectangle itself, which stays put marking the
  // tama's actual bounds regardless of what frame color is selected.
  // `outline` (with a negative outlineOffset matching its own width), not
  // `border` — see StudentGrid.jsx's equivalent for why: a border override
  // changes dragFrameStyle's own content-box size (border-box sizing),
  // which this frame's EDITOR_FRAME_PADDING math assumes is constant
  // regardless of what's equipped; outline is paint-only and never
  // affects the box model, so it can't throw that off.
  const frameColorStyle = frameColor ? { outline: `3px solid ${frameColor}`, outlineOffset: -3, boxShadow: `0 0 6px ${frameColor}` } : null;

  return (
    <div style={{ ...dragFrameStyle, ...tileBgStyleFor(backgroundId), ...frameColorStyle }}>
      <div style={dragFrameBoundsStyle} />
      <div style={dragFrameCharStyle}>
        <TamaComposite
          tamaId={isEgg ? 'egg' : tamaId}
          variant="base"
          frames={{ body: 0, eyes: 0, mouth: 0 }}
          scale={EDITOR_SCALE}
          // Every worn item plus any unworn preview, each draggable.
          accessories={items.map((item) => ({
            ...item,
            onPointerDown: handlePointerDown,
            onPointerMove: handlePointerMove,
            onPointerUp: handlePointerUp,
          }))}
        />
      </div>
    </div>
  );
}

// The id of the topmost accessory <img> (TamaComposite's data-accessory-id)
// with a non-transparent pixel at this screen point, or null. Each sprite's
// alpha is read once from an offscreen canvas and cached — sprites are
// same-origin, so the canvas isn't tainted.
const alphaCache = new Map(); // img src -> {width, height, data}
function accessoryAtPoint(clientX, clientY) {
  for (const el of document.elementsFromPoint(clientX, clientY)) {
    const id = el.dataset?.accessoryId;
    if (id == null || !el.complete || !el.naturalWidth) continue;
    let alpha = alphaCache.get(el.src);
    if (!alpha) {
      const canvas = document.createElement('canvas');
      canvas.width = el.naturalWidth;
      canvas.height = el.naturalHeight;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(el, 0, 0);
      alpha = { width: canvas.width, height: canvas.height, data: ctx.getImageData(0, 0, canvas.width, canvas.height).data };
      alphaCache.set(el.src, alpha);
    }
    const rect = el.getBoundingClientRect();
    const px = Math.floor(((clientX - rect.left) / rect.width) * alpha.width);
    const py = Math.floor(((clientY - rect.top) / rect.height) * alpha.height);
    if (px < 0 || py < 0 || px >= alpha.width || py >= alpha.height) continue;
    if (alpha.data[(py * alpha.width + px) * 4 + 3] > 0) return Number(id);
  }
  return null;
}

const backdropStyle = {
  position: 'fixed',
  inset: 0,
  background: 'rgba(10, 4, 20, 0.85)',
  backdropFilter: 'blur(3px)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  zIndex: 200,
  padding: 16,
};

const cardStyle = {
  background: '#1a1a2e',
  border: '1px solid #4a4a7a',
  borderRadius: 10,
  padding: 20,
  // Min-width AND min-height (not fixed ones) so the card stays a stable
  // size across tab switches instead of shrinking down for the
  // near-empty Shop/Bag placeholders. Width needs to fit whichever tab is
  // widest — that's now My Bag's items-list + drag-frame row
  // (EDITOR_FRAME_SIZE, bigger than the tama's own bounding box on
  // purpose — see DragFrame), not Tamadex's 8-column grid anymore.
  minWidth: 700,
  minHeight: 620,
  maxWidth: '90vw',
  maxHeight: '85vh',
  fontFamily: 'ui-monospace, monospace',
  color: '#e0e0f0',
  display: 'flex',
  flexDirection: 'column',
};

const headerStyle = {
  display: 'flex',
  alignItems: 'center',
  gap: 12,
  marginBottom: 14,
};

const titleStyle = {
  fontSize: 13,
  letterSpacing: 0.5,
  flex: 1,
};

// Fills whatever's left of cardStyle's height below the header (cardStyle
// is a column flex container so this flex:1 has somewhere to grow into),
// so the sidebar and content pane both stretch to the card's full height
// (flex's default align-items:stretch) regardless of which tab is active
// — otherwise a short "coming soon" tab would only reserve blank space
// below it rather than actually filling the space.
const bodyStyle = {
  display: 'flex',
  gap: 16,
  flex: 1,
  minHeight: 0, // lets contentStyle's own overflow:auto work inside a flex column
};

// Fixed width, doesn't scroll with the content panel — see contentStyle.
const sidebarStyle = {
  display: 'flex',
  flexDirection: 'column',
  gap: 6,
  width: 120,
  flexShrink: 0,
};

const tabBtnStyle = {
  background: 'none',
  border: '1px solid #2e2e4e',
  color: '#a0a0c0',
  borderRadius: 6,
  padding: '8px 10px',
  textAlign: 'left',
  cursor: 'pointer',
  fontFamily: 'inherit',
  fontSize: 11,
};

const tabBtnActiveStyle = {
  border: '1px solid #4ef0d8',
  background: 'rgba(78, 240, 216, 0.1)',
  color: '#e0e0f0',
};

// The only part that scrolls — the sidebar stays put alongside it. Fills
// the full height bodyStyle gives it (stretch, see that style's comment),
// so ComingSoon's own centering below has real space to center within
// instead of just sitting at the top.
const contentStyle = {
  flex: 1,
  minWidth: 0,
  overflowY: 'auto',
  display: 'flex',
  flexDirection: 'column',
};

const comingSoonStyle = {
  flex: 1,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  color: '#7070a0',
  fontSize: 12,
  textAlign: 'center',
};

const countStyle = {
  fontSize: 12,
  color: '#ffe066',
  marginBottom: 10,
};

const completeBannerStyle = {
  color: '#ffe066',
  background: 'rgba(255, 224, 102, 0.08)',
  border: '1px solid rgba(255, 224, 102, 0.4)',
  borderRadius: 6,
  padding: '8px 10px',
  marginBottom: 12,
  textAlign: 'center',
};

const sectionLabelStyle = {
  fontSize: 10,
  color: '#7070a0',
  letterSpacing: 0.5,
  textTransform: 'uppercase',
  marginBottom: 6,
};

// One level below sectionLabelStyle — Backgrounds' own category
// subheadings (spooky/rooms/outdoor, see backgrounds.js's
// BACKGROUND_CATEGORIES) within the single "Backgrounds" section.
const subSectionLabelStyle = {
  fontSize: 9,
  color: '#5a5a84',
  letterSpacing: 0.3,
  marginBottom: 6,
  marginTop: 2,
};

const closeBtnStyle = {
  background: 'none',
  border: '1px solid #2e2e4e',
  color: '#7070a0',
  borderRadius: 4,
  padding: '4px 8px',
  cursor: 'pointer',
  fontFamily: 'inherit',
};

const gridStyle = {
  display: 'grid',
  gridTemplateColumns: 'repeat(8, 1fr)',
  gap: 8,
};

// Backgrounds get their own, wider grid — fewer, bigger columns than
// gridStyle's 8 (sized for a small accessory icon/frame ring/overlay
// emoji) so each swatch is actually big enough to recognize the scene,
// per the request that added this ("hard to see" at the old 32px size —
// see BackgroundSwatch's size prop at each call site).
const backgroundGridStyle = {
  display: 'grid',
  gridTemplateColumns: 'repeat(4, 1fr)',
  gap: 8,
};

// My Bag: items list on the left, the drag-positioning editor fixed to
// the right of it (per request) — a row instead of the stacked layout
// the other tabs use.
const bagLayoutStyle = {
  display: 'flex',
  gap: 20,
  alignItems: 'flex-start',
};

// Narrower than gridStyle's 8 columns — this list only ever shows OWNED
// items (typically a handful, not the full 76-item catalog), and it needs
// to leave room for the editor column beside it rather than stretching
// the whole toast wider.
const bagItemsColumnStyle = {
  flex: 1,
  minWidth: 0,
};

const bagGridStyle = {
  display: 'grid',
  gridTemplateColumns: 'repeat(3, 1fr)',
  gap: 8,
};

// Fixed width matching DragFrame's own (EDITOR_FRAME_SIZE) so this column
// doesn't grow/shrink with the item list beside it.
const bagEditorColumnStyle = {
  flexShrink: 0,
  width: EDITOR_FRAME_SIZE,
};

const cellStyle = {
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: 2,
  background: '#22223a',
  border: '1px solid #2e2e4e',
  borderRadius: 5,
  padding: 4,
};

// In use (the displayed tama, an equipped item/frame/background) — a thin
// yellow border to match the yellow sheen (sheen.css) these tiles also get.
const cellSheenStyle = {
  border: '1px solid #ffe066',
};

// Picked for editing in My Bag (heavier than cellSheenStyle, so the item
// being dragged stands out from the others that are merely worn).
const cellSelectedStyle = {
  border: '1px solid #ffe066',
  background: 'rgba(255, 224, 102, 0.1)',
  boxShadow: '0 0 0 1px #ffe066',
};

const numStyle = {
  fontSize: 8,
  color: '#7070a0',
  display: 'flex',
  alignItems: 'center',
  gap: 2,
};


const coinBalanceStyle = {
  fontSize: 12,
  color: '#ffe066',
};

const subTabRowStyle = {
  display: 'flex',
  gap: 6,
  marginBottom: 14,
};

const subTabBtnStyle = {
  background: 'none',
  border: '1px solid #2e2e4e',
  color: '#a0a0c0',
  borderRadius: 5,
  padding: '5px 10px',
  cursor: 'pointer',
  fontFamily: 'inherit',
  fontSize: 10,
};

const subTabBtnActiveStyle = {
  border: '1px solid #ffe066',
  background: 'rgba(255, 224, 102, 0.1)',
  color: '#e0e0f0',
};

const itemIconStyle = {
  width: 32,
  height: 32,
  imageRendering: 'pixelated',
};


// Shop: a bought item's tile — positioned so BoughtStamp can sit over it.
const boughtCellStyle = {
  position: 'relative',
};

// Shop: fades a bought item's art behind its BoughtStamp.
const boughtContentStyle = {
  opacity: 0.4,
};

const priceStyle = {
  fontSize: 8,
  color: '#ffe066',
};

const wornSlotsRowStyle = {
  display: 'grid',
  gridTemplateColumns: `repeat(${MAX_EQUIPPED_ACCESSORIES}, 1fr)`,
  gap: 6,
  marginTop: 8,
};

const wornSlotStyle = {
  position: 'relative',
  minHeight: 64,
  justifyContent: 'center',
};

const wornSlotEmptyStyle = {
  borderStyle: 'dashed',
  background: 'transparent',
};

const wornSlotEmptyLabelStyle = {
  fontSize: 9,
  color: '#50507a',
};

const wornSlotNameStyle = {
  fontSize: 8,
  color: '#c8c8e0',
  textAlign: 'center',
  maxWidth: '100%',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

const wornSlotRemoveStyle = {
  position: 'absolute',
  top: 2,
  right: 2,
  width: 16,
  height: 16,
  padding: 0,
  fontSize: 9,
  lineHeight: '16px',
  color: '#ff8a8a',
  background: '#1a1a2e',
  border: '1px solid #4a4a7a',
  borderRadius: 8,
  cursor: 'pointer',
};

const slotsFullStyle = {
  marginTop: 8,
  fontSize: 10,
  color: '#c8c8e0',
  lineHeight: 1.4,
};

const editorActionsStyle = {
  display: 'flex',
  gap: 8,
  marginTop: 10,
};

const nicknameRowStyle = {
  display: 'flex',
  gap: 8,
  marginBottom: 16,
};

const nicknameInputStyle = {
  flex: 1,
  minWidth: 0,
  background: '#22223a',
  border: '1px solid #2e2e4e',
  borderRadius: 6,
  padding: '8px 10px',
  color: '#e0e0f0',
  fontFamily: 'inherit',
  fontSize: 11,
};

const primaryBtnStyle = {
  background: '#4ef0d8',
  border: 'none',
  color: '#0a0a14',
  borderRadius: 6,
  padding: '8px 14px',
  cursor: 'pointer',
  fontFamily: 'inherit',
  fontSize: 11,
  fontWeight: 'bold',
};

const secondaryBtnStyle = {
  background: 'none',
  border: '1px solid #2e2e4e',
  color: '#a0a0c0',
  borderRadius: 6,
  padding: '8px 14px',
  cursor: 'pointer',
  fontFamily: 'inherit',
  fontSize: 11,
};

// Layout/border shell for the drag frame — the actual background image
// (the real tile's default grass art, or the student's equipped
// Customization background — see tileAppearance.js's tileBgStyleFor) is
// spread in by DragFrame itself, not here, since it depends on the
// backgroundId prop. Sized to EDITOR_FRAME_SIZE (bigger than the tama's
// own EDITOR_CHAR_SIZE bounding box) — see DragFrame's own comment for
// why. box-sizing: border-box so toggling a frame color's thicker border
// (see DragFrame's frameColor prop) doesn't change this element's overall
// footprint.
const dragFrameStyle = {
  position: 'relative',
  width: EDITOR_FRAME_SIZE,
  height: EDITOR_FRAME_SIZE,
  boxSizing: 'border-box',
  backgroundColor: FRAME_FALLBACK_COLOR, // shows through any transparency in the background image spread in by DragFrame — see tileAppearance.js
  border: '1px solid #2e2e4e',
  borderRadius: 6,
  overflow: 'hidden',
};

// Offsets the tama composite (+ its accessory, drawn as part of the same
// component — see TamaComposite) to sit centered within the bigger frame.
// width/height match EDITOR_CHAR_SIZE so this exactly matches the same
// bounding box the red rectangle marks (TamaComposite already sizes
// itself the same, so this is mostly just documentation at this point).
const dragFrameCharStyle = {
  position: 'absolute',
  left: EDITOR_FRAME_PADDING,
  top: EDITOR_FRAME_PADDING,
  width: EDITOR_CHAR_SIZE,
  height: EDITOR_CHAR_SIZE,
};

// The red boundary rectangle marking the tama's own bounding box within
// the bigger frame — purely a visual reference, not interactive.
const dragFrameBoundsStyle = {
  position: 'absolute',
  left: EDITOR_FRAME_PADDING,
  top: EDITOR_FRAME_PADDING,
  width: EDITOR_CHAR_SIZE,
  height: EDITOR_CHAR_SIZE,
  border: '2px solid #ff3b3b',
  pointerEvents: 'none',
  boxSizing: 'border-box',
};

// Fixed to the viewport (not absolute against ShopTab's own
// position:relative wrapper, which this used to be) — ShopTab's wrapper is
// only as tall as its OWN content, which can be shorter than the toast's
// full visible/scrollable area, so centering within just that box could
// clip the dialog against contentStyle's overflow:auto (the bug Taylor
// screenshotted: the dialog's top, including the preview image, cut off
// by the scroll container). Same fixed/centered pattern TamadexToast's own
// outer backdrop uses, just a higher zIndex so it sits above the toast
// itself — a click outside the dialog card cancels, same as that one too.
const confirmBackdropStyle = {
  position: 'fixed',
  inset: 0,
  background: 'rgba(10, 4, 20, 0.85)',
  backdropFilter: 'blur(2px)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  zIndex: 300,
};

const confirmCardStyle = {
  background: '#22223a',
  border: '1px solid #4a4a7a',
  borderRadius: 8,
  padding: 20,
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: 10,
  maxWidth: 280,
  textAlign: 'center',
};

// Two label/value rows, values right-aligned so the numbers line up.
const balanceTableStyle = {
  display: 'grid',
  gridTemplateColumns: 'auto auto',
  columnGap: 10,
  rowGap: 4,
  fontSize: 11,
  color: '#7070a0',
  textAlign: 'left',
};

const balanceValueStyle = {
  color: '#ffe066',
  textAlign: 'right',
};

const confirmTextStyle = {
  fontSize: 12,
  color: '#e0e0f0',
};
