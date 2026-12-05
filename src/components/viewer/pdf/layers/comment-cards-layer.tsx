/**
 * Comment cards for annotated highlights / visual notes, stacked vertically
 * with collision avoidance and clamped into the page height.
 *
 * Cards live outside the page's right edge (`left: 100%`), but the reading
 * surface reserves no space for them: at fit-width the column sits just past
 * the viewport and `RailPeek` pans the viewport when the pointer dwells on the
 * right edge. Narrow note embeds render `inset` instead (cards inside the
 * page, only the hovered / editing / brand-new one visible), because their
 * viewport is too small to peek without moving the content. The `gutter`
 * display mode keeps no column at all: each note is a gutter pin, and only its
 * hovered / editing card is shown, hanging from that pin (see
 * {@link placeAnchoredCard}).
 *
 * The selection-toolbar note editor is not a rail card: it opens from where
 * the new note's pin will sit, and the saved note joins the rail afterwards.
 *
 * Click a card to edit the note in place (Notion-style): the body becomes a
 * Markdown editor, ⌘/Ctrl+Enter or blur saves, Escape cancels. No floating
 * editor.
 *
 * Cards keep a fixed UI size like the ask / translate floating cards: the layer
 * is laid out in screen pixels (the page shell already tracks zoom), so zoom
 * only moves the anchors, never rescales the cards.
 *
 * Card height hugs the rendered content (measured, not estimated): short or
 * empty notes stay compact, long notes / conversations scroll inside the card.
 * The height cap also clamps to the reading viewport so short windows and
 * panes scroll the card body instead of clipping it. The scrolling box is the
 * card itself: the note never paints outside that box, so a later card cannot
 * cover the middle of an earlier one.
 */

import {
	Crop,
	Link2,
	MessageSquarePlus,
	Trash2,
	Underline,
} from "lucide-react";
import {
	memo,
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { useTranslation } from "react-i18next";
import { MessageResponse } from "@/components/agent/message";
import { QuietIconButton } from "@/components/ui/quiet-icon-button";
import {
	Tooltip,
	TooltipContent,
	TooltipProvider,
	TooltipTrigger,
} from "@/components/ui/tooltip";
import {
	ANCHORED_CARD_WIDTH_PX,
	type AnchoredCardPlacement,
	placeAnchoredCard,
} from "@/components/viewer/pdf/comment-anchor-placement";
import {
	CommentMarkdownEditor,
	type CommentMarkdownEditorHandle,
} from "@/components/viewer/pdf/layers/comment-markdown-editor";
import type {
	PageAnnotationComment,
	SelectionCommentDraft,
} from "@/components/viewer/pdf/types";
import { useImeGuard } from "@/hooks/use-ime-guard";
import { cn } from "@/lib/core/utils";
import type { PdfAskNormalizedRect } from "@/lib/pdf/ask/types";
import {
	DEFAULT_HIGHLIGHT_COLOR,
	HIGHLIGHT_HEX,
	swatchColorClass,
} from "@/lib/pdf/highlight/palette";
import type { SelectionPin } from "@/lib/pdf/selection";
import { type PinPlacement, pinFromRects } from "@/lib/pdf/selection/pin";
import type { PdfCommentDisplay } from "@/lib/settings";
/** Card width in CSS px. */
export const COMMENT_CARD_WIDTH_PX = 200;
/** Horizontal gap between the page edge and the card. */
export const COMMENT_CARD_GAP_PX = 8;
/** Extra px so ring + shadow aren't clipped by the scroll overflow. */
export const COMMENT_RAIL_BLEED_PX = 4;
/** Outer width of the page-outside card column (not reserved anywhere). */
export const COMMENT_RAIL_WIDTH_PX =
	COMMENT_CARD_WIDTH_PX + COMMENT_CARD_GAP_PX + COMMENT_RAIL_BLEED_PX;

const CARD_GAP_PX = 8;
/** text-xs leading-relaxed ≈ 12px × 1.625. */
const CARD_LINE_HEIGHT_PX = 20;
/** Conservative chars per line at w-50 with padding (CJK-heavy notes). */
const CARD_CHARS_PER_LINE = 13;
/** Padding + color-dot row + blockquote/comment margins. */
const CARD_BASE_HEIGHT_PX = 54;
/** Hard height cap so one huge note cannot dominate the rail. */
const COMMENT_CARD_MAX_HEIGHT_PX = 420;
/**
 * Smallest slot when a page cannot fit every card at its capped height.
 * Taller notes scroll inside the slot instead of overlapping a neighbour.
 */
const COMMENT_CARD_STACK_FLOOR_PX = 96;
/** Floor below the viewport-derived cap so short panes stay usable. */
const COMMENT_CARD_MIN_HEIGHT_PX = 120;
/** Keep the viewport-capped card clear of the reading-area edges. */
const COMMENT_VIEWPORT_MARGIN_PX = 12;
/** Layout seed for the note body (3 lines) until the card is measured. */
const VIEW_COMMENT_LINES = 3;
/** View-mode clamp for the inline visual-mark conversation preview. */
const VIEW_CONVERSATION_PREVIEW_LINES = 3;
/** In-place editor: min rows so an empty new note has room to type. */
const EDIT_MIN_COMMENT_LINES = 3;
/** In-place editor: layout estimate cap until the measured height lands. */
const EDIT_MAX_COMMENT_LINES = 12;
/** Tallest the in-place draft editor may get, whatever the reading area allows. */
const DRAFT_CARD_MAX_HEIGHT_PX = 280;
/** Let the pointer travel from a highlight or pin into its only visible card. */
const HOVER_RETENTION_MS = 500;
/** Visible reading area over this page, in page px. */
type ReadingAreaView = { height: number; top: number; bottom: number };
const COMMENT_CARD_SURFACE_CLASS =
	"pointer-events-auto w-full select-none rounded-lg border border-white/55 bg-background/88 shadow-overlay ring-1 ring-foreground/10 backdrop-blur-xl backdrop-saturate-150 transition-[box-shadow,background-color,transform] duration-150 ease-out supports-backdrop-blur:bg-background/70 dark:border-white/10";
const COMMENT_DRAFT_SURFACE_CLASS =
	"group/draft pointer-events-auto absolute z-[6] cursor-text overflow-hidden rounded-lg border border-white/55 bg-background/88 text-left shadow-overlay ring-1 ring-foreground/10 backdrop-blur-xl backdrop-saturate-150 outline-none supports-backdrop-blur:bg-background/70 dark:border-white/10";
/** Horizontal action bar floating just above the card's top-right corner. */
const COMMENT_ACTION_BAR_CLASS =
	"pointer-events-none absolute right-0 bottom-full z-[1] flex items-center gap-0.5 rounded-md border border-white/50 bg-background/82 p-0.5 shadow-raised ring-1 ring-foreground/10 backdrop-blur-xl backdrop-saturate-150 transition-opacity duration-150 group-hover:pointer-events-auto dark:border-white/10";
/** The bar's own height (border, padding, 24px buttons): room an anchored card leaves for it. */
const COMMENT_ACTION_BAR_PX = 30;

type CommentCardsLayerProps = {
	inset?: boolean;
	/**
	 * `rail` (default) stacks every card beside the page. `gutter` keeps no
	 * column: the hovered / editing card opens from the note's pin.
	 */
	display?: PdfCommentDisplay;
	/** Annotate pins for `items`, placed by the gutter for the same page. */
	annotatePins?: readonly SelectionPin[];
	/** Comments for this page only. */
	items: PageAnnotationComment[];
	/** Rendered page width in px (zoom-aware); used by the hover connector. */
	pageWidthPx: number;
	/** Rendered page height in px (zoom-aware). */
	pageHeightPx: number;
	/**
	 * Layout-region boxes (0–1 page fractions) the hover leader must route
	 * around instead of crossing. Empty / unset keeps the plain page-edge fold.
	 */
	connectorObstacles?: readonly PdfAskNormalizedRect[];
	/** Id of the card currently being edited in place; null when idle. */
	editingId: string | null;
	/** Resolvable wiki target; copy buttons only render when set. */
	wikiTarget: string | null;
	/** Id of the card currently being hovered; null when idle. */
	hoveredId: string | null;
	/** Selection snapshot opened for editing from the toolbar. */
	selectionDraft?: SelectionCommentDraft | null;
	/** Persist a note from `selectionDraft` (non-empty text only). */
	onCommitSelectionComment?: (comment: string) => void;
	/** Editor is focused — keeps the draft after selection clear. */
	onSelectionCommentActiveChange?: (active: boolean) => void;
	/** Drop the sticky draft (Escape). */
	onDismissSelectionComment?: () => void;
	onOpen: (comment: PageAnnotationComment) => void;
	onSave: (comment: PageAnnotationComment, text: string) => void;
	onCancel: () => void;
	onDelete: (comment: PageAnnotationComment) => void;
	onCopyLink: (comment: PageAnnotationComment) => void;
	onCopyEmbed: (comment: PageAnnotationComment) => void;
	/** Add this visual mark's crop to the Agent sidebar composer (#396). */
	onAddToChat: (comment: PageAnnotationComment) => void;
	onHover: (comment: PageAnnotationComment) => void;
	onLeave: () => void;
};

export type CommentCardPlacement = {
	id: string;
	topPx: number;
	heightPx: number;
};

/** Visual line count after clamping (comment: view 3 / edit 12). */
function clampedLines(text: string, max: number): number {
	let lines = 0;
	for (const raw of text.split("\n")) {
		lines += Math.max(1, Math.ceil(raw.length / CARD_CHARS_PER_LINE));
		if (lines >= max) return max;
	}
	return Math.max(1, lines);
}

/**
 * Obsidian-style line parity for note cards: the in-place editor shows every
 * newline as a line break, so single newlines render as hard breaks instead
 * of joining into one paragraph. Blank lines already produce separate <p>s.
 */
function withEditorLineBreaks(text: string): string {
	return text.replace(/(?<!\n)\n(?!\n)/g, "  \n");
}

/**
 * Layout seed from clamped comment + conversation lines. The rail re-lays
 * out with measured card heights as soon as the cards report them; this
 * estimate only covers the first paint.
 */
export function estimateCommentCardHeight(
	item: PageAnnotationComment,
	editing = false,
): number {
	const commentLines = editing
		? Math.max(
				EDIT_MIN_COMMENT_LINES,
				clampedLines(item.comment, EDIT_MAX_COMMENT_LINES),
			)
		: clampedLines(item.comment, VIEW_COMMENT_LINES);
	const conversationPreviewLines =
		!editing && item.messages && item.messages.length > 0
			? Math.min(
					VIEW_CONVERSATION_PREVIEW_LINES,
					item.messages.reduce(
						(sum, m) => sum + clampedLines(m.content, VIEW_COMMENT_LINES),
						0,
					),
				)
			: 0;
	const groupedLines =
		!editing && item.elementKinds && item.elementKinds.length > 1 ? 1 : 0;
	const quoteLines =
		!editing && item.kind === "visual" && item.quote.trim()
			? clampedLines(item.quote, 2)
			: 0;
	return (
		CARD_BASE_HEIGHT_PX +
		commentLines * CARD_LINE_HEIGHT_PX +
		(conversationPreviewLines + groupedLines + quoteLines) * CARD_LINE_HEIGHT_PX
	);
}

function cappedCardHeight(
	item: PageAnnotationComment,
	editingId: string | null | undefined,
	measuredHeights: ReadonlyMap<string, number> | undefined,
	maxHeightPx: number,
): number {
	const natural =
		measuredHeights?.get(item.id) ??
		estimateCommentCardHeight(item, item.id === editingId);
	return Math.min(Math.max(0, natural), Math.max(0, maxHeightPx));
}

/** Follow anchors, then lift overflowing cards backwards while retaining gaps. */
function placeCardTops(
	items: readonly PageAnnotationComment[],
	heights: readonly number[],
	pageHeightPx: number,
): number[] {
	const tops: number[] = [];
	for (let i = 0; i < items.length; i += 1) {
		const anchorTop = items[i].anchorY * pageHeightPx;
		const prevBottom = i > 0 ? tops[i - 1] + heights[i - 1] + CARD_GAP_PX : 0;
		tops.push(Math.max(anchorTop, prevBottom));
	}
	if (tops.length === 0) return tops;
	for (let i = tops.length - 1; i >= 0; i -= 1) {
		const bottom =
			i === tops.length - 1 ? pageHeightPx : tops[i + 1] - CARD_GAP_PX;
		tops[i] = Math.min(tops[i], bottom - heights[i]);
	}
	return tops;
}

/** Give the deficit back by shortening the tallest slots, never below the floor. */
function shrinkSlotsToFit(
	heights: number[],
	deficit: number,
	pageHeightPx: number,
): void {
	if (deficit <= 0) return;
	const floor = Math.min(
		COMMENT_CARD_STACK_FLOOR_PX,
		Math.max(
			0,
			(pageHeightPx - CARD_GAP_PX * (heights.length - 1)) / heights.length,
		),
	);
	const slack = heights.map((height) => Math.max(0, height - floor));
	const totalSlack = slack.reduce((sum, value) => sum + value, 0);
	if (totalSlack <= 0) return;
	const cut = Math.min(deficit, totalSlack);
	for (let i = 0; i < heights.length; i += 1) {
		if (slack[i] === 0) continue;
		heights[i] -= (cut * slack[i]) / totalSlack;
	}
}

/**
 * Anchor each card at its highlight, then keep later cards below earlier ones.
 * Heights are the visible slot: a measured note taller than the cap scrolls
 * inside that cap, and neighbours stack under the cap rather than through the
 * lines that would otherwise paint past it.
 *
 * Backwards clamping retains gaps instead of pinning each overflowing card
 * separately at zero. On short pages the visible slots shrink, with each
 * note scrolling internally, so the stack does not cover the next page.
 */
export function layoutCommentCards(
	items: PageAnnotationComment[],
	pageHeightPx: number,
	editingId?: string | null,
	measuredHeights?: ReadonlyMap<string, number>,
	maxHeightPx: number = COMMENT_CARD_MAX_HEIGHT_PX,
): CommentCardPlacement[] {
	const sorted = [...items].sort(
		(a, b) => a.anchorY - b.anchorY || a.id.localeCompare(b.id),
	);
	const heights = sorted.map((item) =>
		cappedCardHeight(item, editingId, measuredHeights, maxHeightPx),
	);
	let tops = placeCardTops(sorted, heights, pageHeightPx);
	if (tops.length > 0 && tops[0] < 0) {
		shrinkSlotsToFit(heights, -tops[0], pageHeightPx);
		tops = placeCardTops(sorted, heights, pageHeightPx);
		if (tops[0] < 0) {
			const pin = -tops[0];
			for (let i = 0; i < tops.length; i += 1) tops[i] += pin;
		}
	}
	return sorted.map((item, index) => ({
		id: item.id,
		topPx: tops[index],
		heightPx: heights[index],
	}));
}

/** Clearances tried in turn (roomiest first) between the leader and a region. */
const CONNECTOR_PADS_PX = [6, 3.5, 1] as const;
/** Regions wider than this page fraction are not folded into a column. */
const CONNECTOR_WIDE_REGION = 0.62;
/** Shortest y-gap a leader may run along (px, between padded boxes). */
const CONNECTOR_MIN_CHANNEL_PX = 4;
/** The leader may brush the attach word's own line for this many px past x1. */
const CONNECTOR_DEPARTURE_PX = 3;
/** Leading kept free around the attach line inside its containing region. */
const CONNECTOR_LEADING_PX = 6;
/** Samples per cubic when checking a curve against the obstacles. */
const CONNECTOR_SAMPLES = 40;
/** Cost (px per radian) of turning, so the gentler curve wins. */
const CONNECTOR_TURN_COST_PX = 12;

type ConnectorBox = { l: number; t: number; r: number; b: number };

/**
 * Obstacle boxes in screen px. Narrow regions that overlap horizontally become
 * one box per column (so the leader cannot slip between its paragraphs); wide
 * regions (full-width titles, figures, tables) stay individual. Padded.
 */
function connectorBoxes(
	obstacles: readonly PdfAskNormalizedRect[],
	pageWidthPx: number,
	pageHeightPx: number,
	pad: number,
): ConnectorBox[] {
	type Cluster = { l: number; r: number; t: number; b: number; band: number };
	const regions = obstacles
		.filter(
			(rect) =>
				Number.isFinite(rect.x + rect.y + rect.w + rect.h) &&
				rect.w > 0 &&
				rect.h > 0,
		)
		.sort((a, b) => a.x - b.x)
		.map((rect) => ({
			wide: rect.w > CONNECTOR_WIDE_REGION,
			l: rect.x,
			r: rect.x + rect.w,
			t: rect.y,
			b: rect.y + rect.h,
		}));
	const wide = regions.filter((region) => region.wide);
	const clusters: Cluster[] = [];
	for (const region of regions) {
		if (region.wide) continue;
		// Columns are split by full-width regions (abstract, figures), so a
		// header above them never merges into the column below.
		const mid = (region.t + region.b) / 2;
		const band = wide.filter((item) => item.b <= mid).length;
		let target: Cluster | null = null;
		let targetRatio = 0.5;
		for (const cluster of clusters) {
			if (cluster.band !== band) continue;
			const overlap =
				Math.min(cluster.r, region.r) - Math.max(cluster.l, region.l);
			const ratio =
				overlap / Math.min(cluster.r - cluster.l, region.r - region.l);
			if (ratio >= targetRatio) {
				target = cluster;
				targetRatio = ratio;
			}
		}
		if (target) {
			target.l = Math.min(target.l, region.l);
			target.r = Math.max(target.r, region.r);
			target.t = Math.min(target.t, region.t);
			target.b = Math.max(target.b, region.b);
		} else clusters.push({ ...region, band });
	}
	return [...clusters, ...wide].map((box) => ({
		l: box.l * pageWidthPx - pad,
		t: box.t * pageHeightPx - pad,
		r: box.r * pageWidthPx + pad,
		b: box.b * pageHeightPx + pad,
	}));
}

type Point = readonly [number, number];
type Cubic = readonly [Point, Point, Point, Point];

function insideBox(box: ConnectorBox, x: number, y: number): boolean {
	return box.l < x && x < box.r && box.t < y && y < box.b;
}

/**
 * Tightest layout region that contains the attach point, as a line-band
 * obstacle: the highlight's y-span across that region's full width. The
 * leader must not run through the rest of that line's glyphs.
 */
function attachLineBand(
	obstacles: readonly PdfAskNormalizedRect[],
	highlight: PdfAskNormalizedRect,
	x1: number,
	y1: number,
	pageWidthPx: number,
	pageHeightPx: number,
	pad: number,
): ConnectorBox | null {
	const xn = x1 / pageWidthPx;
	const yn = y1 / pageHeightPx;
	let best: PdfAskNormalizedRect | null = null;
	for (const rect of obstacles) {
		const right = rect.x + rect.w;
		const bottom = rect.y + rect.h;
		// Inclusive: a first-line highlight often sits on the region's top
		// edge, and a last word on its right edge.
		if (rect.x <= xn && xn <= right + 1e-9 && rect.y <= yn && yn <= bottom) {
			if (!best || rect.w < best.w) best = rect;
		}
	}
	if (!best) return null;
	return {
		l: best.x * pageWidthPx,
		r: (best.x + best.w) * pageWidthPx,
		t: highlight.y * pageHeightPx - pad,
		b: (highlight.y + highlight.h) * pageHeightPx + pad,
	};
}

function cubicAt(c: Cubic, t: number): Point {
	const u = 1 - t;
	const w0 = u * u * u;
	const w1 = 3 * u * u * t;
	const w2 = 3 * u * t * t;
	const w3 = t * t * t;
	return [
		w0 * c[0][0] + w1 * c[1][0] + w2 * c[2][0] + w3 * c[3][0],
		w0 * c[0][1] + w1 * c[1][1] + w2 * c[2][1] + w3 * c[3][1],
	];
}

function sampleCubics(curves: readonly Cubic[]): Point[] {
	const points: Point[] = [];
	curves.forEach((curve, index) => {
		for (let i = index === 0 ? 0 : 1; i <= CONNECTOR_SAMPLES; i += 1) {
			points.push(cubicAt(curve, i / CONNECTOR_SAMPLES));
		}
	});
	return points;
}

/** Arc length plus turning and steep-run penalties, so a gentle S wins. */
function curveCost(points: readonly Point[]): number {
	let length = 0;
	let turn = 0;
	let steep = 0;
	let heading: number | null = null;
	for (let i = 1; i < points.length; i += 1) {
		const dx = points[i][0] - points[i - 1][0];
		const dy = points[i][1] - points[i - 1][1];
		const step = Math.hypot(dx, dy);
		if (step < 1e-6) continue;
		length += step;
		const next = Math.atan2(dy, dx);
		if (heading != null) {
			let delta = Math.abs(next - heading);
			if (delta > Math.PI) delta = 2 * Math.PI - delta;
			turn += delta;
		}
		heading = next;
		// Steeper than ~63° pays; near-vertical stretches pay more, so a drop
		// spread across a margin beats a late dive down the page edge.
		const slope = Math.abs(dy) / Math.max(Math.abs(dx), 0.01);
		if (slope > 2) steep += (slope - 2) * Math.abs(dy);
	}
	return length + turn * CONNECTOR_TURN_COST_PX + steep;
}

/**
 * True when the first handle (or the first meaningful sample, if that handle
 * sits on the start) leaves to the right, no steeper than about 45°.
 */
function startIsGentle(curves: readonly Cubic[]): boolean {
	const [p0, c1, c2] = curves[0];
	let dx = c1[0] - p0[0];
	let dy = c1[1] - p0[1];
	if (Math.hypot(dx, dy) < 1) {
		dx = c2[0] - p0[0];
		dy = c2[1] - p0[1];
	}
	return dx > 0 && dx >= Math.abs(dy);
}

type ConnectorScene = {
	/** Every region box except the origin ones. */
	others: readonly ConnectorBox[];
	/** Boxes holding the attach point; only the leading rows are usable. */
	origin: readonly ConnectorBox[];
	lineBand: ConnectorBox | null;
	x1: number;
	y1: number;
	pageHeightPx: number;
};

/** True when the sampled curve stays in free space (but for the departure). */
function curveIsClear(
	points: readonly Point[],
	scene: ConnectorScene,
): boolean {
	const { others, origin, lineBand, x1, y1, pageHeightPx } = scene;
	const leadTop = (lineBand?.t ?? y1) - CONNECTOR_LEADING_PX;
	const leadBottom = (lineBand?.b ?? y1) + CONNECTOR_LEADING_PX;
	for (let i = 1; i < points.length; i += 1) {
		const [x, y] = points[i];
		if (y < 0 || y > pageHeightPx || x < x1 - 0.01) return false;
		// The word's own line may be brushed only while leaving it, and only
		// inside the line's rows.
		const departing =
			x <= x1 + CONNECTOR_DEPARTURE_PX && y >= leadTop && y <= leadBottom;
		if (others.some((box) => insideBox(box, x, y))) return false;
		if (!departing) {
			if (lineBand && insideBox(lineBand, x, y)) return false;
			if (
				(y < leadTop || y > leadBottom) &&
				origin.some((box) => insideBox(box, x, y))
			) {
				return false;
			}
		}
	}
	return true;
}

/**
 * Horizontal rows a leader may travel along: the card level, the leading
 * around the attach line, and the free gaps between the padded boxes (page
 * margins included).
 */
function connectorRows(
	boxes: readonly ConnectorBox[],
	lineBand: ConnectorBox | null,
	y1: number,
	y2: number,
	pageHeightPx: number,
): number[] {
	const rows = [y2, y1];
	if (lineBand) {
		rows.push(
			lineBand.t - CONNECTOR_LEADING_PX,
			lineBand.t - CONNECTOR_LEADING_PX * 0.8,
			lineBand.b + CONNECTOR_LEADING_PX * 0.8,
			lineBand.b + CONNECTOR_LEADING_PX,
		);
	}
	const spans = boxes
		.map((box) => [Math.max(0, box.t), Math.min(pageHeightPx, box.b)] as const)
		.sort((a, b) => a[0] - b[0]);
	let cursor = 0;
	for (const [top, bottom] of spans) {
		if (top - cursor >= CONNECTOR_MIN_CHANNEL_PX) {
			rows.push((cursor + top) / 2);
			// Just inside the gap, but not a row on the page edge itself.
			if (cursor > 0) rows.push(cursor + 2);
			rows.push(top - 2);
			// A little further in, so a second cubic can ease down to the
			// card without sagging into the column it just cleared.
			if (top - 24 > cursor) rows.push(top - 24);
		}
		cursor = Math.max(cursor, bottom);
	}
	if (pageHeightPx - cursor >= CONNECTOR_MIN_CHANNEL_PX) {
		rows.push((cursor + pageHeightPx) / 2);
	}
	const seen = new Set<number>();
	return rows.filter((row) => {
		const key = Math.round(row * 100);
		if (row < 0 || row > pageHeightPx || seen.has(key)) return false;
		seen.add(key);
		return true;
	});
}

/**
 * Smooth route from the attach point (x1, y1) to the card gap (x2, y2): the
 * cheapest clear single cubic, else the cheapest clear pair of cubics that
 * share a horizontal tangent at a waypoint. Both arrive at the card heading
 * right, and both leave the word up-and-right or down-and-right — never
 * straight up or down. Returns null when nothing is clear.
 */
/** Horizontal pulls for the first handle, never steeper than 45°. */
function startPulls(ya: number, y1: number, span: number): number[] {
	const rise = Math.abs(ya - y1);
	const values = ya === y1 ? [0] : [];
	for (const px of [
		rise,
		Math.max(rise, 8),
		Math.max(rise, 12),
		16,
		0.12 * span,
		0.2 * span,
		0.3 * span,
		0.45 * span,
		0.6 * span,
	]) {
		if (px > 0 && px >= rise && px < span - 4) values.push(px);
	}
	const seen = new Set<number>();
	return values.filter((px) => {
		const key = Math.round(px * 10);
		if (seen.has(key)) return false;
		seen.add(key);
		return true;
	});
}

/**
 * Longest stretch whose samples are steeper than ~79° from horizontal.
 * A drop spread across a right-margin strip (~75°) is not counted; a rise
 * packed into a narrow gutter is.
 */
function steepRunPx(points: readonly Point[]): number {
	let maxRun = 0;
	let run = 0;
	for (let i = 1; i < points.length; i += 1) {
		const dx = points[i][0] - points[i - 1][0];
		const dy = points[i][1] - points[i - 1][1];
		if (Math.abs(dy) > 5 * Math.max(Math.abs(dx), 1e-6)) {
			run += Math.abs(dy);
		} else {
			maxRun = Math.max(maxRun, run);
			run = 0;
		}
	}
	return Math.max(maxRun, run);
}

function routeConnector(
	scene: ConnectorScene,
	boxes: readonly ConnectorBox[],
	x2: number,
	y2: number,
	kind: "single" | "double",
): { curves: Cubic[]; cost: number } | null {
	const { x1, y1, lineBand, origin, others, pageHeightPx } = scene;
	const dx = x2 - x1;
	if (dx <= CONNECTOR_DEPARTURE_PX) return null;
	const rows = connectorRows(boxes, lineBand, y1, y2, pageHeightPx);
	const start: Point = [x1, y1];
	const end: Point = [x2, y2];

	let best: Cubic[] | null = null;
	let bestCost = Number.POSITIVE_INFINITY;
	const consider = (curves: Cubic[], points: Point[]) => {
		if (!startIsGentle(curves)) return;
		const first = curves[0];
		const pull = first[1][0] - x1;
		const span = first[3][0] - x1;
		const preferred = Math.max(12, 0.12 * span);
		const shy = pull > 0 && pull < preferred ? preferred - pull : 0;
		// Penalize a long near-vertical stretch (e.g. climbing to the page
		// top when a gap just above the columns would do) but still accept
		// a short gutter rise when that is the only clear way around.
		// Prefer the nearest clear channel (just above a column, not the
		// page-top mid) when two routes are both clear.
		const apex = curves.length === 2 ? curves[0][3][1] : first[1][1];
		const detour = Math.abs(apex - y1) + Math.abs(apex - y2);
		const cost =
			curveCost(points) +
			(curves.length - 1) * 80 +
			shy +
			steepRunPx(points) * 4 +
			detour * 3;
		if (cost < bestCost) {
			bestCost = cost;
			best = curves;
		}
	};

	if (kind === "single") {
		for (const ya of rows) {
			for (const pull of startPulls(ya, y1, dx)) {
				for (const b of [0.08, 0.12, 0.2, 0.25, 0.45, 0.65]) {
					const curve: Cubic = [start, [x1 + pull, ya], [x2 - b * dx, y2], end];
					if (curve[2][0] <= curve[1][0]) continue;
					const points = sampleCubics([curve]);
					if (curveIsClear(points, scene)) consider([curve], points);
				}
			}
		}
		return best == null ? null : { curves: best, cost: bestCost };
	}

	// Waypoints: spread along the way, the start of the right-margin strip,
	// and the middle of any gutter between the origin column and the next
	// one to the right.
	const originRight = Math.max(x1, ...origin.map((box) => box.r));
	const waypoints = [
		14,
		28,
		0.2 * dx,
		0.4 * dx,
		0.6 * dx,
		0.75 * dx,
		0.85 * dx,
	].map((offset) => x1 + offset);
	if (originRight + 4 < x2 - 4) waypoints.push(originRight + 4);
	for (const box of others) {
		if (box.l - originRight >= 4 && box.l < x2) {
			waypoints.push((originRight + box.l) / 2);
			// Finish the gutter rise just left of the next column, so the
			// curve can sweep right in the gap above it rather than at the
			// page-top mid.
			if (box.l - 4 > x1 + 8) waypoints.push(box.l - 4);
		}
		if (box.r > x1 + 4 && box.r < x2 - 8) waypoints.push(box.r + 4);
	}

	const secondLegClear = new Map<string, Point[] | null>();
	for (const ym of rows) {
		for (const xm of waypoints) {
			if (xm <= x1 + 4 || xm >= x2 - 4) continue;
			const mid: Point = [xm, ym];
			const near = xm - x1;
			const far = x2 - xm;
			for (const b2 of [0.15, 0.3, 0.5, 0.75, 0.85, 0.9]) {
				for (const b3 of [0.04, 0.08, 0.15, 0.3, 0.5]) {
					// Keep the control polygon moving right: no kink at the card.
					if (b2 + b3 > 1) continue;
					const key = `${xm}|${ym}|${b2}|${b3}`;
					const second: Cubic = [
						mid,
						[xm + b2 * far, ym],
						[x2 - b3 * far, y2],
						end,
					];
					const points = sampleCubics([second]);
					secondLegClear.set(key, curveIsClear(points, scene) ? points : null);
					if (!secondLegClear.get(key)) continue;
					for (const ya of [ym, y1]) {
						for (const pull of startPulls(ya, y1, near)) {
							for (const b1 of [0.3, 0.55, 0.75, 0.9]) {
								const first: Cubic = [
									start,
									[x1 + pull, ya],
									[xm - b1 * near, ym],
									mid,
								];
								if (first[2][0] <= first[1][0]) continue;
								const firstPoints = sampleCubics([first]);
								if (!curveIsClear(firstPoints, scene)) continue;
								consider(
									[first, second],
									[...firstPoints, ...(secondLegClear.get(key) ?? []).slice(1)],
								);
							}
						}
					}
				}
			}
		}
	}
	return best == null ? null : { curves: best, cost: bestCost };
}

/**
 * Leader from the nearest highlight segment to the laid-out card's left
 * midpoint, drawn as a smooth cubic that arrives at the card heading right.
 * Multi-line highlights pick the rect closest to the card (not the envelope
 * mid). Returns an SVG path `d` in screen-space pixels, or null when
 * undrawable.
 *
 * Without `obstacles` it is one S-shaped cubic. With the page's layout
 * regions the curve never runs through the rest of the attach line or
 * another column: it leaves the word into the leading, a gap or the margin
 * and eases toward the card through free space (see {@link routeConnector}).
 * When nothing is clear only the short stub into the card is drawn.
 */
export function commentConnectorPath(
	rects: readonly PdfAskNormalizedRect[],
	placement: CommentCardPlacement,
	pageWidthPx: number,
	pageHeightPx: number,
	obstacles?: readonly PdfAskNormalizedRect[],
): string | null {
	if (rects.length === 0 || pageWidthPx <= 0 || pageHeightPx <= 0) return null;

	const round = (n: number) => Math.round(n * 100) / 100;
	const y2 = placement.topPx + placement.heightPx / 2;
	const y2Norm = y2 / pageHeightPx;

	let best = rects[0];
	let bestDist = Number.POSITIVE_INFINITY;
	for (const rect of rects) {
		const top = rect.y;
		const bottom = rect.y + rect.h;
		// Distance from the card mid to the closest point inside this segment.
		const clamped = Math.min(Math.max(y2Norm, top), bottom);
		const dist = Math.abs(clamped - y2Norm);
		const right = rect.x + rect.w;
		const bestRight = best.x + best.w;
		if (
			dist < bestDist ||
			(dist === bestDist &&
				(right > bestRight || (right === bestRight && rect.y < best.y)))
		) {
			best = rect;
			bestDist = dist;
		}
	}

	const attachYNorm = Math.min(Math.max(y2Norm, best.y), best.y + best.h);
	const x1 = round((best.x + best.w) * pageWidthPx);
	const y1 = round(attachYNorm * pageHeightPx);
	const xEdge = round(pageWidthPx);
	const x2 = round(pageWidthPx + COMMENT_CARD_GAP_PX);
	const y2Rounded = round(y2);
	const stub = `M ${xEdge} ${y2Rounded} L ${x2} ${y2Rounded}`;
	const dx = x2 - x1;
	if (dx <= 0) return stub;

	const format = (curves: readonly Cubic[]) => {
		let d = `M ${round(curves[0][0][0])} ${round(curves[0][0][1])}`;
		for (const [, c1, c2, p] of curves) {
			d += ` C ${round(c1[0])} ${round(c1[1])} ${round(c2[0])} ${round(c2[1])} ${round(p[0])} ${round(p[1])}`;
		}
		return d;
	};

	if (!obstacles?.length) {
		const k = dx / 2;
		return format([
			[
				[x1, y1],
				[x1 + k, y1],
				[x2 - k, y2Rounded],
				[x2, y2Rounded],
			],
		]);
	}

	const scenes: { boxes: ConnectorBox[]; scene: ConnectorScene }[] = [];
	for (const pad of CONNECTOR_PADS_PX) {
		const boxes = connectorBoxes(obstacles, pageWidthPx, pageHeightPx, pad);
		if (boxes.length === 0) return format(directCurve(x1, y1, x2, y2Rounded));
		const origin = boxes.filter((box) => insideBox(box, x1, y1));
		scenes.push({
			boxes,
			scene: {
				others: boxes.filter((box) => !origin.includes(box)),
				origin,
				lineBand: attachLineBand(
					obstacles,
					best,
					x1,
					y1,
					pageWidthPx,
					pageHeightPx,
					pad,
				),
				x1,
				y1,
				pageHeightPx,
			},
		});
	}
	// A slightly tighter pad with one clear cubic beats a roomier pad that
	// can only do a two-cubic staircase.
	for (const { boxes, scene } of scenes) {
		const route = routeConnector(scene, boxes, x2, y2Rounded, "single");
		if (route) return format(route.curves);
	}
	// Search every pad for doubles and keep the cheapest: a tighter pad
	// that can use the gap just above a column beats a roomier pad that
	// only has room at the page-top mid.
	let bestDouble: Cubic[] | null = null;
	let bestCost = Number.POSITIVE_INFINITY;
	for (const { boxes, scene } of scenes) {
		const route = routeConnector(scene, boxes, x2, y2Rounded, "double");
		if (route && route.cost < bestCost) {
			bestDouble = route.curves;
			bestCost = route.cost;
		}
	}
	if (bestDouble) return format(bestDouble);
	return stub;
}

function directCurve(x1: number, y1: number, x2: number, y2: number): Cubic[] {
	const k = (x2 - x1) / 2;
	return [
		[
			[x1, y1],
			[x1 + k, y1],
			[x2 - k, y2],
			[x2, y2],
		],
	];
}

/** Pin placement for a note editor's boxes; null when the draft has none. */
function pinForNote(rects: PdfAskNormalizedRect[]): PinPlacement | null {
	return rects.length ? pinFromRects(rects) : null;
}

/** Where the gutter draws a pin (it defaults an unset side to the right). */
function pinPlacement(pin: SelectionPin): PinPlacement {
	return { x: pin.x, y: pin.y, side: pin.side ?? "right" };
}

/**
 * CSS box of a card hanging from a pin: held by its top edge, or by its bottom
 * edge when it has to grow upward.
 */
function anchoredBox({
	leftPx,
	widthPx,
	topPx,
	bottomPx,
}: AnchoredCardPlacement) {
	return {
		left: leftPx,
		width: widthPx,
		...(topPx != null ? { top: topPx } : { bottom: bottomPx }),
	};
}

type CommentCardProps = {
	inset?: boolean;
	item: PageAnnotationComment;
	/** Rail slot. Ignored while `anchored` is set. */
	topPx: number;
	/** Visible slot. Taller notes scroll inside this height. */
	maxHeightPx: number;
	/** Open from the note's pin instead of taking a rail slot. */
	anchored?: AnchoredCardPlacement | null;
	editing: boolean;
	wikiTarget: string | null;
	hovered: boolean;
	/** Report the rendered card height so stacking uses real sizes. */
	onMeasure: (id: string, heightPx: number) => void;
	onOpen: (comment: PageAnnotationComment) => void;
	onSave: (comment: PageAnnotationComment, text: string) => void;
	onCancel: () => void;
	onDelete: (comment: PageAnnotationComment) => void;
	onCopyLink: (comment: PageAnnotationComment) => void;
	onCopyEmbed: (comment: PageAnnotationComment) => void;
	onAddToChat: (comment: PageAnnotationComment) => void;
	onHover: (comment: PageAnnotationComment) => void;
	onLeave: () => void;
};

/** Shape glyph at the top of a card: crop for visual notes, color bar / dot. */
function MarkerGlyph({
	kind,
	color,
	shape,
}: Pick<PageAnnotationComment, "kind" | "color" | "shape">) {
	if (kind === "visual") {
		return <Crop className="size-2.5 text-muted-foreground" aria-hidden />;
	}
	if (shape === "underline") {
		return (
			<Underline
				className="size-3"
				style={{ color: HIGHLIGHT_HEX[color] }}
				aria-hidden
			/>
		);
	}
	return (
		<span
			className={cn("block size-2 rounded-full", swatchColorClass(color))}
			aria-hidden
		/>
	);
}

const CommentCard = memo(function CommentCard({
	inset,
	item,
	topPx,
	maxHeightPx,
	anchored = null,
	editing,
	wikiTarget,
	hovered,
	onMeasure,
	onOpen,
	onSave,
	onCancel,
	onDelete,
	onCopyLink,
	onCopyEmbed,
	onAddToChat,
	onHover,
	onLeave,
}: CommentCardProps) {
	const { t } = useTranslation("viewer");
	const rootRef = useRef<HTMLDivElement>(null);
	const bodyRef = useRef<HTMLDivElement>(null);
	const editorHandleRef = useRef<CommentMarkdownEditorHandle | null>(null);
	const cancelledRef = useRef(false);
	const itemRef = useRef(item);
	itemRef.current = item;
	const onSaveRef = useRef(onSave);
	onSaveRef.current = onSave;
	const onCancelRef = useRef(onCancel);
	onCancelRef.current = onCancel;
	const draftRef = useRef(item.comment);
	const commentSeedRef = useRef(item.comment);
	commentSeedRef.current = item.comment;
	// True once the editable itself has taken focus this edit session. WebKit
	// fires a queued focusout when the focused view body is swapped out for the
	// editor; until the editable focuses, any blur is that swap, not a click-away.
	const editorFocusedRef = useRef(false);
	const { isBlockedByIme } = useImeGuard();

	// The WYSIWYG editor reads back as Markdown at commit points; blur races
	// fall back to the last onChange draft (seeded with the stored comment).
	const readDraft = useCallback(
		() => editorHandleRef.current?.getMarkdown() ?? draftRef.current,
		[],
	);

	// Reset the commit guard each time editing opens.
	useLayoutEffect(() => {
		if (!editing) return;
		cancelledRef.current = false;
		editorFocusedRef.current = false;
		draftRef.current = commentSeedRef.current;
	}, [editing]);

	// Report the note's natural height, including lines the slot scrolls away.
	// The clamped border box is shorter than that text; feeding it back into
	// layout lets the next card move up and cover the middle of the note.
	// `editing` swaps that child, so the observer has to attach again.
	// biome-ignore lint/correctness/useExhaustiveDependencies: view/edit swap replaces the measured child
	useLayoutEffect(() => {
		const body = bodyRef.current;
		if (!body) return;
		let last = -1;
		const report = () => {
			const content = body.firstElementChild;
			const surface = body.parentElement;
			if (!(content instanceof HTMLElement) || !surface) return;
			const scrollerStyle = getComputedStyle(body);
			const surfaceStyle = getComputedStyle(surface);
			const chrome =
				Number.parseFloat(scrollerStyle.paddingTop) +
				Number.parseFloat(scrollerStyle.paddingBottom) +
				Number.parseFloat(scrollerStyle.borderTopWidth) +
				Number.parseFloat(scrollerStyle.borderBottomWidth) +
				Number.parseFloat(surfaceStyle.paddingTop) +
				Number.parseFloat(surfaceStyle.paddingBottom) +
				Number.parseFloat(surfaceStyle.borderTopWidth) +
				Number.parseFloat(surfaceStyle.borderBottomWidth);
			const height = Math.ceil(content.offsetHeight + chrome);
			if (height > 0 && height !== last) {
				last = height;
				onMeasure(item.id, height);
			}
		};
		report();
		const observer = new ResizeObserver(report);
		observer.observe(body);
		const content = body.firstElementChild;
		if (content) observer.observe(content);
		return () => observer.disconnect();
	}, [editing, item.id, onMeasure]);

	// Page virtualization unmounts the card if the user scrolls away — treat
	// dirty drafts like blur and commit. Skip no-op saves so React StrictMode's
	// fake unmount doesn't close a freshly opened editor. Serialize output is
	// normalized (trailing newline etc.), so compare without edge whitespace.
	useEffect(() => {
		if (!editing) return;
		return () => {
			if (cancelledRef.current) return;
			if (draftRef.current.trim() === commentSeedRef.current.trim()) return;
			onSaveRef.current(itemRef.current, draftRef.current);
		};
	}, [editing]);

	const commit = (text: string) => {
		cancelledRef.current = true;
		draftRef.current = text;
		onSave(item, text);
	};

	const cancel = () => {
		cancelledRef.current = true;
		onCancel();
	};

	// Clicking the page does not always blur the editor. A new empty note
	// should disappear on that click; typed text still commits.
	useEffect(() => {
		if (!editing) return;
		const onPointerDown = (event: PointerEvent) => {
			const current = itemRef.current;
			if (!current.isNew || cancelledRef.current) return;
			const target = event.target as Node | null;
			if (
				!target ||
				rootRef.current?.contains(target) ||
				editorHandleRef.current?.ownsEquationPopover(target)
			)
				return;
			const text = readDraft();
			if (!text.trim()) {
				cancelledRef.current = true;
				onCancelRef.current();
				return;
			}
			cancelledRef.current = true;
			draftRef.current = text;
			onSaveRef.current(current, text);
		};
		document.addEventListener("pointerdown", onPointerDown, true);
		return () => {
			document.removeEventListener("pointerdown", onPointerDown, true);
		};
	}, [editing, readDraft]);

	return (
		<div
			ref={rootRef}
			data-pdf-chrome
			data-comment-card
			className={cn(
				"group pointer-events-auto absolute",
				editing || hovered ? "z-[6]" : "hover:z-[7]",
			)}
			style={
				anchored
					? anchoredBox(anchored)
					: {
							...(inset
								? { right: COMMENT_CARD_GAP_PX }
								: { left: `calc(100% + ${COMMENT_CARD_GAP_PX}px)` }),
							top: topPx,
							width: COMMENT_CARD_WIDTH_PX,
						}
			}
			onPointerEnter={() => onHover(item)}
			onPointerLeave={onLeave}
		>
			<div
				className={cn(
					COMMENT_CARD_SURFACE_CLASS,
					editing
						? "border-primary/60 bg-background/92 ring-1 ring-primary/60 dark:border-primary/60"
						: hovered
							? "bg-background/92 ring-1 ring-primary/60"
							: "",
				)}
			>
				{/* biome-ignore lint/a11y/noStaticElementInteractions: blur/pointer isolation for the in-place editor */}
				<div
					ref={bodyRef}
					className="agentero-scroll w-full overflow-auto overscroll-contain rounded-[inherit] px-2.5 py-2 text-left"
					// The slot includes the surface's top and bottom 1px borders.
					style={{ maxHeight: Math.max(0, maxHeightPx - 2) }}
					onPointerDown={(e) => e.stopPropagation()}
					onBlur={
						editing
							? (e) => {
									const next = e.relatedTarget as Node | null;
									if (
										next &&
										(e.currentTarget.contains(next) ||
											rootRef.current?.contains(next) ||
											editorHandleRef.current?.ownsEquationPopover(next))
									) {
										return;
									}
									// Ignore the view→edit swap: WebKit queues a focusout
									// when the focused view body unmounts. It is not a
									// click-away until the editable has focus and focus has
									// actually left the card.
									if (!editorFocusedRef.current) return;
									// Focus can already be in the portal without a relatedTarget.
									const active = document.activeElement;
									if (
										rootRef.current?.contains(active) ||
										editorHandleRef.current?.ownsEquationPopover(active)
									) {
										return;
									}
									if (cancelledRef.current) return;
									const text = readDraft();
									if (item.isNew && !text.trim()) {
										cancel();
										return;
									}
									commit(text);
								}
							: undefined
					}
				>
					{editing ? (
						<div className="block w-full text-left">
							<MarkerGlyph
								kind={item.kind}
								color={item.color}
								shape={item.shape}
							/>
							<CommentMarkdownEditor
								initialValue={item.comment}
								placeholder={t("annotations.placeholder")}
								ariaLabel={t("annotations.editorLabel")}
								className="comment-md mt-1 w-full overflow-y-auto break-words text-sm leading-relaxed text-foreground/80"
								handleRef={editorHandleRef}
								onChange={(markdown) => {
									draftRef.current = markdown;
								}}
								onFocus={() => {
									editorFocusedRef.current = true;
								}}
								onKeyDown={(e) => {
									e.stopPropagation();
									if (e.key === "Escape") {
										e.preventDefault();
										cancel();
										return;
									}
									if (
										e.key === "Enter" &&
										(e.metaKey || e.ctrlKey) &&
										!isBlockedByIme(e)
									) {
										e.preventDefault();
										commit(readDraft());
									}
								}}
							/>
						</div>
					) : (
						// biome-ignore lint/a11y/useSemanticElements: a native <button> cannot wrap the blockquote/p flow content
						<div
							role="button"
							tabIndex={0}
							className="block w-full cursor-text text-left outline-none focus-visible:ring-1 focus-visible:ring-ring"
							onClick={(e) => {
								e.stopPropagation();
								if ((e.target as Element).closest("a, button")) return;
								onOpen(item);
							}}
							onKeyDown={(e) => {
								if (e.target !== e.currentTarget) return;
								if (e.key === "Enter" || e.key === " ") {
									e.preventDefault();
									onOpen(item);
								}
							}}
						>
							<MarkerGlyph
								kind={item.kind}
								color={item.color}
								shape={item.shape}
							/>
							{item.elementKinds && item.elementKinds.length > 1 ? (
								<p className="mt-1 text-caption text-muted-foreground/80">
									{t("annotations.groupedElements", {
										count: item.elementKinds.length,
									})}
								</p>
							) : null}
							{item.kind === "visual" && item.quote.trim() ? (
								<blockquote className="mt-1 line-clamp-2 border-border/70 border-l-2 pl-2 text-muted-foreground text-xs leading-relaxed">
									{item.quote}
								</blockquote>
							) : null}
							<div
								className={cn(
									"mt-1 break-words text-sm leading-relaxed",
									item.comment.trim()
										? "text-foreground/80"
										: "text-muted-foreground/70",
								)}
							>
								{item.comment.trim() ? (
									<MessageResponse className="comment-md text-sm leading-relaxed [&_table]:min-w-max">
										{withEditorLineBreaks(item.comment)}
									</MessageResponse>
								) : (
									t("annotations.placeholder")
								)}
							</div>
							{item.messages && item.messages.length > 0 ? (
								<div className="mt-1.5 space-y-1 border-t border-border/40 pt-1.5">
									{item.messages.map((m) => (
										<p
											key={m.id}
											className={cn(
												"whitespace-pre-wrap break-words text-caption leading-relaxed",
												m.role === "assistant"
													? "text-muted-foreground"
													: "text-foreground/80",
											)}
										>
											{m.content}
										</p>
									))}
								</div>
							) : null}
						</div>
					)}
				</div>
			</div>
			<div
				className={cn(
					COMMENT_ACTION_BAR_CLASS,
					// A card hanging below its pin puts the bar underneath: above
					// the card is the pill, which the gutter paints on top.
					anchored?.topPx != null && "top-full bottom-auto",
					editing
						? "opacity-0 group-hover:opacity-100"
						: "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100",
				)}
			>
				{wikiTarget ? (
					<>
						<Tooltip>
							<TooltipTrigger asChild>
								<QuietIconButton
									aria-label={t("annotations.copyLink")}
									onClick={(e) => {
										e.stopPropagation();
										onCopyLink(item);
									}}
								>
									<Link2 className="size-3.5" />
								</QuietIconButton>
							</TooltipTrigger>
							<TooltipContent>{t("annotations.copyLink")}</TooltipContent>
						</Tooltip>
						<Tooltip>
							<TooltipTrigger asChild>
								<QuietIconButton
									aria-label={t("annotations.copyEmbed")}
									onClick={(e) => {
										e.stopPropagation();
										onCopyEmbed(item);
									}}
								>
									<span className="font-mono text-caption leading-none">
										![[
									</span>
								</QuietIconButton>
							</TooltipTrigger>
							<TooltipContent>{t("annotations.copyEmbed")}</TooltipContent>
						</Tooltip>
					</>
				) : null}
				<Tooltip>
					<TooltipTrigger asChild>
						<QuietIconButton
							aria-label={t("pdfExplain.addToSidebarChat")}
							onClick={(e) => {
								e.stopPropagation();
								onAddToChat(item);
							}}
						>
							<MessageSquarePlus className="size-3.5" />
						</QuietIconButton>
					</TooltipTrigger>
					<TooltipContent>{t("pdfExplain.addToSidebarChat")}</TooltipContent>
				</Tooltip>
				<Tooltip>
					<TooltipTrigger asChild>
						<QuietIconButton
							tone="destructive"
							aria-label={t("annotations.delete")}
							onClick={(e) => {
								e.stopPropagation();
								cancelledRef.current = true;
								onDelete(item);
							}}
						>
							<Trash2 className="size-3.5" />
						</QuietIconButton>
					</TooltipTrigger>
					<TooltipContent>{t("annotations.delete")}</TooltipContent>
				</Tooltip>
			</div>
		</div>
	);
});

type SelectionCommentAffordanceProps = {
	inset?: boolean;
	draft: SelectionCommentDraft;
	pageHeightPx: number;
	/** Opens from the new note's pin; null falls back to the page's right edge. */
	placement: AnchoredCardPlacement | null;
	onCommit: (comment: string) => void;
	onActiveChange?: (active: boolean) => void;
	/** Dismiss the sticky draft (Escape with empty text). */
	onDismiss?: () => void;
};

/**
 * Selection note editor opened explicitly from the floating toolbar. It opens
 * where the note's pin will sit, so the reader writes next to the selection;
 * the saved note only then joins the rail (or becomes the pin).
 */
const SelectionCommentAffordance = memo(function SelectionCommentAffordance({
	inset,
	draft,
	pageHeightPx,
	placement,
	onCommit,
	onActiveChange,
	onDismiss,
}: SelectionCommentAffordanceProps) {
	const { t } = useTranslation("viewer");
	const rootRef = useRef<HTMLDivElement>(null);
	const editorHandleRef = useRef<CommentMarkdownEditorHandle | null>(null);
	const committedRef = useRef(false);
	const onCommitRef = useRef(onCommit);
	onCommitRef.current = onCommit;
	const onActiveChangeRef = useRef(onActiveChange);
	onActiveChangeRef.current = onActiveChange;
	const onDismissRef = useRef(onDismiss);
	onDismissRef.current = onDismiss;
	const aliveRef = useRef(true);
	const closingRef = useRef(false);
	const { isBlockedByIme } = useImeGuard();
	const kind = draft.visualRegion ? "visual" : "highlight";

	// Without a selection box the card hugs the right edge; this estimate only
	// keeps it inside the page while the draft is short.
	const clampHeightPx = estimateCommentCardHeight(
		{
			id: "__selection-draft__",
			pageIndex: draft.page - 1,
			anchorY: draft.anchorY,
			rects: [],
			quote: draft.quote,
			comment: "",
			color: DEFAULT_HIGHLIGHT_COLOR,
			kind,
			linkAlias: null,
		},
		true,
	);
	const edgeTopPx = Math.max(
		0,
		Math.min(draft.anchorY * pageHeightPx, pageHeightPx - clampHeightPx),
	);
	const style = placement
		? { ...anchoredBox(placement), maxHeight: placement.maxHeightPx }
		: {
				...(inset
					? { right: COMMENT_CARD_GAP_PX }
					: { left: `calc(100% + ${COMMENT_CARD_GAP_PX}px)` }),
				top: edgeTopPx,
				width: ANCHORED_CARD_WIDTH_PX,
				maxHeight: DRAFT_CARD_MAX_HEIGHT_PX,
			};

	const commit = useCallback((text: string) => {
		if (committedRef.current) return;
		const trimmed = text.trim();
		if (!trimmed) return;
		committedRef.current = true;
		closingRef.current = true;
		onActiveChangeRef.current?.(false);
		onCommitRef.current(trimmed);
	}, []);

	// Keep the latest serialized draft for blur / click-away commits.
	const draftRef = useRef("");
	const readDraft = useCallback(
		() => editorHandleRef.current?.getMarkdown() ?? draftRef.current,
		[],
	);

	useEffect(() => {
		aliveRef.current = true;
		onActiveChangeRef.current?.(true);
		return () => {
			aliveRef.current = false;
			onActiveChangeRef.current?.(false);
		};
	}, []);

	// Clicking outside the note (e.g. anywhere on the PDF page) commits typed
	// text or drops an empty draft. Chrome elements (like the selection toolbar)
	// do not trigger dismissal.
	useEffect(() => {
		const onPointerDown = (event: PointerEvent) => {
			const target = event.target;
			if (
				!(target instanceof Node) ||
				rootRef.current?.contains(target) ||
				editorHandleRef.current?.ownsEquationPopover(target)
			) {
				return;
			}
			if ((target as Element).closest?.("[data-pdf-chrome]")) {
				return;
			}
			const text = readDraft().trim();
			closingRef.current = true;
			if (text) {
				commit(text);
			} else {
				onDismissRef.current?.();
			}
			editorHandleRef.current?.blur();
		};
		document.addEventListener("pointerdown", onPointerDown, true);
		return () => {
			document.removeEventListener("pointerdown", onPointerDown, true);
		};
	}, [commit, readDraft]);

	return (
		// biome-ignore lint/a11y/useSemanticElements: hosts the note editor; native <button> cannot wrap it
		<div
			ref={rootRef}
			role="group"
			aria-label={t("selection.note")}
			data-pdf-chrome
			data-selection-comment=""
			data-comment-card
			className={cn(
				COMMENT_DRAFT_SURFACE_CLASS,
				"z-[7] flex flex-col border-primary/60 bg-background/92 ring-1 ring-primary/60 dark:border-primary/60",
			)}
			style={style}
			onPointerDown={(e) => {
				// Page-local hit: stop EmbedPDF from treating this as click-away
				// before the editor can take focus. Do not preventDefault.
				e.stopPropagation();
			}}
		>
			<div className="shrink-0 px-2.5 pt-2">
				<MarkerGlyph
					kind={kind}
					color={DEFAULT_HIGHLIGHT_COLOR}
					shape={draft.shape}
				/>
			</div>
			{/* The cap is the card's: the editor keeps growing until the reading
			    area runs out, then this box scrolls instead of the card moving. */}
			<div className="agentero-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-2.5 pt-1 pb-2">
				<CommentMarkdownEditor
					initialValue=""
					placeholder={t("annotations.placeholder")}
					ariaLabel={t("annotations.editorLabel")}
					className="comment-md min-h-15 w-full break-words text-sm leading-relaxed text-foreground/80"
					handleRef={editorHandleRef}
					onChange={(markdown) => {
						draftRef.current = markdown;
					}}
					onBlur={(e) => {
						if (!aliveRef.current || closingRef.current) return;
						const next = e.relatedTarget as Node | null;
						if (
							next &&
							(rootRef.current?.contains(next) ||
								editorHandleRef.current?.ownsEquationPopover(next))
						)
							return;
						const active = document.activeElement;
						if (
							rootRef.current?.contains(active) ||
							editorHandleRef.current?.ownsEquationPopover(active)
						) {
							return;
						}
						const text = readDraft();
						if (text.trim()) {
							commit(text);
							return;
						}
						closingRef.current = true;
						onDismissRef.current?.();
					}}
					onFocus={() => {
						onActiveChangeRef.current?.(true);
					}}
					onKeyDown={(e) => {
						e.stopPropagation();
						if (e.key === "Escape") {
							e.preventDefault();
							closingRef.current = true;
							onActiveChangeRef.current?.(false);
							onDismissRef.current?.();
							return;
						}
						if (
							e.key === "Enter" &&
							(e.metaKey || e.ctrlKey) &&
							!isBlockedByIme(e)
						) {
							e.preventDefault();
							commit(readDraft());
						}
					}}
				/>
			</div>
		</div>
	);
});

export const CommentCardsLayer = memo(function CommentCardsLayer({
	inset = false,
	display = "rail",
	annotatePins,
	items,
	pageWidthPx,
	pageHeightPx,
	connectorObstacles,
	editingId,
	wikiTarget,
	hoveredId,
	selectionDraft = null,
	onCommitSelectionComment,
	onSelectionCommentActiveChange,
	onDismissSelectionComment,
	onOpen,
	onSave,
	onCancel,
	onDelete,
	onCopyLink,
	onCopyEmbed,
	onAddToChat,
	onHover,
	onLeave,
}: CommentCardsLayerProps) {
	const gutter = display === "gutter";
	// Inset and gutter cards are the only visible one on their page, so the
	// pointer must be able to leave the highlight and still reach the card.
	const keepsHovered = inset || gutter;
	const [retainedHoverId, setRetainedHoverId] = useState<string | null>(null);
	const [measuredHeights, setMeasuredHeights] = useState<
		ReadonlyMap<string, number>
	>(() => new Map());
	const handleMeasure = useCallback((id: string, heightPx: number) => {
		setMeasuredHeights((prev) => {
			if (prev.get(id) === heightPx) return prev;
			const next = new Map(prev);
			next.set(id, heightPx);
			return next;
		});
	}, []);
	// Cap card height to the reading viewport so a short window / pane scrolls
	// the card body instead of clipping it against the chrome around it. The
	// same box decides which side of a pin an anchored card opens on.
	const rootRef = useRef<HTMLDivElement>(null);
	const hasCards = items.length > 0 || Boolean(selectionDraft);
	// The card opening from a pin right now: the draft, the edited note, or the
	// hovered one. A new one re-measures; a scroll under an open one must not
	// flip it to the other side of its pin.
	const anchoredKey = selectionDraft
		? "draft"
		: keepsHovered
			? (editingId ?? hoveredId ?? retainedHoverId)
			: null;
	const [readingArea, setReadingArea] = useState<ReadingAreaView | null>(null);
	// biome-ignore lint/correctness/useExhaustiveDependencies: page width / height are the re-measure trigger
	useLayoutEffect(() => {
		if (!hasCards) return;
		const el = rootRef.current;
		if (!el) return;
		const scroller = el.closest("[data-pdf-viewport]");
		if (!scroller) return;
		const measure = () => {
			const view = scroller.getBoundingClientRect();
			const page = el.getBoundingClientRect();
			const next: ReadingAreaView = {
				height: scroller.clientHeight,
				top: view.top - page.top,
				bottom: view.bottom - page.top,
			};
			setReadingArea((prev) =>
				prev &&
				prev.height === next.height &&
				prev.top === next.top &&
				prev.bottom === next.bottom
					? prev
					: next,
			);
		};
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(scroller);
		return () => observer.disconnect();
	}, [hasCards, anchoredKey, pageWidthPx, pageHeightPx]);
	const cardMaxHeightPx = Math.max(
		COMMENT_CARD_MIN_HEIGHT_PX,
		Math.min(
			COMMENT_CARD_MAX_HEIGHT_PX,
			(readingArea?.height ?? Number.POSITIVE_INFINITY) -
				COMMENT_VIEWPORT_MARGIN_PX * 2,
		),
	);
	// Reading-area edges an anchored card keeps clear of, in page px.
	const anchorViewport = useMemo(
		() =>
			readingArea && {
				top: readingArea.top + COMMENT_VIEWPORT_MARGIN_PX,
				bottom: readingArea.bottom - COMMENT_VIEWPORT_MARGIN_PX,
			},
		[readingArea],
	);
	useEffect(() => {
		if (!keepsHovered) return;
		if (hoveredId) {
			setRetainedHoverId(hoveredId);
			return;
		}
		// Let the pointer travel from the source highlight or pin into the card;
		// too short a window makes the card vanish on the way.
		const timer = setTimeout(
			() => setRetainedHoverId(null),
			HOVER_RETENTION_MS,
		);
		return () => clearTimeout(timer);
	}, [keepsHovered, hoveredId]);
	// Stacking depends only on items / page height / the edited card; hover
	// re-renders (hoveredId flips) must not redo layout for the whole rail.
	const laid = useMemo(
		() =>
			layoutCommentCards(
				items,
				pageHeightPx,
				editingId,
				measuredHeights,
				cardMaxHeightPx,
			),
		[items, pageHeightPx, editingId, measuredHeights, cardMaxHeightPx],
	);
	const byId = useMemo(
		() => new Map(items.map((item) => [item.id, item])),
		[items],
	);
	// Gutter cards hang from their note's pin. A pin the gutter has not placed
	// yet (a brand-new note) falls back to the same rule over its own boxes, so
	// a gutter card never ends up in the column that mode removed.
	const anchoredById = useMemo(() => {
		if (!gutter) return null;
		const placements = new Map<string, AnchoredCardPlacement>();
		for (const item of items) {
			const placed = annotatePins?.find(
				(candidate) => candidate.id === item.id,
			);
			placements.set(
				item.id,
				placeAnchoredCard({
					pin: placed ? pinPlacement(placed) : pinFromRects(item.rects),
					pageWidthPx,
					pageHeightPx,
					maxHeightPx: cardMaxHeightPx,
					viewport: anchorViewport,
					reservePx: COMMENT_ACTION_BAR_PX,
				}),
			);
		}
		return placements;
	}, [
		gutter,
		items,
		annotatePins,
		pageWidthPx,
		pageHeightPx,
		cardMaxHeightPx,
		anchorViewport,
	]);
	const draftPlacement = useMemo(() => {
		if (!selectionDraft) return null;
		const pin = selectionDraft.pin ?? pinForNote(selectionDraft.rects ?? []);
		if (!pin) return null;
		return placeAnchoredCard({
			pin,
			pageWidthPx,
			pageHeightPx,
			maxHeightPx: DRAFT_CARD_MAX_HEIGHT_PX,
			viewport: anchorViewport,
		});
	}, [selectionDraft, pageWidthPx, pageHeightPx, anchorViewport]);
	if (!items.length && !selectionDraft) return null;
	const hoveredPlacement = hoveredId
		? (laid.find((pos) => pos.id === hoveredId) ?? null)
		: null;
	const hoveredItem = hoveredId ? (byId.get(hoveredId) ?? null) : null;
	// An anchored card touches its note, so only the rail draws a leader.
	const connectorD =
		!keepsHovered && hoveredItem && hoveredPlacement
			? commentConnectorPath(
					hoveredItem.rects,
					hoveredPlacement,
					pageWidthPx,
					pageHeightPx,
					connectorObstacles,
				)
			: null;
	const svgWidth = pageWidthPx + COMMENT_CARD_GAP_PX + COMMENT_CARD_WIDTH_PX;

	return (
		// Above translated glyphs (also z-6, mounted earlier) so the rail stays visible.
		<div
			ref={rootRef}
			className="pointer-events-none absolute top-0 left-0 z-[6] overflow-visible"
			style={{
				width: pageWidthPx,
				height: pageHeightPx,
			}}
		>
			{connectorD ? (
				// Decorative hover leader; announced via the card / hit-target labels.
				// biome-ignore lint/a11y/noSvgWithoutTitle: purely visual connector
				<svg
					aria-hidden
					focusable="false"
					className="pointer-events-none absolute top-0 left-0 overflow-visible"
					width={svgWidth}
					height={pageHeightPx}
					viewBox={`0 0 ${svgWidth} ${pageHeightPx}`}
				>
					<path
						d={connectorD}
						fill="none"
						className="stroke-foreground/40"
						strokeWidth={1}
						strokeLinecap="round"
						strokeLinejoin="round"
					/>
				</svg>
			) : null}
			<TooltipProvider delayDuration={200}>
				{laid.map((pos) => {
					const item = byId.get(pos.id);
					if (!item) return null;
					if (
						keepsHovered &&
						item.id !== editingId &&
						item.id !== hoveredId &&
						item.id !== retainedHoverId &&
						!item.isNew
					)
						return null;
					const anchored = anchoredById?.get(item.id) ?? null;
					return (
						<CommentCard
							inset={inset}
							key={item.id}
							item={item}
							topPx={pos.topPx}
							maxHeightPx={
								anchored
									? Math.min(pos.heightPx, anchored.maxHeightPx)
									: pos.heightPx
							}
							anchored={anchored}
							editing={item.id === editingId}
							wikiTarget={wikiTarget}
							hovered={item.id === hoveredId}
							onMeasure={handleMeasure}
							onOpen={onOpen}
							onSave={onSave}
							onCancel={onCancel}
							onDelete={onDelete}
							onCopyLink={onCopyLink}
							onCopyEmbed={onCopyEmbed}
							onAddToChat={onAddToChat}
							onHover={onHover}
							onLeave={onLeave}
						/>
					);
				})}
				{selectionDraft && onCommitSelectionComment ? (
					<SelectionCommentAffordance
						inset={inset}
						draft={selectionDraft}
						pageHeightPx={pageHeightPx}
						placement={draftPlacement}
						onCommit={onCommitSelectionComment}
						onActiveChange={onSelectionCommentActiveChange}
						onDismiss={onDismissSelectionComment}
					/>
				) : null}
			</TooltipProvider>
		</div>
	);
});
