import { Check, ChevronDown, Settings } from "lucide-react";
import { type ReactNode, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { PromptInputButton } from "@/components/agent/composer/prompt-input";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { AgentModeChoice } from "@/lib/agent";
import type { AgentOption } from "@/lib/agent/chat-state";
import { cn } from "@/lib/core/utils";
import { AgentLogo } from "./agent-logo";

export function AgentSwitcher({
	options,
	selected,
	selectedAgentId,
	disabled,
	onSelect,
	onOpenAgentSettings,
	trigger,
	align = "start",
	side,
	constrainToAgentPanel = false,
	collaborationOptions,
	collaborationModeId = null,
	onPickCollaborationMode,
}: {
	options: AgentOption[];
	selected: AgentOption | null | undefined;
	selectedAgentId: string | null;
	disabled: boolean;
	onSelect: (opt: AgentOption) => void;
	onOpenAgentSettings?: () => void;
	/**
	 * Custom trigger (e.g. the Agent workspace headline). It must be a DOM
	 * element, because the menu attaches its trigger props and ref to it. The
	 * default is the rail's compact button.
	 */
	trigger?: ReactNode;
	/** Menu edge that lines up with the trigger's. */
	align?: "start" | "center" | "end";
	/** Preferred menu side. Unset keeps the primitive default (below). */
	side?: "top" | "right" | "bottom" | "left";
	/**
	 * Keep the menu inside the closest Agent panel (needs the default trigger,
	 * which is the element measured). Used by the rail composer foot.
	 */
	constrainToAgentPanel?: boolean;
	/**
	 * Rail / pop-out composer: collaboration modes sit in this menu so the
	 * footer can stay attach, Agent, model. Workspace keeps its own footer
	 * control; the Zen welcome headline trigger leaves this unset.
	 */
	collaborationOptions?: AgentModeChoice[];
	collaborationModeId?: string | null;
	onPickCollaborationMode?: (id: string) => void;
}) {
	const { t } = useTranslation("agent");
	const triggerLabelRef = useRef<HTMLSpanElement>(null);
	const [boundary, setBoundary] = useState<HTMLElement | null>(null);
	const showCollaboration =
		Boolean(collaborationOptions?.length) &&
		typeof onPickCollaborationMode === "function";

	return (
		<DropdownMenu
			onOpenChange={(open) => {
				if (open && constrainToAgentPanel) {
					setBoundary(
						triggerLabelRef.current?.closest<HTMLElement>(
							"[data-agent-panel]",
						) ?? null,
					);
				}
			}}
		>
			<DropdownMenuTrigger asChild disabled={disabled}>
				{trigger ?? (
					// Same footprint as the model trigger beside it.
					<PromptInputButton
						type="button"
						className="h-7 min-w-0 max-w-[9rem] shrink gap-1 px-1.5 font-medium text-foreground text-sm"
						aria-label={t("switchAgent")}
						title={t("switchAgent")}
					>
						{selected ? <AgentLogo template={selected.template} /> : null}
						{/* Inside the composer foot (`@container/composer-foot`). The
						    default 320px rail's content box is 296px (18.5rem) after
						    footer px-3, so 19rem covers it: icon + chevron, name in
						    aria-label / title. Unselected still shows the name. */}
						<span
							ref={triggerLabelRef}
							className={cn(
								"min-w-0 truncate",
								selected && "@max-[19rem]/composer-foot:sr-only",
							)}
						>
							{selected?.name ?? t("defaultName")}
						</span>
						<ChevronDown className="size-3 shrink-0 opacity-70" />
					</PromptInputButton>
				)}
			</DropdownMenuTrigger>
			<DropdownMenuContent
				align={align}
				side={side}
				collisionBoundary={boundary ?? undefined}
				className="min-w-[200px]"
			>
				{/* Match DropdownMenuLabel height (px-1.5 py-1 text-xs); keep gear inside the row. */}
				<div className="flex h-6 items-center justify-between gap-1 px-1.5">
					<span className="min-w-0 truncate font-medium text-muted-foreground text-xs leading-none">
						{t("agentMenu.title")}
					</span>
					{onOpenAgentSettings ? (
						<button
							type="button"
							className="inline-flex size-4 shrink-0 items-center justify-center rounded-sm text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
							aria-label={t("agentMenu.openSettings")}
							title={t("agentMenu.openSettings")}
							onClick={() => onOpenAgentSettings()}
						>
							<Settings className="size-3" />
						</button>
					) : null}
				</div>
				<DropdownMenuSeparator />
				{options.length === 0 ? (
					<div className="px-2 py-1.5 text-muted-foreground text-xs">
						{t("agentMenu.empty")}
					</div>
				) : (
					options.map((opt) => {
						const isActive =
							selected?.key === opt.key ||
							(opt.id !== null && opt.id === selectedAgentId);
						return (
							<DropdownMenuItem
								key={opt.key}
								className="flex items-center justify-between gap-2"
								onSelect={() => onSelect(opt)}
							>
								<span className="flex min-w-0 items-center gap-2">
									<AgentLogo template={opt.template} />
									<span className="min-w-0 truncate">{opt.name}</span>
								</span>
								{isActive ? (
									<Check className="size-3.5 shrink-0 opacity-80" />
								) : null}
							</DropdownMenuItem>
						);
					})
				)}
				{showCollaboration ? (
					<>
						<DropdownMenuSeparator />
						<div className="flex h-6 items-center px-1.5">
							<span className="min-w-0 truncate font-medium text-muted-foreground text-xs leading-none">
								{t("composer.collaboration.label")}
							</span>
						</div>
						{collaborationOptions?.map((mode) => {
							const isActive = collaborationModeId === mode.id;
							return (
								<DropdownMenuItem
									key={mode.id}
									className="flex items-center justify-between gap-2"
									onSelect={() => onPickCollaborationMode?.(mode.id)}
								>
									<span className="min-w-0 truncate">{mode.name}</span>
									{isActive ? (
										<Check className="size-3.5 shrink-0 opacity-80" />
									) : null}
								</DropdownMenuItem>
							);
						})}
					</>
				) : null}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
