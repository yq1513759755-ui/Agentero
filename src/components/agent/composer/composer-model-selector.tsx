import { Box, ChevronDown, LoaderCircle, Star } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ComposerReasoningEffort } from "@/components/agent/composer/composer-reasoning-effort";
import { PromptInputButton } from "@/components/agent/composer/prompt-input";
import {
	ModelSelector,
	ModelSelectorContent,
	ModelSelectorEmpty,
	ModelSelectorGroup,
	ModelSelectorInput,
	ModelSelectorItem,
	ModelSelectorList,
	ModelSelectorTrigger,
} from "@/components/agent/elements/model-selector";
import type { GroupedModel } from "@/components/agent/hooks/use-agent-config";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@/components/ui/tooltip";
import type { AgentEffortChoice, AgentModelChoice } from "@/lib/agent";
import { cn } from "@/lib/core/utils";

export function ComposerModelSelector({
	open,
	onOpenChange,
	models,
	groupedModels,
	modelId,
	selectedModelName,
	favoriteIds,
	warming,
	onPickModel,
	onToggleFavorite,
	effortOptions,
	reasoningEffort,
	onReasoningEffortChange,
	align = "start",
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	models: AgentModelChoice[];
	groupedModels: GroupedModel[];
	modelId: string | null;
	selectedModelName: string | null;
	favoriteIds: string[];
	warming: boolean;
	onPickModel: (id: string) => void;
	onToggleFavorite: (id: string) => void;
	effortOptions: AgentEffortChoice[];
	reasoningEffort: string | null;
	onReasoningEffortChange: (id: string) => void;
	/** Popover edge that lines up with the trigger (`end` near the send button). */
	align?: "start" | "end";
}) {
	const { t } = useTranslation("agent");
	const searchRef = useRef<HTMLInputElement>(null);
	const triggerLabelRef = useRef<HTMLSpanElement>(null);
	/** Keep the picker inside the Agent panel so it never covers the main pane. */
	const [boundary, setBoundary] = useState<HTMLElement | null>(null);
	const selectedItemRef = useRef<HTMLDivElement>(null);
	const [pendingLocate, setPendingLocate] = useState<string | null>(null);
	const [highlightedModelId, setHighlightedModelId] = useState<string | null>(
		null,
	);
	/** Controlled search so free-form / third-party model ids can be entered (#216). */
	const [modelQuery, setModelQuery] = useState("");
	const customModelId = modelQuery.trim();
	const canUseCustomModel =
		customModelId.length > 0 &&
		!models.some(
			(m) =>
				m.id === customModelId ||
				m.name.trim().toLowerCase() === customModelId.toLowerCase(),
		);

	const canLocate = Boolean(
		modelId &&
			groupedModels.some(
				(group) =>
					!group.isFavorites &&
					group.items.some((model) => model.id === modelId),
			),
	);

	useEffect(() => {
		if (!open || modelQuery || !pendingLocate) return;
		// Wait for cmdk to restore rows after clearing a filter.
		const frame = requestAnimationFrame(() => {
			selectedItemRef.current?.scrollIntoView({
				block: "center",
				behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
					? "instant"
					: "smooth",
			});
			setHighlightedModelId(pendingLocate);
			setPendingLocate(null);
		});
		return () => cancelAnimationFrame(frame);
	}, [open, modelQuery, pendingLocate]);

	useEffect(() => {
		if (!highlightedModelId) return;
		const timer = setTimeout(() => setHighlightedModelId(null), 1200);
		return () => clearTimeout(timer);
	}, [highlightedModelId]);

	return (
		<ModelSelector
			open={open}
			onOpenChange={(next) => {
				if (next) {
					setBoundary(
						triggerLabelRef.current?.closest<HTMLElement>(
							"[data-agent-panel]",
						) ?? null,
					);
				}
				onOpenChange(next);
				if (!next) {
					setModelQuery("");
					setPendingLocate(null);
					setHighlightedModelId(null);
				}
			}}
		>
			<ModelSelectorTrigger asChild>
				<PromptInputButton
					type="button"
					className="h-7 min-w-0 max-w-[min(16rem,100%)] shrink gap-1 px-1.5 text-sm font-medium text-foreground"
					disabled={warming}
					tooltip={{
						content:
							models.length > 0 || selectedModelName
								? t("models.selectTooltip")
								: t("models.customOrReportedTooltip"),
						side: "top",
					}}
				>
					{/* Tighter than the Agent name's 18rem: on a 260px rail the
					    label would be ~24px once Agent, history, quick and send
					    are counted. Keep the picker; the name stays in sr-only
					    and the existing tooltip. */}
					<Box
						className="hidden size-3.5 shrink-0 @max-[17.5rem]/composer-foot:block"
						aria-hidden
					/>
					<span
						ref={triggerLabelRef}
						className="min-w-0 flex-1 truncate text-sm @max-[17.5rem]/composer-foot:sr-only"
					>
						{selectedModelName ??
							(warming ? t("models.loading") : t("models.button"))}
					</span>
					<ChevronDown className="size-3 shrink-0 opacity-70" />
				</PromptInputButton>
			</ModelSelectorTrigger>
			<ModelSelectorContent
				side="top"
				align={align}
				collisionBoundary={boundary ?? undefined}
				style={
					boundary
						? { maxWidth: Math.max(boundary.clientWidth - 16, 240) }
						: undefined
				}
				onOpenAutoFocus={(event) => {
					event.preventDefault();
					searchRef.current?.focus();
				}}
				header={
					modelId || selectedModelName ? (
						<div className="min-w-0 space-y-2 border-b px-3 py-3">
							<div className="text-xs text-muted-foreground">
								{t("models.currentSelection")}
							</div>
							<div className="flex min-w-0 items-baseline gap-2">
								{canLocate ? (
									<Tooltip>
										<TooltipTrigger asChild>
											<button
												type="button"
												className="flex h-7 min-w-0 items-center rounded-sm text-left font-medium outline-none hover:text-primary focus-visible:ring-1 focus-visible:ring-ring"
												onClick={() => {
													setModelQuery("");
													setPendingLocate(modelId);
												}}
											>
												<span className="truncate">
													{selectedModelName ?? modelId}
												</span>
											</button>
										</TooltipTrigger>
										<TooltipContent>{t("models.locateCurrent")}</TooltipContent>
									</Tooltip>
								) : (
									<span
										className="min-w-0 truncate font-medium"
										title={selectedModelName ?? modelId ?? undefined}
									>
										{selectedModelName ?? modelId}
									</span>
								)}
								{effortOptions.length > 0 ? (
									<ComposerReasoningEffort
										options={effortOptions}
										value={reasoningEffort}
										disabled={warming}
										onChange={onReasoningEffortChange}
									/>
								) : null}
								{warming ? (
									<LoaderCircle
										className="size-3.5 shrink-0 self-center animate-spin motion-reduce:animate-none text-muted-foreground"
										aria-label={t("models.loading")}
									/>
								) : null}
							</div>
						</div>
					) : null
				}
			>
				<ModelSelectorInput
					ref={searchRef}
					value={modelQuery}
					onValueChange={setModelQuery}
					placeholder={t("models.searchOrCustomPlaceholder")}
				/>
				<ModelSelectorList className="max-h-[min(16rem,45dvh)]">
					{canUseCustomModel ? (
						<ModelSelectorGroup heading={t("models.customGroup")}>
							<ModelSelectorItem
								value={customModelId}
								disabled={warming}
								onSelect={() => onPickModel(customModelId)}
							>
								<span className="flex-1 truncate">
									{t("models.useCustom", { id: customModelId })}
								</span>
							</ModelSelectorItem>
						</ModelSelectorGroup>
					) : null}
					{groupedModels.map((group) => (
						<ModelSelectorGroup key={group.id} heading={group.heading}>
							{group.items.map((model) => {
								const favorited = favoriteIds.includes(model.id);
								const selected = modelId === model.id;
								return (
									<ModelSelectorItem
										key={`${group.id}-${model.id}`}
										ref={
											selected && !group.isFavorites
												? selectedItemRef
												: undefined
										}
										disabled={warming}
										data-checked={selected}
										value={`${model.name} ${model.id}${
											group.isFavorites ? "\u200b" : ""
										}`}
										onSelect={() => onPickModel(model.id)}
										className={cn(
											highlightedModelId === model.id &&
												!group.isFavorites &&
												"ring-1 ring-inset ring-primary/60",
											selected &&
												"bg-accent font-medium text-accent-foreground data-selected:bg-accent",
										)}
									>
										<span className="flex-1 truncate">{model.name}</span>
										<button
											type="button"
											aria-label={
												favorited
													? t("models.removeFromFavorites")
													: t("models.addToFavorites")
											}
											title={
												favorited
													? t("models.removeFromFavorites")
													: t("models.addToFavorites")
											}
											className={cn(
												"rounded p-0.5 text-muted-foreground transition hover:text-foreground",
												favorited
													? "opacity-100"
													: "opacity-0 group-hover/command-item:opacity-100 group-data-selected/command-item:opacity-100",
											)}
											onClick={(e) => {
												e.stopPropagation();
												e.preventDefault();
												onToggleFavorite(model.id);
											}}
											onPointerDown={(e) => e.stopPropagation()}
											onMouseDown={(e) => e.stopPropagation()}
										>
											<Star
												className={cn(
													"size-3.5",
													favorited && "fill-current text-amber-500",
												)}
											/>
										</button>
									</ModelSelectorItem>
								);
							})}
						</ModelSelectorGroup>
					))}
					<ModelSelectorEmpty>
						{canUseCustomModel
							? null
							: models.length === 0
								? t("models.emptyNoneCustom")
								: t("models.emptyNoMatch")}
					</ModelSelectorEmpty>
				</ModelSelectorList>
			</ModelSelectorContent>
		</ModelSelector>
	);
}
