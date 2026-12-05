import { ScrollText } from "lucide-react";
import { memo } from "react";
import { useTranslation } from "react-i18next";
import { useStore } from "zustand";
import { Suggestion } from "@/components/agent/elements/suggestion";
import { useActiveChatLines } from "@/lib/agent/agent-session-store";
import { suggestionItems } from "@/lib/agent/chat-state";
import { workspaceStore } from "@/lib/workspace/store";
import { isTexPath } from "@/lib/workspace/viewer";

/**
 * Starter prompts for a fresh rail draft, shown in the composer column right
 * above the input card. Owns the visibility rule so it stays in one place: the
 * transcript's empty state renders the title / description only.
 *
 * Mirrors the transcript's own empty-state gates: no lines yet, not restoring
 * history, no workspace welcome home, not a chat-only template (Zhihu), a
 * fresh draft tab, and no run in flight.
 */
export const DraftSuggestions = memo(function DraftSuggestions({
	activeTabId,
	activeTabIsRunning,
	restoring,
	hydratingSessionId,
	hasWelcome,
	chatOnlyTemplate,
	paperTitle,
	onSendSuggestion,
}: {
	activeTabId: string;
	activeTabIsRunning: boolean;
	/** Same meaning as ChatTranscript's `restoring` prop. */
	restoring: boolean;
	hydratingSessionId: string | null;
	/** A host welcome home replaces the generic empty state (Agent workspace). */
	hasWelcome: boolean;
	/** Chat-only built-ins (Zhihu) bring their own empty state. */
	chatOnlyTemplate: boolean;
	/** Title of the open paper; null when none is open. */
	paperTitle: string | null;
	onSendSuggestion: (label: string, workflow?: string) => void;
}) {
	const { t } = useTranslation("agent");
	const lines = useActiveChatLines();
	const writing = useStore(workspaceStore, (state) => {
		const tab = state.tabs.find((tab) => tab.id === state.activeTabId);
		return Boolean(tab && (tab.texRoot || isTexPath(tab.path)));
	});
	const restoringHistorySession =
		restoring || (hydratingSessionId === activeTabId && lines.length === 0);
	const showWelcome = hasWelcome && activeTabId === "draft";
	const visible =
		lines.length === 0 &&
		!restoringHistorySession &&
		!showWelcome &&
		!chatOnlyTemplate &&
		activeTabId === "draft" &&
		!activeTabIsRunning;
	if (!visible) return null;
	return (
		<div className="flex min-w-0 flex-col gap-2">
			{paperTitle ? (
				<p
					className="flex min-w-0 items-center gap-1.5 px-0.5 text-muted-foreground text-xs"
					title={paperTitle}
				>
					<ScrollText className="size-3.5 shrink-0" aria-hidden />
					<span className="min-w-0 truncate">{paperTitle}</span>
				</p>
			) : null}
			<div className="flex flex-wrap gap-1.5">
				{suggestionItems(writing).map((item) => (
					<Suggestion
						key={item.key}
						suggestion={t(`suggestions.${item.key}`)}
						variant="ghost"
						className="h-auto min-h-7 max-w-full whitespace-normal rounded-full border-transparent bg-transparent px-2.5 py-1 text-left font-normal text-muted-foreground text-xs hover:bg-foreground/[0.06] hover:text-foreground"
						onClick={(value) => onSendSuggestion(value, item.workflow)}
						disabled={activeTabIsRunning}
					/>
				))}
			</div>
		</div>
	);
});
