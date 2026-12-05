import type { ComponentProps, ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
	Command,
	CommandEmpty,
	CommandGroup,
	CommandInput,
	CommandItem,
	CommandList,
} from "@/components/ui/command";
import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/core/utils";

// Anchored to its trigger (composer foot) instead of a centered modal, so the
// picker stays next to the Agent panel and never dims the main window.
export type ModelSelectorProps = ComponentProps<typeof Popover>;

export const ModelSelector = (props: ModelSelectorProps) => (
	<Popover {...props} />
);

export type ModelSelectorTriggerProps = ComponentProps<typeof PopoverTrigger>;

export const ModelSelectorTrigger = (props: ModelSelectorTriggerProps) => (
	<PopoverTrigger {...props} />
);

export type ModelSelectorContentProps = ComponentProps<
	typeof PopoverContent
> & {
	title?: string;
	header?: ReactNode;
};

export const ModelSelectorContent = ({
	className,
	children,
	title,
	header,
	side = "top",
	align = "start",
	collisionPadding = 8,
	...props
}: ModelSelectorContentProps) => {
	const { t } = useTranslation("aiElements");

	return (
		<PopoverContent
			aria-label={title ?? t("modelSelector.label")}
			side={side}
			align={align}
			collisionPadding={collisionPadding}
			className={cn(
				"w-[26rem] max-w-[calc(100vw-1rem)] gap-0 overflow-hidden p-0",
				className,
			)}
			{...props}
		>
			{header}
			<Command className="**:data-[slot=command-input-wrapper]:h-auto">
				{children}
			</Command>
		</PopoverContent>
	);
};

export type ModelSelectorInputProps = ComponentProps<typeof CommandInput>;

export const ModelSelectorInput = ({
	className,
	...props
}: ModelSelectorInputProps) => (
	<CommandInput className={cn("h-auto py-3.5", className)} {...props} />
);

export type ModelSelectorListProps = ComponentProps<typeof CommandList>;

export const ModelSelectorList = (props: ModelSelectorListProps) => (
	<CommandList {...props} />
);

export type ModelSelectorEmptyProps = ComponentProps<typeof CommandEmpty>;

export const ModelSelectorEmpty = (props: ModelSelectorEmptyProps) => (
	<CommandEmpty {...props} />
);

export type ModelSelectorGroupProps = ComponentProps<typeof CommandGroup>;

export const ModelSelectorGroup = (props: ModelSelectorGroupProps) => (
	<CommandGroup {...props} />
);

export type ModelSelectorItemProps = ComponentProps<typeof CommandItem>;

export const ModelSelectorItem = (props: ModelSelectorItemProps) => (
	<CommandItem {...props} />
);
