import { CheckIcon, ChevronDown, Zap } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { PromptInputButton } from "@/components/agent/composer/prompt-input";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { InputGroupButton } from "@/components/ui/input-group";
import type { AgentModeChoice } from "@/lib/agent";
import { cn } from "@/lib/core/utils";

/** Agent collaboration mode picker (Default / Plan / …). */
export function ComposerCollaborationSelector({
	options,
	value,
	selectedName,
	onPick,
	labelPrefix = true,
	icon,
}: {
	options: AgentModeChoice[];
	value: string | null;
	selectedName: string | null;
	onPick: (id: string) => void;
	/** Prefix the label with “Mode: …”; the composer foot shows just the name. */
	labelPrefix?: boolean;
	icon?: ReactNode;
}) {
	const { t } = useTranslation("agent");
	if (options.length === 0) return null;
	const label = selectedName ?? value ?? t("composer.collaboration.label");
	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<InputGroupButton
					type="button"
					variant="ghost"
					size="sm"
					className="h-7 min-w-0 max-w-[min(14rem,100%)] shrink gap-1 px-1.5 text-sm font-medium text-foreground"
				>
					{labelPrefix ? null : icon}
					<span className="min-w-0 flex-1 truncate">
						{labelPrefix
							? `${t("composer.collaboration.label")}: ${label}`
							: label}
					</span>
					<ChevronDown className="size-3 shrink-0 opacity-70" />
				</InputGroupButton>
			</DropdownMenuTrigger>
			<DropdownMenuContent align="start" className="min-w-36 p-1.5">
				{options.map((mode) => (
					<DropdownMenuItem
						key={mode.id}
						className={cn(
							"flex items-center justify-between gap-2 rounded-md",
							value === mode.id && "bg-muted",
						)}
						onSelect={() => onPick(mode.id)}
					>
						<span className="min-w-0 flex-1 truncate">{mode.name}</span>
						{value === mode.id ? (
							<CheckIcon className="size-3.5 shrink-0 text-muted-foreground" />
						) : null}
					</DropdownMenuItem>
				))}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

/** Fast-mode toggle in the composer foot (rail and workspace). */
export function ComposerFastToggle({
	fastAvailable,
	fastEnabled,
	onToggle,
}: {
	fastAvailable: boolean;
	fastEnabled: boolean;
	onToggle: () => void;
}) {
	const { t } = useTranslation("agent");
	if (!fastAvailable) return null;
	return (
		<PromptInputButton
			type="button"
			className={cn(
				"size-7 text-foreground",
				fastEnabled && "text-amber-500 hover:text-amber-500",
			)}
			aria-pressed={fastEnabled}
			onClick={onToggle}
			tooltip={{
				content: t("composer.fastToggle"),
				// Lives in the composer foot at the panel bottom: open upward like the model trigger.
				side: "top",
			}}
		>
			<Zap
				className={cn(
					"size-3.5",
					fastEnabled &&
						"fill-amber-400 text-amber-500 dark:fill-amber-300 dark:text-amber-300",
				)}
			/>
		</PromptInputButton>
	);
}
