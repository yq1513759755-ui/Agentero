/**
 * Shared frame for the composer's @, /, and skill popovers. Width is 28rem
 * unless a closer `[data-agent-panel]` is narrower (same cap as the add menu
 * and model picker). Height follows the popover's available space.
 */
import type { ComponentProps } from "react";
import { useLayoutEffect, useRef, useState } from "react";
import { PopoverContent } from "@/components/ui/popover";
import { cn } from "@/lib/core/utils";

export const COMPOSER_MENU_SURFACE =
	"max-h-(--radix-popover-content-available-height) w-[min(28rem,calc(100vw-1rem))] gap-0 overflow-y-auto p-1";

/**
 * Popover content for the input menus. A hidden probe stays in the composer
 * tree (the content itself is portaled) so we can find `[data-agent-panel]`.
 */
export function ComposerMenuPopoverContent({
	className,
	style,
	collisionBoundary,
	collisionPadding = 8,
	side = "top",
	align = "start",
	sideOffset = 8,
	onOpenAutoFocus,
	...props
}: ComponentProps<typeof PopoverContent>) {
	const probeRef = useRef<HTMLSpanElement>(null);
	const [panel, setPanel] = useState<HTMLElement | null>(null);
	useLayoutEffect(() => {
		setPanel(
			probeRef.current?.closest<HTMLElement>("[data-agent-panel]") ?? null,
		);
	}, []);
	const boundary = collisionBoundary ?? panel ?? undefined;
	return (
		<>
			<span ref={probeRef} hidden aria-hidden className="hidden" />
			<PopoverContent
				side={side}
				align={align}
				sideOffset={sideOffset}
				collisionBoundary={boundary}
				collisionPadding={collisionPadding}
				onOpenAutoFocus={(event) => {
					event.preventDefault();
					onOpenAutoFocus?.(event);
				}}
				style={{
					...(panel
						? { maxWidth: Math.max(panel.clientWidth - 16, 240) }
						: undefined),
					...style,
				}}
				className={cn(COMPOSER_MENU_SURFACE, className)}
				{...props}
			/>
		</>
	);
}
