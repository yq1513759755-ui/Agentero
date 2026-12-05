import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/components/viewer/pdf/layers/comment-markdown-editor", () => ({
	CommentMarkdownEditor: () => null,
}));

import {
	COMMENT_CARD_GAP_PX,
	CommentCardsLayer,
	commentConnectorPath,
	layoutCommentCards,
} from "@/components/viewer/pdf/layers/comment-cards-layer";
import type { PageAnnotationComment } from "@/components/viewer/pdf/types";

function comment(
	id: string,
	anchorY: number,
	text = "note",
	kind: PageAnnotationComment["kind"] = "highlight",
): PageAnnotationComment {
	return {
		id,
		pageIndex: 0,
		anchorY,
		rects: [{ x: 0.1, y: anchorY, w: 0.4, h: 0.02 }],
		quote: kind === "visual" ? "" : "quoted text",
		comment: text,
		color: "yellow",
		kind,
		linkAlias: null,
	};
}

describe("PDF comment rail keeps a fixed UI size", () => {
	it("lays out the rail in screen pixels without scaling the layer", () => {
		const html = renderToStaticMarkup(
			createElement(CommentCardsLayer, {
				items: [comment("c1", 0.5)],
				pageWidthPx: 600,
				pageHeightPx: 800,
				editingId: null,
				wikiTarget: null,
				hoveredId: null,
				onOpen: vi.fn(),
				onSave: vi.fn(),
				onCancel: vi.fn(),
				onDelete: vi.fn(),
				onCopyLink: vi.fn(),
				onCopyEmbed: vi.fn(),
				onAddToChat: vi.fn(),
				onHover: vi.fn(),
				onLeave: vi.fn(),
			}),
		);
		// The rail box equals the rendered page box; zoom rescales nothing.
		expect(html).toContain("width:600px");
		expect(html).toContain("height:800px");
		expect(html).not.toContain("zoom:");
		expect(html).not.toContain("transform:scale(");
	});
});

describe("layoutCommentCards", () => {
	it("returns an empty layout for no comments", () => {
		expect(layoutCommentCards([], 800)).toEqual([]);
	});

	it("anchors each card at its highlight height", () => {
		const laid = layoutCommentCards([comment("a", 0.25)], 800);
		expect(laid).toHaveLength(1);
		expect(laid[0].id).toBe("a");
		expect(laid[0].topPx).toBeCloseTo(200);
		expect(laid[0].heightPx).toBeGreaterThan(0);
	});

	it("sorts by anchorY regardless of input order", () => {
		const laid = layoutCommentCards(
			[comment("b", 0.6), comment("a", 0.2)],
			800,
		);
		expect(laid.map((c) => c.id)).toEqual(["a", "b"]);
	});

	it("nudges overlapping cards down with a gap", () => {
		const laid = layoutCommentCards(
			[comment("a", 0.3), comment("b", 0.31)],
			800,
		);
		const [a, b] = laid;
		expect(b.topPx).toBeGreaterThanOrEqual(a.topPx + a.heightPx + 8);
	});

	it("keeps spaced cards at their anchors when they fit", () => {
		const laid = layoutCommentCards(
			[comment("a", 0.1), comment("b", 0.6)],
			800,
		);
		expect(laid[0].topPx).toBeCloseTo(80);
		expect(laid[1].topPx).toBeCloseTo(480);
	});

	it("lifts a card whose anchor would overflow the page bottom", () => {
		const laid = layoutCommentCards([comment("a", 0.95)], 800);
		expect(laid[0].topPx).toBeLessThan(0.95 * 800);
		expect(laid[0].topPx + laid[0].heightPx).toBeLessThanOrEqual(800);
	});

	it("clamps the stack into the page bottom", () => {
		const pageHeight = 800;
		const laid = layoutCommentCards(
			[comment("a", 0.95), comment("b", 0.97), comment("c", 0.99)],
			pageHeight,
		);
		for (const card of laid) {
			expect(card.topPx).toBeGreaterThanOrEqual(0);
			expect(card.topPx + card.heightPx).toBeLessThanOrEqual(pageHeight);
		}
		// Avoidance gap survives the clamp.
		for (let i = 1; i < laid.length; i += 1) {
			expect(laid[i].topPx).toBeGreaterThanOrEqual(
				laid[i - 1].topPx + laid[i - 1].heightPx + 8,
			);
		}
	});

	it("grows the estimated height with longer comments", () => {
		const short = layoutCommentCards([comment("a", 0.2, "short")], 800);
		const long = layoutCommentCards(
			[comment("a", 0.2, "很长的批注".repeat(60))],
			800,
		);
		expect(long[0].heightPx).toBeGreaterThan(short[0].heightPx);
	});

	it("clamps height once the comment exceeds three lines", () => {
		const threeLines = layoutCommentCards(
			[comment("a", 0.2, "x".repeat(200))],
			800,
		);
		const tenLines = layoutCommentCards(
			[comment("a", 0.2, "x".repeat(2000))],
			800,
		);
		expect(tenLines[0].heightPx).toBe(threeLines[0].heightPx);
	});

	it("grows the editing card so the in-place editor has room", () => {
		const item = comment("a", 0.2, "short");
		const viewing = layoutCommentCards([item], 800);
		const editing = layoutCommentCards([item], 800, "a");
		expect(editing[0].heightPx).toBeGreaterThan(viewing[0].heightPx);
	});

	it("lays out visual notes with no quote", () => {
		const laid = layoutCommentCards(
			[comment("v", 0.4, "region note", "visual")],
			800,
		);
		expect(laid).toHaveLength(1);
		expect(laid[0].id).toBe("v");
		expect(laid[0].topPx).toBeCloseTo(320);
		expect(laid[0].heightPx).toBeGreaterThan(0);
	});

	it("grows visual notes that carry an inline conversation preview", () => {
		const withoutMessages = layoutCommentCards(
			[comment("v", 0.4, "note", "visual")],
			800,
		);
		const withMessages = layoutCommentCards(
			[
				{
					...comment("v", 0.4, "note", "visual"),
					messages: [
						{ id: "m1", role: "user" as const, content: "explain this" },
					],
				},
			],
			800,
		);
		expect(withMessages[0]?.heightPx).toBeGreaterThan(
			withoutMessages[0]?.heightPx ?? 0,
		);
	});

	it("prefers a measured height over the layout seed estimate", () => {
		const estimate = layoutCommentCards([comment("a", 0.2)], 800);
		const measured = layoutCommentCards(
			[comment("a", 0.2)],
			800,
			null,
			new Map([["a", 260]]),
		);
		expect(measured[0].heightPx).toBe(260);
		expect(measured[0].heightPx).not.toBe(estimate[0].heightPx);
	});

	it("stacks against measured heights with the avoidance gap", () => {
		const laid = layoutCommentCards(
			[comment("a", 0.3), comment("b", 0.31)],
			800,
			null,
			new Map([
				["a", 200],
				["b", 120],
			]),
		);
		const [a, b] = laid;
		expect(a.heightPx).toBe(200);
		expect(b.topPx).toBeGreaterThanOrEqual(a.topPx + a.heightPx + 8);
		expect(b.topPx + b.heightPx).toBeLessThanOrEqual(800);
	});

	it("keeps the estimate when no measurement exists yet", () => {
		const seed = layoutCommentCards([comment("a", 0.2)], 800);
		const fallback = layoutCommentCards(
			[comment("a", 0.2)],
			800,
			null,
			new Map(),
		);
		expect(fallback[0].heightPx).toBe(seed[0].heightPx);
	});
});

describe("commentConnectorPath", () => {
	const pageW = 600;
	const pageH = 800;

	it("returns null for empty rects", () => {
		expect(
			commentConnectorPath(
				[],
				{ id: "a", topPx: 100, heightPx: 40 },
				pageW,
				pageH,
			),
		).toBeNull();
	});

	it("curves toward the card left midpoint instead of folding at the page edge", () => {
		const rects = [{ x: 0.2, y: 0.1, w: 0.3, h: 0.04 }];
		// Card below the segment → attach at the segment bottom (clamped).
		const placement = { id: "a", topPx: 200, heightPx: 40 };
		const d = commentConnectorPath(rects, placement, pageW, pageH);
		expect(d).toBe(
			`M 300 112 C 454 112 454 220 ${pageW + COMMENT_CARD_GAP_PX} 220`,
		);
		expect(d).not.toContain(" L ");
	});

	it("anchors to the segment nearest the card, not the envelope mid", () => {
		const rects = [
			{ x: 0.1, y: 0.2, w: 0.2, h: 0.02 },
			{ x: 0.15, y: 0.24, w: 0.4, h: 0.02 },
		];
		// Card sits above both lines → nearest is the first segment (y=0.2).
		const placement = { id: "a", topPx: 100, heightPx: 50 };
		const d = commentConnectorPath(rects, placement, pageW, pageH);
		// attach at top of first rect (clamped): y=0.2 → 160; right=0.3 → 180
		expect(d).toBe(
			`M 180 160 C 394 160 394 125 ${pageW + COMMENT_CARD_GAP_PX} 125`,
		);
	});

	it("picks the lower segment when the card is nudged downward", () => {
		const rects = [
			{ x: 0.1, y: 0.2, w: 0.5, h: 0.02 },
			{ x: 0.1, y: 0.35, w: 0.4, h: 0.02 },
		];
		// Card mid at 300px → yNorm 0.375, closest to second segment.
		const placement = { id: "a", topPx: 280, heightPx: 40 };
		const d = commentConnectorPath(rects, placement, pageW, pageH);
		expect(d).toBe(
			`M 300 296 C 454 296 454 300 ${pageW + COMMENT_CARD_GAP_PX} 300`,
		);
	});

	it("follows the laid-out card when avoidance nudges it", () => {
		const item = comment("a", 0.25);
		const laid = layoutCommentCards([item], pageH);
		const d = commentConnectorPath(item.rects, laid[0], pageW, pageH);
		expect(d).not.toBeNull();
		const y2 = Math.round((laid[0].topPx + laid[0].heightPx / 2) * 100) / 100;
		expect(d).toMatch(new RegExp(` ${pageW + COMMENT_CARD_GAP_PX} ${y2}$`));
	});

	describe("with layout obstacles", () => {
		const gap = COMMENT_CARD_GAP_PX;
		const leftColumn = [
			{ x: 0.08, y: 0.1, w: 0.4, h: 0.3 },
			{ x: 0.08, y: 0.42, w: 0.4, h: 0.45 },
		];
		const rightColumn = [
			{ x: 0.52, y: 0.1, w: 0.4, h: 0.5 },
			{ x: 0.52, y: 0.62, w: 0.4, h: 0.25 },
		];
		type Pt = readonly [number, number];
		type Box = { l: number; r: number; t: number; b: number };
		/** Parse `M x y C … (C …)*` or the `M … L …` stub into cubic segments. */
		const cubics = (d: string): Pt[][] => {
			const nums = (part: string) =>
				[...part.matchAll(/-?[\d.]+/g)].map((m) => Number(m[0]));
			const [head, ...legs] = d.split(" C ");
			const [mx, my] = nums(head);
			let from: Pt = [mx, my];
			return legs.map((leg) => {
				const n = nums(leg);
				const seg: Pt[] = [from, [n[0], n[1]], [n[2], n[3]], [n[4], n[5]]];
				from = seg[3];
				return seg;
			});
		};
		/** Dense samples along the path, endpoints included. */
		const sample = (d: string): Pt[] => {
			const out: Pt[] = [];
			for (const [p0, p1, p2, p3] of cubics(d)) {
				for (let i = 0; i <= 60; i += 1) {
					const t = i / 60;
					const u = 1 - t;
					const w = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
					out.push([
						w[0] * p0[0] + w[1] * p1[0] + w[2] * p2[0] + w[3] * p3[0],
						w[0] * p0[1] + w[1] * p1[1] + w[2] * p2[1] + w[3] * p3[1],
					]);
				}
			}
			return out;
		};
		const union = (
			rects: readonly { x: number; y: number; w: number; h: number }[],
		): Box => ({
			l: Math.min(...rects.map((r) => r.x)) * pageW,
			r: Math.max(...rects.map((r) => r.x + r.w)) * pageW,
			t: Math.min(...rects.map((r) => r.y)) * pageH,
			b: Math.max(...rects.map((r) => r.y + r.h)) * pageH,
		});
		/** Open-interval hit, so touching an edge is not a crossing. */
		const enters = (d: string, box: Box, after = Number.NEGATIVE_INFINITY) =>
			sample(d).some(
				([x, y]) =>
					x > after && x > box.l && x < box.r && y > box.t && y < box.b,
			);
		const endsAt = (d: string, y2: number) => {
			const last = cubics(d).at(-1);
			expect(last?.[3]).toEqual([pageW + gap, y2]);
			// Arrives heading right: the last control point sits level with the end.
			expect(last?.[2][1]).toBe(y2);
		};
		const verticalRunAtEdge = (d: string) => {
			const ys = sample(d)
				.filter(([x]) => x >= pageW - 10)
				.map(([, y]) => y);
			return ys.length === 0 ? 0 : Math.max(...ys) - Math.min(...ys);
		};
		const isSmooth = (d: string) => {
			expect(d).toMatch(/^M [\d. ]+( C [\d. ]+){1,2}$/);
			expect(d).not.toContain(" L ");
		};

		it("treats empty obstacles like none, as a smooth cubic", () => {
			const rects = [{ x: 0.2, y: 0.1, w: 0.3, h: 0.04 }];
			const placement = { id: "a", topPx: 200, heightPx: 40 };
			const d = commentConnectorPath(rects, placement, pageW, pageH, []);
			expect(d).toBe(commentConnectorPath(rects, placement, pageW, pageH));
			expect(d).toBe(`M 300 112 C 454 112 454 220 ${pageW + gap} 220`);
		});

		it("leaves a mid-line word into the leading instead of crossing the rest of the line", () => {
			const rects = [{ x: 0.2, y: 0.1, w: 0.3, h: 0.04 }];
			const placement = { id: "a", topPx: 200, heightPx: 40 };
			const column = [{ x: 0.1, y: 0.05, w: 0.7, h: 0.85 }];
			const d = commentConnectorPath(rects, placement, pageW, pageH, column);
			expect(d).not.toBeNull();
			if (!d) return;
			isSmooth(d);
			expect(cubics(d)[0][0]).toEqual([300, 112]);
			endsAt(d, 220);
			// The word's own line (y 80–112), right of the highlight, stays untouched.
			expect(enters(d, { l: 300, r: 480, t: 80, b: 112 }, 303)).toBe(false);
			// It slips into the leading below the line, up-and-right / down-and-right.
			const c1 = cubics(d)[0][1];
			expect(c1[0]).toBeGreaterThan(300);
			expect(c1[1]).toBeGreaterThan(112);
			expect(c1[0] - 300).toBeGreaterThanOrEqual(Math.abs(c1[1] - 112));
		});

		it("keeps a plain shallow cubic when the word already ends the line", () => {
			// Highlight right edge equals the column's right edge.
			const rects = [{ x: 0.5, y: 0.1, w: 0.3, h: 0.04 }];
			const placement = { id: "a", topPx: 200, heightPx: 40 };
			const column = [{ x: 0.1, y: 0.05, w: 0.7, h: 0.85 }];
			const d = commentConnectorPath(rects, placement, pageW, pageH, column);
			expect(d).not.toBeNull();
			if (!d) return;
			isSmooth(d);
			expect(cubics(d)).toHaveLength(1);
			expect(cubics(d)[0][0]).toEqual([480, 112]);
			endsAt(d, 220);
		});

		it("leaves a mid-line right-column word into the leading, not through the line", () => {
			const rects = [{ x: 0.6, y: 0.3, w: 0.2, h: 0.02 }];
			const placement = { id: "a", topPx: 300, heightPx: 40 };
			const d = commentConnectorPath(rects, placement, pageW, pageH, [
				...leftColumn,
				...rightColumn,
			]);
			expect(d).not.toBeNull();
			if (!d) return;
			isSmooth(d);
			expect(cubics(d)[0][0]).toEqual([480, 256]);
			endsAt(d, 320);
			expect(enters(d, { l: 480, r: 552, t: 240, b: 256 }, 483)).toBe(false);
			const left = union(leftColumn);
			expect(enters(d, { ...left, l: left.l + 1, r: left.r - 1 })).toBe(false);
		});

		it("curves out of the last word in the right column", () => {
			// Highlight right 0.92 equals the right column's right edge.
			const rects = [{ x: 0.62, y: 0.3, w: 0.3, h: 0.02 }];
			const placement = { id: "a", topPx: 300, heightPx: 40 };
			const d = commentConnectorPath(rects, placement, pageW, pageH, [
				...leftColumn,
				...rightColumn,
			]);
			expect(d).not.toBeNull();
			if (!d) return;
			isSmooth(d);
			expect(cubics(d)[0][0]).toEqual([552, 256]);
			endsAt(d, 320);
		});

		it("goes around the right column for a left-column highlight", () => {
			// Right edge of the highlight is 0.48 → x=288, at the left column's end.
			const rects = [{ x: 0.1, y: 0.3, w: 0.38, h: 0.02 }];
			const placement = { id: "a", topPx: 80, heightPx: 40 };
			const d = commentConnectorPath(rects, placement, pageW, pageH, [
				...leftColumn,
				...rightColumn,
			]);
			expect(d).not.toBeNull();
			if (!d) return;
			isSmooth(d);
			expect(cubics(d)[0][0]).toEqual([288, 240]);
			endsAt(d, 100);
			const right = union(rightColumn);
			expect(enters(d, { ...right, l: right.l + 1, r: right.r - 1 })).toBe(
				false,
			);
			const left = union(leftColumn);
			expect(enters(d, { ...left, l: left.l + 1, r: left.r - 1 }, 291)).toBe(
				false,
			);
			expect(d).not.toBe(`M 600 100 L ${pageW + gap} 100`);
			const c1 = cubics(d)[0][1];
			expect(c1[0]).toBeGreaterThan(288);
			expect(c1[0] - 288).toBeGreaterThanOrEqual(Math.abs(c1[1] - 240));
			// Crosses in the gap just above the two-column body, then eases
			// down to the card — not via the page-top mid.
			expect(sample(d).some(([x, y]) => x > right.l && y < right.t)).toBe(true);
			const channelY = cubics(d)[0][3][1];
			expect(channelY).toBeLessThan(right.t);
			expect(channelY).toBeGreaterThan(right.t - 40);
			expect(verticalRunAtEdge(d)).toBeLessThan(60);
		});

		it("uses the bottom margin when the highlight and card are low", () => {
			const rects = [{ x: 0.1, y: 0.8, w: 0.38, h: 0.02 }];
			const placement = { id: "a", topPx: 700, heightPx: 40 };
			const d = commentConnectorPath(rects, placement, pageW, pageH, [
				...leftColumn,
				...rightColumn,
			]);
			expect(d).not.toBeNull();
			if (!d) return;
			isSmooth(d);
			endsAt(d, 720);
			const right = union(rightColumn);
			expect(sample(d).some(([x, y]) => x > right.l && y > right.b)).toBe(true);
			expect(enters(d, { ...right, l: right.l + 1, r: right.r - 1 })).toBe(
				false,
			);
		});

		describe("on a full-width abstract page", () => {
			const received = { x: 0.08, y: 0.08, w: 0.5, h: 0.02 };
			const abstract = { x: 0.08, y: 0.12, w: 0.84, h: 0.16 };
			const left = [
				{ x: 0.08, y: 0.32, w: 0.4, h: 0.22 },
				{ x: 0.08, y: 0.56, w: 0.4, h: 0.37 },
			];
			const right = [
				{ x: 0.52, y: 0.32, w: 0.4, h: 0.42 },
				{ x: 0.52, y: 0.84, w: 0.4, h: 0.17 },
			];
			const obstacles = [received, abstract, ...left, ...right];
			// "epitaxially"-style mid-line word on the first abstract line.
			const rects = [{ x: 0.15, y: 0.12, w: 0.12, h: 0.025 }];
			const placement = { id: "a", topPx: 20, heightPx: 40 };

			it("rises into the gap under the received line and sweeps to the card", () => {
				const d = commentConnectorPath(
					rects,
					placement,
					pageW,
					pageH,
					obstacles,
				);
				expect(d).not.toBeNull();
				if (!d) return;
				isSmooth(d);
				const legs = cubics(d);
				const x1 = 162;
				const y1 = 96;
				expect(d).toBe(`M 162 96 C 429.6 83 572.32 40 608 40`);
				expect(legs).toHaveLength(1);
				expect(legs[0][0]).toEqual([x1, y1]);
				endsAt(d, 40);
				// Leaves up-and-right into the gap under the received line, not straight up.
				const c1 = legs[0][1];
				expect(c1[0]).toBeGreaterThan(x1);
				expect(c1[0] - x1).toBeGreaterThanOrEqual(Math.abs(c1[1] - y1));
				expect(c1[1]).toBeLessThan(y1);
				expect(c1[1]).toBeGreaterThan((received.y + received.h) * pageH);
				// Never along the rest of the highlighted line, the received line, or
				// through the two-column body.
				expect(enters(d, { l: x1, r: 552, t: y1, b: 116 }, x1 + 3)).toBe(false);
				expect(
					enters(d, {
						l: received.x * pageW,
						r: (received.x + received.w) * pageW,
						t: received.y * pageH,
						b: (received.y + received.h) * pageH,
					}),
				).toBe(false);
				expect(enters(d, union(right))).toBe(false);
				expect(enters(d, union(left))).toBe(false);
				expect(verticalRunAtEdge(d)).toBeLessThan(60);
			});

			it("stays in the right margin strip or a gap for a far card", () => {
				const d = commentConnectorPath(
					rects,
					{ id: "a", topPx: 300, heightPx: 40 },
					pageW,
					pageH,
					obstacles,
				);
				expect(d).not.toBeNull();
				if (!d) return;
				isSmooth(d);
				expect(d).not.toBe(`M 600 320 L ${pageW + gap} 320`);
				const c1 = cubics(d)[0][1];
				expect(c1[0]).toBeGreaterThan(162);
				expect(c1[0] - 162).toBeGreaterThanOrEqual(Math.abs(c1[1] - 116));
				endsAt(d, 320);
				expect(enters(d, union(right))).toBe(false);
				expect(enters(d, union(left))).toBe(false);
				expect(enters(d, { l: 162, r: 552, t: 96, b: 116 }, 165)).toBe(false);
			});
		});

		it("falls back to the gap stub when no route is clear", () => {
			const rects = [{ x: 0.1, y: 0.3, w: 0.38, h: 0.02 }];
			const placement = { id: "a", topPx: 80, heightPx: 40 };
			const d = commentConnectorPath(rects, placement, pageW, pageH, [
				...leftColumn,
				{ x: 0.52, y: 0, w: 0.48, h: 1 },
			]);
			expect(d).toBe(`M 600 100 L ${pageW + gap} 100`);
		});

		it("rounds to two decimals and stays on the page", () => {
			const rects = [{ x: 0.1, y: 0.3, w: 0.38, h: 0.02 }];
			const placement = { id: "a", topPx: 80, heightPx: 40 };
			const d = commentConnectorPath(rects, placement, pageW, pageH, [
				...leftColumn,
				...rightColumn,
			]);
			expect(d).not.toBeNull();
			for (const token of (d ?? "").match(/-?\d+(\.\d+)?/g) ?? []) {
				expect(token).toMatch(/^-?\d+(\.\d{1,2})?$/);
			}
			for (const [x, y] of sample(d ?? "")) {
				expect(y).toBeGreaterThanOrEqual(0);
				expect(y).toBeLessThanOrEqual(pageH);
				expect(x).toBeLessThanOrEqual(pageW + gap);
			}
		});
	});
});
