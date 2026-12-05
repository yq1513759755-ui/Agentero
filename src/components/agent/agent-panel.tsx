import { FilePlus2, GitFork, PanelRight, PencilLine } from "lucide-react";
import type {
	KeyboardEvent as ReactKeyboardEvent,
	PointerEvent as ReactPointerEvent,
} from "react";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
	AgentAskUserSurface,
	isAskUserSurfaceActive,
} from "@/components/agent/agent-ask-user-surface";
import { AgentComposer } from "@/components/agent/agent-composer";
import {
	ComposerCollaborationSelector,
	ComposerFastToggle,
} from "@/components/agent/agent-config-bar";
import { SidebarHistoryTrailing } from "@/components/agent/agent-history";
import { AgentPermissionDialog } from "@/components/agent/agent-permission-dialog";
import { AgentSessionHeader } from "@/components/agent/agent-session-header";
import { AgentSwitcher } from "@/components/agent/agent-switcher";
import { ChatTranscript } from "@/components/agent/chat-transcript";
import { ComposerModelSelector } from "@/components/agent/composer/composer-model-selector";
import { DraftSuggestions } from "@/components/agent/draft-suggestions";
import { useAgentPanelActions } from "@/components/agent/hooks/use-agent-panel-actions";
import { MessageSelectionBar } from "@/components/agent/message-selection-bar";
import { PiProjectTrustNotice } from "@/components/agent/pi-project-trust-notice";
import { SaveToNoteDialog } from "@/components/agent/save-to-note-dialog";
import type { AgentPanelProps } from "@/components/agent/types";
import { useAgentPanel } from "@/components/agent/use-agent-panel";
import { AgentWorkStatusPanel } from "@/components/agent/work-status/agent-work-status-panel";
import { useWideWorkStatusPanel } from "@/components/agent/work-status/use-work-status-visibility";
import {
	useWorkStatusCardHidden,
	workStatusPrefsStore,
} from "@/components/agent/work-status/work-status-prefs";
import { ZenWelcome } from "@/components/agent/zen/zen-welcome";
import { PaneHeader } from "@/components/shell/pane-header";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@/components/ui/tooltip";
import {
	getActiveLines,
	useActiveChatLines,
	useAgentSessionStore,
} from "@/lib/agent/agent-session-store";
import { type AgentTemplate, isChatOnlyAgentTemplate } from "@/lib/agent/api";
import type { AgentOption } from "@/lib/agent/chat-state";
import { useMessageSelectionStore } from "@/lib/agent/message-selection-store";
import { cn } from "@/lib/core/utils";

const COMPOSER_DEFAULT_HEIGHT_PX = 208;
const COMPOSER_MIN_HEIGHT_PX = 88;
const COMPOSER_MAX_HEIGHT_PX = 360;
const COMPOSER_COMPACT_THRESHOLD_PX = 160;
/** Rail blank-draft default. Below the compact threshold so the shell hugs
 *  the single-line field instead of leaving a short empty band. */
const COMPOSER_RAIL_DRAFT_HEIGHT_PX = 128;
/**
 * Workspace tabs (Agent window) use two thirds of the rail's composer
 * height, with a matching compact threshold for short windows.
 */
const WORKSPACE_COMPOSER_SCALE = 2 / 3;
/** Below this app window height, prefer compact as the starting composer size. */
const WINDOW_COMPACT_THRESHOLD_PX = 600;
const TRANSCRIPT_MIN_HEIGHT_PX = 160;

function toggleWorkStatusCard() {
	const prefs = workStatusPrefsStore.getState();
	if (prefs.cardHidden) prefs.showCard();
	else prefs.hideCard();
}

/**
 * Rail header title. The right-sidebar tab already shows
 * `sessionRef.title || panel title`, so never repeat that string. Only the
 * popped-out Agent window keeps a session name here: its window chrome is
 * always the panel title.
 */
const RailSessionTitle = memo(function RailSessionTitle({
	activeTabId,
	fallback,
	chromeShowsSessionTitle,
}: {
	activeTabId: string;
	fallback: string;
	chromeShowsSessionTitle: boolean;
}) {
	const title = useAgentSessionStore(
		(s) => s.sessions.find((item) => item.id === activeTabId)?.title ?? "",
	);
	const label = title.trim();
	if (chromeShowsSessionTitle || !label || label === fallback.trim()) {
		return null;
	}
	return (
		<span className="min-w-0 truncate px-0.5 font-medium" title={label}>
			{label}
		</span>
	);
});

/** Isolated header subscriber so AgentPanel itself never re-renders on stream line flushes. */
const AgentWorkspaceHeaderSlot = memo(function AgentWorkspaceHeaderSlot({
	activeTabId,
	agentId,
	agentName,
	agentTemplate,
	compact,
	onRename,
	onFork,
	onCopyMarkdown,
	onSaveToNote,
	onEnterSelectMode,
	onArchive,
	onUnarchive,
	onDelete,
	onOpenChildSession,
	onReturnToParent,
	workStatusHidden,
	onToggleWorkStatus,
}: {
	activeTabId: string;
	agentId: string | null;
	agentName: string;
	agentTemplate: AgentTemplate | null;
	compact?: boolean;
	onRename: (title: string) => void;
	onFork: () => void;
	onCopyMarkdown: () => void;
	onSaveToNote: () => void;
	onEnterSelectMode: () => void;
	onArchive: () => void;
	onUnarchive: () => void;
	onDelete: () => void;
	onOpenChildSession: (childSessionId: string, label: string) => void;
	onReturnToParent: (parentSessionId: string) => void;
	workStatusHidden?: boolean;
	onToggleWorkStatus?: () => void;
}) {
	const lines = useActiveChatLines();
	const title = useAgentSessionStore(
		(s) => s.sessions.find((item) => item.id === activeTabId)?.title ?? "",
	);
	const providerSessionId = useAgentSessionStore(
		(s) =>
			s.sessions.find((item) => item.id === activeTabId)?.providerSessionId ??
			null,
	);
	if (activeTabId === "draft" && lines.length === 0) return null;
	return (
		<AgentSessionHeader
			agentId={agentId}
			agentName={agentName}
			agentTemplate={agentTemplate}
			sessionId={activeTabId === "draft" ? null : activeTabId}
			providerSessionId={providerSessionId}
			title={title}
			lines={lines}
			compact={compact}
			onRename={activeTabId !== "draft" ? onRename : undefined}
			onFork={onFork}
			onCopyMarkdown={onCopyMarkdown}
			onSaveToNote={onSaveToNote}
			onEnterSelectMode={onEnterSelectMode}
			onArchive={activeTabId !== "draft" ? onArchive : undefined}
			onUnarchive={activeTabId !== "draft" ? onUnarchive : undefined}
			onDelete={activeTabId !== "draft" ? onDelete : undefined}
			onOpenChildSession={onOpenChildSession}
			onReturnToParent={onReturnToParent}
			workStatusHidden={workStatusHidden}
			onToggleWorkStatus={onToggleWorkStatus}
		/>
	);
});

/** Isolated selection bar subscriber mounted only when multi-message selection is active. */
const AgentSelectionBarSlot = memo(function AgentSelectionBarSlot({
	scopeKey,
	onCopySelected,
	onSaveSelectedToNote,
}: {
	scopeKey: string;
	onCopySelected: (ids: ReadonlySet<string>) => void;
	onSaveSelectedToNote: (ids: ReadonlySet<string>) => void;
}) {
	const lines = useActiveChatLines();
	const allIds = useMemo(
		() =>
			lines
				.filter((l) => l.kind === "user" || l.kind === "agent")
				.map((l) => l.id),
		[lines],
	);
	return (
		<div className="shrink-0 px-3 pb-3 pt-1">
			<MessageSelectionBar
				scopeKey={scopeKey}
				allLineIds={allIds}
				onCopySelected={onCopySelected}
				onSaveSelectedToNote={onSaveSelectedToNote}
			/>
		</div>
	);
});

/** The rail's composer sizes, scaled down for workspace tabs. */
function composerSizePx(railPx: number, workspace: boolean): number {
	return workspace ? Math.round(railPx * WORKSPACE_COMPOSER_SCALE) : railPx;
}

function initialComposerHeightPx(workspace: boolean): number {
	if (typeof window === "undefined") {
		return composerSizePx(COMPOSER_DEFAULT_HEIGHT_PX, workspace);
	}
	return composerSizePx(
		window.innerHeight < WINDOW_COMPACT_THRESHOLD_PX
			? COMPOSER_COMPACT_THRESHOLD_PX
			: COMPOSER_DEFAULT_HEIGHT_PX,
		workspace,
	);
}

/** Right-rail (and pop-out) draft with no transcript yet. Height is not
 *  persisted; only an in-session drag / keyboard resize is treated as a
 *  user size and left alone. */
function isFreshRailDraft({
	workspace,
	wide,
	activeTabId,
	restoring,
	hydratingSessionId,
	lineCount,
}: {
	workspace: boolean;
	wide: boolean;
	activeTabId: string;
	restoring: boolean;
	hydratingSessionId: string | null;
	lineCount: number;
}): boolean {
	return (
		!workspace &&
		!wide &&
		activeTabId === "draft" &&
		lineCount === 0 &&
		!restoring &&
		hydratingSessionId !== activeTabId
	);
}

/** Accessible name and header fallback when the host does not pass `title`. */
export function resolveAgentPanelTitle(
	title: string | undefined,
	t: (key: "panelTitle") => string,
): string {
	return title ?? t("panelTitle");
}

export type { AgentPanelProps } from "@/components/agent/types";

export const AgentPanel = memo(function AgentPanel({
	vaultPath,
	selectedPath = null,
	selectedPaperTitle = null,
	vaultMarkdownPaths = [],
	vaultDirectoryPaths = [],
	vaultPaperPaths = [],
	paperMetaByRelPath = null,
	paperTreeLabelMode = "title-author",
	className,
	headerActions,
	autoFocus = false,
	title: titleProp,
	chromeShowsSessionTitle = false,
	onOpenAgentSettings,
	onOpenSource,
	onOpenArtifact,
	initialAgentId = null,
	onAgentChange,
	openHistoryItem = null,
	onOpenHistoryHandled,
	onOpenHistoryError,
	restoringHistory = false,
	suppressHistoryImport = false,
	wide = false,
	workspace = false,
}: AgentPanelProps) {
	const { t } = useTranslation("agent");
	const title = resolveAgentPanelTitle(titleProp, t);
	const panel = useAgentPanel({
		vaultPath,
		selectedPath,
		selectedPaperTitle,
		vaultMarkdownPaths,
		vaultDirectoryPaths,
		vaultPaperPaths,
		paperMetaByRelPath,
		paperTreeLabelMode,
		initialAgentId,
		onAgentChange,
		openHistoryItem,
		onOpenHistoryHandled,
		onOpenHistoryError,
		suppressHistoryImport,
	});
	const bodyRef = useRef<HTMLDivElement>(null);
	const fixedComposerHeight = wide || workspace;
	const compactThresholdPx = composerSizePx(
		COMPOSER_COMPACT_THRESHOLD_PX,
		workspace,
	);
	// Boolean only, so streaming line flushes do not re-render AgentPanel.
	const hasActiveLines = useAgentSessionStore(
		(s) => getActiveLines(s.sessions, s.activeTabId, s.draftLines).length > 0,
	);
	const freshRailDraft = isFreshRailDraft({
		workspace,
		wide,
		activeTabId: panel.activeTabId,
		restoring: restoringHistory,
		hydratingSessionId: panel.hydratingSessionId,
		lineCount: hasActiveLines ? 1 : 0,
	});
	const [composerHeightPx, setComposerHeightPx] = useState(() =>
		freshRailDraft
			? COMPOSER_RAIL_DRAFT_HEIGHT_PX
			: initialComposerHeightPx(workspace),
	);
	// In-session only: height is React state, not a stored preference.
	const userResizedComposerRef = useRef(false);
	// Track short-window edge so we only auto-collapse once when crossing below
	// the threshold — never lock the user out of dragging back to expanded.
	const windowWasShortRef = useRef(
		typeof window !== "undefined" &&
			window.innerHeight < WINDOW_COMPACT_THRESHOLD_PX,
	);

	const clampComposerHeight = useCallback((height: number) => {
		const bodyHeight = bodyRef.current?.getBoundingClientRect().height ?? 0;
		const availableMax =
			bodyHeight > 0
				? Math.max(
						COMPOSER_MIN_HEIGHT_PX,
						Math.min(
							COMPOSER_MAX_HEIGHT_PX,
							bodyHeight - TRANSCRIPT_MIN_HEIGHT_PX,
						),
					)
				: COMPOSER_MAX_HEIGHT_PX;
		return Math.min(Math.max(height, COMPOSER_MIN_HEIGHT_PX), availableMax);
	}, []);

	useEffect(() => {
		const handleResize = () => {
			if (fixedComposerHeight) {
				setComposerHeightPx(
					clampComposerHeight(initialComposerHeightPx(workspace)),
				);
				return;
			}
			const short = window.innerHeight < WINDOW_COMPACT_THRESHOLD_PX;
			const crossedIntoShort = short && !windowWasShortRef.current;
			windowWasShortRef.current = short;
			setComposerHeightPx((height) => {
				const next = crossedIntoShort
					? Math.min(height, compactThresholdPx)
					: height;
				return clampComposerHeight(next);
			});
		};
		handleResize();
		window.addEventListener("resize", handleResize);
		return () => window.removeEventListener("resize", handleResize);
	}, [clampComposerHeight, compactThresholdPx, fixedComposerHeight, workspace]);

	const onComposerResizePointerDown = useCallback(
		(event: ReactPointerEvent<HTMLButtonElement>) => {
			if (event.button !== 0) return;
			event.preventDefault();
			const startY = event.clientY;
			const startHeight = composerHeightPx;
			userResizedComposerRef.current = true;

			const handlePointerMove = (moveEvent: PointerEvent) => {
				const deltaY = startY - moveEvent.clientY;
				setComposerHeightPx(clampComposerHeight(startHeight + deltaY));
			};
			const handlePointerUp = () => {
				window.removeEventListener("pointermove", handlePointerMove);
				window.removeEventListener("pointerup", handlePointerUp);
			};

			window.addEventListener("pointermove", handlePointerMove);
			window.addEventListener("pointerup", handlePointerUp, { once: true });
		},
		[clampComposerHeight, composerHeightPx],
	);
	const onComposerResizeKeyDown = useCallback(
		(event: ReactKeyboardEvent<HTMLButtonElement>) => {
			const smallStep = event.shiftKey ? 32 : 16;
			const largeStep = 64;
			const apply = (next: number) => {
				userResizedComposerRef.current = true;
				setComposerHeightPx(clampComposerHeight(next));
			};
			switch (event.key) {
				case "ArrowUp":
					event.preventDefault();
					apply(composerHeightPx + smallStep);
					break;
				case "ArrowDown":
					event.preventDefault();
					apply(composerHeightPx - smallStep);
					break;
				case "PageUp":
					event.preventDefault();
					apply(composerHeightPx + largeStep);
					break;
				case "PageDown":
					event.preventDefault();
					apply(composerHeightPx - largeStep);
					break;
				case "Home":
					event.preventDefault();
					apply(COMPOSER_MIN_HEIGHT_PX);
					break;
				case "End":
					event.preventDefault();
					apply(COMPOSER_MAX_HEIGHT_PX);
					break;
			}
		},
		[clampComposerHeight, composerHeightPx],
	);
	useEffect(() => {
		if (workspace || wide || userResizedComposerRef.current) return;
		const desired = freshRailDraft
			? COMPOSER_RAIL_DRAFT_HEIGHT_PX
			: initialComposerHeightPx(workspace);
		setComposerHeightPx((height) => {
			const next = clampComposerHeight(desired);
			return next === height ? height : next;
		});
	}, [clampComposerHeight, freshRailDraft, wide, workspace]);

	const composerCompact = composerHeightPx <= compactThresholdPx;
	// Compact mode hugs content (no fixed height) so the shell does not leave a
	// empty band under the single-line input. Non-compact keeps the resize budget.
	const composerDisplayHeightPx = composerCompact
		? undefined
		: composerHeightPx;

	const {
		selectedPaperMeta,
		activeTabId,
		hydratingSessionId,
		selected,
		activeTabIsRunning,
		activePhase,
		submitting,
		switching,
		editingLineId,
		editingText,
		editTextareaRef,
		editCompositionProps,
		isEditBlockedByIme,
		setEditingText,
		cancelEditingMessage,
		resendEditedMessage,
		startEditingMessage,
		openSelectedAgentLogin,
		selectedLogin,
		submitComposer,
		messageQueue,
		removeQueuedMessage,
		historyOpen,
		setHistoryOpen,
		newConversation,
		openHistorySession,
		removeHistorySession,
		options,
		selectedAgentId,
		hasRunningSessions,
		selectAgent,
		composerText,
		onComposerTextChangeFromUser,
		composerInputRef,
		setComposerMenuDismissed,
		setMentionActiveIndex,
		setSkillActiveIndex,
		handleComposerMenuKeyDown,
		handleComposerDragOver,
		handleComposerDrop,
		currentFilePath,
		currentFileLabel,
		mentionChipPaths,
		visualDrafts,
		removeVisualDraft,
		updateVisualDraftComment,
		directoryPathSet,
		paperPathSet,
		labelForPath,
		removeContextPath,
		selectedSkills,
		plazaMentionEntries,
		recentMentionPaths,
		skills,
		slashCommands,
		showMentionMenu,
		mentionBrowseRoot,
		mentionOptions,
		mentionActiveIndex,
		mentionCandidates,
		leaveMentionFolder,
		enterMentionFolder,
		attachMention,
		showSkillMenu,
		skillOptions,
		skillActiveIndex,
		attachSkill,
		removeSkill,
		showSlashMenu,
		slashOptions,
		slashActiveIndex,
		setSlashActiveIndex,
		attachSlashCommand,
		modelSelectorOpen,
		setModelSelectorOpen,
		models,
		groupedModels,
		modelId,
		selectedModelName,
		favoriteIds,
		warming,
		pickModel,
		toggleFavorite,
		collaborationOptions,
		collaborationModeId,
		selectedCollaborationName,
		pickCollaborationMode,
		effortOptions,
		reasoningEffort,
		pickReasoningEffort,
		activeUsage,
		fastAvailable,
		fastEnabled,
		setFastEnabled,
		cancelCurrentRun,
		permissionRequest,
		setPermissionRequest,
		elicitationRequest,
		setElicitationRequest,
		askUserRequest,
		setAskUserRequest,
		toolAskUserRequest,
		setToolAskUserRequest,
		answerToolAskUser,
		recordAskUserAnswers,
		switchingRef,
		submittingRef,
	} = panel;

	const actions = useAgentPanelActions({
		vaultPath,
		selectedPath,
		selectedPaperTitle,
		workspace,
		activeTabId,
		selected,
		selectedAgentId,
		modelId,
		options,
		selectAgent,
		onComposerTextChange: onComposerTextChangeFromUser,
		removeHistorySession,
		newConversation,
		onOpenSource,
	});

	const selectionModeActive = useMessageSelectionStore(
		(s) => s.scopeKey === actions.selectionScopeKey,
	);

	// Questionnaire and free-text composer are mutually exclusive.
	const askUserActive = isAskUserSurfaceActive({
		elicitationRequest,
		askUserRequest,
		toolAskUserRequest,
	});

	// PERF: latest-ref wrappers keep memoized children (ChatTranscript)
	// props identity-stable — the sub-hooks return plain
	// functions whose identity changes every render. Wrappers always call
	// the freshest handler, so stability never means stale closures.
	const latestTranscriptHandlersRef = useRef({
		submitComposer,
		cancelEditingMessage,
		resendEditedMessage,
		startEditingMessage,
	});
	latestTranscriptHandlersRef.current = {
		submitComposer,
		cancelEditingMessage,
		resendEditedMessage,
		startEditingMessage,
	};
	const sendSuggestion = useCallback((label: string, workflow?: string) => {
		void latestTranscriptHandlersRef.current.submitComposer(label, workflow);
	}, []);
	const handleCancelEditing = useCallback(
		() => latestTranscriptHandlersRef.current.cancelEditingMessage(),
		[],
	);
	const handleResendEdited = useCallback((lineId: string) => {
		void latestTranscriptHandlersRef.current.resendEditedMessage(lineId);
	}, []);
	const handleStartEditing = useCallback(
		(lineId: string, text: string) =>
			latestTranscriptHandlersRef.current.startEditingMessage(lineId, text),
		[],
	);
	// editCompositionProps is a fresh object literal per render while its
	// callbacks are useCallback-stable — rewrap so memo shallow-equality holds.
	const { onCompositionStart, onCompositionEnd } = editCompositionProps;
	const stableEditCompositionProps = useMemo(
		() => ({ onCompositionStart, onCompositionEnd }),
		[onCompositionStart, onCompositionEnd],
	);

	const latestPickModelRef = useRef(pickModel);
	latestPickModelRef.current = pickModel;
	const handlePickModel = useCallback(
		(id: string) => latestPickModelRef.current(id),
		[],
	);
	const toggleFastEnabled = useCallback(
		() => setFastEnabled((current) => !current),
		[setFastEnabled],
	);

	// Workspace home for a conversation that has not started. The panel
	// re-renders on every keystroke and `options` is rebuilt each time, so the
	// home element is memoized on content-keyed props: typing in the composer
	// must not re-render it (and its heatmap) or the memoized transcript.
	const optionsKey = JSON.stringify(
		options.map((option) => [
			option.key,
			option.id,
			option.templateId,
			option.name,
			option.isDefault,
		]),
	);
	// biome-ignore lint/correctness/useExhaustiveDependencies: options is keyed by its serialized rows on purpose
	const welcomeOptions = useMemo(() => options, [optionsKey]);
	const selectedAgentName = selected?.name ?? null;
	const selectedAgentTemplate = selected?.template ?? null;
	const agentSwitchDisabled = hasRunningSessions || switching || submitting;
	const latestSelectAgentRef = useRef(selectAgent);
	latestSelectAgentRef.current = selectAgent;
	const handleSelectAgent = useCallback(
		(option: AgentOption) => void latestSelectAgentRef.current(option),
		[],
	);
	const handleOpenAgentSettings = useCallback(
		() => onOpenAgentSettings?.(),
		[onOpenAgentSettings],
	);
	const welcome = useMemo(
		() =>
			workspace ? (
				<ZenWelcome
					vaultPath={vaultPath}
					options={welcomeOptions}
					selectedAgentId={selectedAgentId}
					selectedAgentName={selectedAgentName}
					selectedAgentTemplate={selectedAgentTemplate}
					agentDisabled={agentSwitchDisabled}
					onSelectAgent={handleSelectAgent}
					onOpenAgentSettings={handleOpenAgentSettings}
				/>
			) : undefined,
		[
			workspace,
			vaultPath,
			welcomeOptions,
			selectedAgentId,
			selectedAgentName,
			selectedAgentTemplate,
			agentSwitchDisabled,
			handleSelectAgent,
			handleOpenAgentSettings,
		],
	);

	const modelSelector = (
		<ComposerModelSelector
			open={modelSelectorOpen}
			onOpenChange={setModelSelectorOpen}
			models={models}
			groupedModels={groupedModels}
			modelId={modelId}
			selectedModelName={selectedModelName}
			favoriteIds={favoriteIds}
			warming={warming}
			onPickModel={handlePickModel}
			onToggleFavorite={toggleFavorite}
			effortOptions={effortOptions}
			reasoningEffort={reasoningEffort}
			onReasoningEffortChange={pickReasoningEffort}
			align={workspace ? "end" : "start"}
		/>
	);
	const collaborationSelector = (
		<ComposerCollaborationSelector
			options={collaborationOptions}
			value={collaborationModeId}
			selectedName={selectedCollaborationName}
			onPick={pickCollaborationMode}
			labelPrefix={false}
			icon={<PencilLine className="size-3.5 shrink-0" aria-hidden />}
		/>
	);
	const fastToggle = (
		<ComposerFastToggle
			fastAvailable={fastAvailable}
			fastEnabled={fastEnabled}
			onToggle={toggleFastEnabled}
		/>
	);
	// Workspace: mode leads the composer foot, fast + model sit by Send.
	// Rail / pop-out: Agent + model stay in the foot; collaboration lives
	// in the Agent switcher menu so the row stays attach / Agent / model.
	const composerFooterStart = workspace ? (
		<div className="flex min-w-0 items-center gap-1">
			{collaborationSelector}
		</div>
	) : (
		<div className="flex min-w-0 flex-nowrap items-center gap-0.5">
			<AgentSwitcher
				options={options}
				selected={selected}
				selectedAgentId={selectedAgentId}
				disabled={agentSwitchDisabled}
				onSelect={handleSelectAgent}
				onOpenAgentSettings={onOpenAgentSettings}
				side="top"
				constrainToAgentPanel
				collaborationOptions={collaborationOptions}
				collaborationModeId={collaborationModeId}
				onPickCollaborationMode={pickCollaborationMode}
			/>
			{modelSelector}
		</div>
	);
	// Durable provider id keys the telemetry index the work-status rail reads.
	const providerSessionId = useAgentSessionStore(
		useCallback(
			(state) =>
				state.sessions.find((item) => item.id === activeTabId)
					?.providerSessionId ?? null,
			[activeTabId],
		),
	);
	const workStatusEnabled = Boolean(wide || workspace);
	const { sectionRef: workStatusSectionRef, visible: workStatusVisible } =
		useWideWorkStatusPanel(workStatusEnabled, Boolean(workspace));
	const workStatusCardHidden = useWorkStatusCardHidden();
	const showWorkStatusRestore = workStatusVisible && workStatusCardHidden;
	const workStatusPanel =
		workStatusVisible && !workStatusCardHidden ? (
			<AgentWorkStatusPanel
				agentId={selectedAgentId}
				sessionId={activeTabId === "draft" ? null : activeTabId}
				providerSessionId={providerSessionId}
				modelName={selectedModelName}
				vaultPath={vaultPath}
				liveUsage={activeUsage ?? null}
				running={activeTabIsRunning}
				onOpenChildSession={actions.handleOpenChildSession}
				className={workspace ? "w-full min-w-0 pt-11" : undefined}
			/>
		) : null;

	const isDraft = activeTabId === "draft";
	const railSessionActions = !isDraft ? (
		<>
			<Tooltip>
				<TooltipTrigger asChild>
					<button
						type="button"
						aria-label={t("fork.action")}
						onClick={() => void actions.handleForkSession()}
						className="apple-press flex size-7 items-center justify-center rounded-lg text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground"
					>
						<GitFork className="size-3.5" />
					</button>
				</TooltipTrigger>
				<TooltipContent side="bottom" className="text-xs">
					{t("fork.action")}
				</TooltipContent>
			</Tooltip>
			<Tooltip>
				<TooltipTrigger asChild>
					<button
						type="button"
						aria-label={t("saveNote.action")}
						onClick={actions.handleSaveSessionToNote}
						className="apple-press flex size-7 items-center justify-center rounded-lg text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground"
					>
						<FilePlus2 className="size-3.5" />
					</button>
				</TooltipTrigger>
				<TooltipContent side="bottom" className="text-xs">
					{t("saveNote.action")}
				</TooltipContent>
			</Tooltip>
		</>
	) : null;
	const railHistory = (
		<SidebarHistoryTrailing
			historyOpen={historyOpen}
			separateHistory={suppressHistoryImport}
			agentId={selectedAgentId}
			agentName={selected?.name ?? "Agent"}
			vaultPath={vaultPath}
			onHistoryOpenChange={setHistoryOpen}
			activeTabId={activeTabId}
			submitting={submitting}
			headerActions={headerActions}
			onNewConversation={newConversation}
			showNewConversation={!isDraft}
			sessionActions={chromeShowsSessionTitle ? railSessionActions : undefined}
			inComposerFooter={chromeShowsSessionTitle}
			onOpenSession={openHistorySession}
			onDeleteSession={removeHistorySession}
		/>
	);
	const composerFooterEnd = workspace ? (
		<div className="flex min-w-0 shrink items-center gap-1">
			{fastToggle}
			{modelSelector}
		</div>
	) : (
		<div className="flex min-w-0 shrink items-center gap-0.5">
			{chromeShowsSessionTitle ? railHistory : null}
			{fastToggle}
		</div>
	);

	return (
		<section
			ref={workStatusSectionRef}
			data-agent-panel
			className={cn(
				"relative flex h-full min-h-0 select-none flex-col",
				// Rail + popped-out window match the library surface. Workspace
				// tabs and the wide Zen view keep the tinted sidebar fill.
				workspace || wide ? "bg-sidebar" : "bg-background",
				workspace && "agent-workspace-panel",
				className,
			)}
			aria-label={title}
		>
			<div
				className={cn(
					"min-h-0 min-w-0 flex-1",
					workspace ? "agent-workspace-layout" : "flex justify-center gap-2",
				)}
			>
				<div
					className={cn(
						"relative flex h-full min-h-0 w-full min-w-0 flex-col",
						workspace && "agent-workspace-chat",
					)}
				>
					{workspace ? (
						<AgentWorkspaceHeaderSlot
							activeTabId={activeTabId}
							agentId={selectedAgentId}
							agentName={selected?.name ?? t("defaultName")}
							agentTemplate={selected?.template ?? null}
							onRename={actions.handleRenameSession}
							onFork={() => void actions.handleForkSession()}
							onCopyMarkdown={actions.handleCopySessionMarkdown}
							onSaveToNote={actions.handleSaveSessionToNote}
							onEnterSelectMode={() => actions.handleEnterSelectMode()}
							onArchive={actions.handleArchiveSession}
							onUnarchive={actions.handleUnarchiveSession}
							onDelete={() => void actions.handleDeleteActiveSession()}
							onOpenChildSession={actions.handleOpenChildSession}
							onReturnToParent={actions.handleReturnToParent}
							workStatusHidden={workStatusCardHidden}
							onToggleWorkStatus={
								workStatusVisible ? toggleWorkStatusCard : undefined
							}
						/>
					) : chromeShowsSessionTitle ? null : (
						<PaneHeader
							trailing={
								<div className="flex items-center gap-0.5">
									{showWorkStatusRestore ? (
										<Tooltip>
											<TooltipTrigger asChild>
												<button
													type="button"
													aria-label={t("workStatus.show")}
													onClick={() =>
														workStatusPrefsStore.getState().showCard()
													}
													className="apple-press flex size-7 items-center justify-center rounded-lg text-muted-foreground outline-none hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
												>
													<PanelRight className="size-3.5" />
												</button>
											</TooltipTrigger>
											<TooltipContent side="bottom" className="text-xs">
												{t("workStatus.show")}
											</TooltipContent>
										</Tooltip>
									) : null}
									{railSessionActions}
									{railHistory}
								</div>
							}
						>
							<RailSessionTitle
								activeTabId={activeTabId}
								fallback={title}
								chromeShowsSessionTitle={chromeShowsSessionTitle}
							/>
						</PaneHeader>
					)}

					<div ref={bodyRef} className="flex min-h-0 flex-1 flex-col">
						<ChatTranscript
							wide={wide}
							activeTabId={activeTabId}
							hydratingSessionId={hydratingSessionId}
							restoring={restoringHistory}
							compact={composerCompact}
							activeTabIsRunning={activeTabIsRunning}
							phase={activePhase}
							welcome={welcome}
							submitting={submitting}
							switching={switching}
							editingLineId={editingLineId}
							editingText={editingText}
							editTextareaRef={editTextareaRef}
							editCompositionProps={stableEditCompositionProps}
							isEditBlockedByIme={isEditBlockedByIme}
							onEditingTextChange={setEditingText}
							onCancelEditing={handleCancelEditing}
							onResendEdited={handleResendEdited}
							onStartEditing={handleStartEditing}
							onSendSuggestion={sendSuggestion}
							onAgentLogin={selectedLogin ? openSelectedAgentLogin : undefined}
							onOpenSource={onOpenSource}
							onOpenArtifact={onOpenArtifact}
							onForkFromMessage={actions.handleForkFromMessage}
							onSaveMessageToNote={actions.handleSaveMessageToNote}
							onEnterSelectMode={actions.handleEnterSelectMode}
							onOpenChildSession={actions.handleOpenChildSession}
							selectionScopeKey={actions.selectionScopeKey}
							agentTemplate={selected?.template ?? null}
							paper={selectedPaperMeta}
						/>

						{/* Questionnaire replaces the composer until submit/cancel. */}
						<AgentAskUserSurface
							elicitationRequest={elicitationRequest}
							onElicitationResolved={() => setElicitationRequest(null)}
							askUserRequest={askUserRequest}
							onAskUserResolved={() => setAskUserRequest(null)}
							toolAskUserRequest={toolAskUserRequest}
							onToolAskUserResolved={() => setToolAskUserRequest(null)}
							onAnswerToolAskUser={answerToolAskUser}
							onRecordAskUserAnswers={recordAskUserAnswers}
							disabled={switching}
						/>

						{selectionModeActive ? (
							<AgentSelectionBarSlot
								scopeKey={actions.selectionScopeKey}
								onCopySelected={actions.handleCopySelectedMarkdown}
								onSaveSelectedToNote={actions.handleSaveSelectedToNote}
							/>
						) : !askUserActive ? (
							<>
								{/* Rail: clear the composer hairline. A fresh draft already has
								    its starter chips below the notice, so skip it there. */}
								<div
									className={cn(
										"empty:hidden",
										!workspace && !wide && !freshRailDraft && "pb-2",
									)}
								>
									<PiProjectTrustNotice
										vaultPath={vaultPath}
										agentId={selected?.id}
										template={selected?.template}
										disabled={hasRunningSessions}
									/>
								</div>
								<AgentComposer
									wide={wide}
									seamless={workspace}
									flush={!workspace && !wide}
									onResizePointerDown={
										fixedComposerHeight
											? undefined
											: onComposerResizePointerDown
									}
									onResizeKeyDown={
										fixedComposerHeight ? undefined : onComposerResizeKeyDown
									}
									footerStart={composerFooterStart}
									footerEnd={composerFooterEnd}
									aboveShell={
										workspace ? undefined : (
											<DraftSuggestions
												activeTabId={activeTabId}
												activeTabIsRunning={activeTabIsRunning}
												restoring={restoringHistory}
												hydratingSessionId={hydratingSessionId}
												hasWelcome={Boolean(welcome)}
												chatOnlyTemplate={isChatOnlyAgentTemplate(
													selected?.template ?? null,
												)}
												paperTitle={
													selectedPaperTitle ?? selectedPaperMeta?.title ?? null
												}
												onSendSuggestion={sendSuggestion}
											/>
										)
									}
									autoFocus={autoFocus}
									heightPx={composerDisplayHeightPx}
									compact={composerCompact}
									activeTabIsRunning={activeTabIsRunning}
									switching={switching}
									submitting={submitting}
									composerText={composerText}
									onComposerTextChange={(text) => {
										onComposerTextChangeFromUser(text);
										setComposerMenuDismissed(false);
										setMentionActiveIndex(0);
										setSkillActiveIndex(0);
										setSlashActiveIndex(0);
									}}
									onSubmit={async (text, images) => {
										const trimmed = text.trim();
										if (trimmed === "/fork" || trimmed.startsWith("/fork ")) {
											const followUp = trimmed.slice(5).trim();
											await actions.handleForkSession();
											if (followUp) {
												onComposerTextChangeFromUser(followUp);
											} else {
												onComposerTextChangeFromUser("");
											}
											return;
										}
										if (switchingRef.current || submittingRef.current) {
											// Keep PromptInput attachments when the submit is rejected.
											throw new Error("composer busy");
										}
										const ok = await submitComposer(text, undefined, images);
										if (!ok) {
											// Preserve pasted/picked images when send early-returns (e.g. no agent).
											throw new Error("composer submit rejected");
										}
									}}
									onComposerKeyDown={(event) => {
										if (
											event.key === "Tab" &&
											!event.metaKey &&
											!event.ctrlKey &&
											!event.altKey &&
											!showMentionMenu &&
											!showSkillMenu &&
											!showSlashMenu &&
											(event.shiftKey || composerText.trim() === "")
										) {
											event.preventDefault();
											actions.handleCycleAgent(event.shiftKey ? -1 : 1);
											return;
										}
										handleComposerMenuKeyDown(event);
									}}
									onComposerDragOver={handleComposerDragOver}
									onComposerDrop={handleComposerDrop}
									onDismissComposerMenu={() => setComposerMenuDismissed(true)}
									messageQueue={messageQueue}
									onRemoveQueuedMessage={removeQueuedMessage}
									currentFilePath={currentFilePath}
									currentFileLabel={currentFileLabel}
									mentionChipPaths={mentionChipPaths}
									visualDrafts={visualDrafts}
									onRemoveVisualDraft={removeVisualDraft}
									onUpdateVisualDraftComment={updateVisualDraftComment}
									directoryPathSet={directoryPathSet}
									paperPathSet={paperPathSet}
									labelForPath={labelForPath}
									onRemoveContextPath={removeContextPath}
									selectedSkills={selectedSkills}
									onRemoveSkill={removeSkill}
									skills={skills}
									plazaMentionEntries={plazaMentionEntries}
									recentMentionPaths={recentMentionPaths}
									slashCommands={slashCommands}
									showMentionMenu={showMentionMenu}
									mentionBrowseRoot={mentionBrowseRoot}
									mentionOptions={mentionOptions}
									mentionActiveIndex={mentionActiveIndex}
									mentionCandidates={mentionCandidates}
									onLeaveMentionFolder={leaveMentionFolder}
									onEnterMentionFolder={enterMentionFolder}
									onAttachMention={attachMention}
									onMentionActiveIndexChange={setMentionActiveIndex}
									showSkillMenu={showSkillMenu}
									skillOptions={skillOptions}
									skillActiveIndex={skillActiveIndex}
									onAttachSkill={attachSkill}
									onSkillActiveIndexChange={setSkillActiveIndex}
									showSlashMenu={showSlashMenu}
									slashOptions={slashOptions}
									slashActiveIndex={slashActiveIndex}
									onAttachSlashCommand={attachSlashCommand}
									onSlashActiveIndexChange={setSlashActiveIndex}
									composerInputRef={composerInputRef}
									onCancelRun={() => void cancelCurrentRun()}
								/>
							</>
						) : null}
					</div>
				</div>
				{workspace ? (
					<div className="agent-workspace-status flex min-w-0 justify-end">
						{workStatusPanel}
					</div>
				) : (
					workStatusPanel
				)}
			</div>

			<AgentPermissionDialog
				permissionRequest={permissionRequest}
				onDismiss={() => setPermissionRequest(null)}
			/>

			{actions.saveNoteDraft ? (
				<SaveToNoteDialog
					open={Boolean(actions.saveNoteDraft)}
					onOpenChange={(open) => {
						if (!open) actions.setSaveNoteDraft(null);
					}}
					defaultTitle={actions.saveNoteDraft.defaultTitle}
					content={actions.saveNoteDraft.content}
					showReasoningOption={actions.saveNoteDraft.showReasoningOption}
					vaultPath={vaultPath}
					onOpenSavedNote={actions.handleOpenSavedNote}
				/>
			) : null}
		</section>
	);
});
