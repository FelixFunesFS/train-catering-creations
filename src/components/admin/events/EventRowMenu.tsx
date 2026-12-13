import { useState } from 'react';
import { MoreHorizontal, type LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

export interface RowAction {
  key: string;
  label: string;
  icon: LucideIcon;
  onSelect: () => void;
}

interface EventRowMenuProps {
  /** Customer name: titles the menu and names the button for screen readers. */
  title: string;
  actions: RowAction[];
  /** `row` = icon button with a pop-up menu (desktop table); `card` = labelled button with a bottom sheet (phone and tablet). */
  layout: 'row' | 'card';
}

const stop = (e: React.SyntheticEvent) => e.stopPropagation();

/** Everything you can do with one event, behind one "More" control. Must sit inside a TooltipProvider. */
export function EventRowMenu({ title, actions, layout }: EventRowMenuProps) {
  const [open, setOpen] = useState(false);
  const label = `More actions for ${title}`;

  if (layout === 'row') {
    // modal={false}: a modal menu that opens a dialog can leave the page unclickable.
    return (
      <DropdownMenu modal={false}>
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label={label} onClick={stop}
                className="h-9 w-9 text-muted-foreground [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11">
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent>More actions</TooltipContent>
        </Tooltip>
        {/* Most actions open a dialog: let it take focus instead of handing focus back to the trigger. */}
        <DropdownMenuContent align="end" className="w-64" onClick={stop} onCloseAutoFocus={(e) => e.preventDefault()}>
          <DropdownMenuLabel className="truncate">{title}</DropdownMenuLabel>
          <DropdownMenuSeparator />
          {actions.map(({ key, label: text, icon: Icon, onSelect }) => (
            <DropdownMenuItem key={key} onSelect={onSelect} className="gap-2.5 py-2 cursor-pointer">
              <Icon className="h-4 w-4 text-muted-foreground" />
              {text}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }

  return (
    <>
      <Button variant="outline" size="sm" aria-label={label} aria-haspopup="dialog"
        className="h-11 w-full justify-center gap-1.5 border border-border px-3 text-xs font-medium text-foreground hover:bg-muted hover:text-foreground"
        onClick={(e) => { stop(e); setOpen(true); }}>
        <MoreHorizontal className="h-4 w-4" /> More
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="bottom" className="rounded-t-xl px-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)]" onClick={stop}>
          <SheetHeader className="px-1 text-left">
            <SheetTitle className="truncate">{title}</SheetTitle>
            <SheetDescription>Choose what to do with this event.</SheetDescription>
          </SheetHeader>
          <div className="mt-3 flex flex-col">
            {actions.map(({ key, label: text, icon: Icon, onSelect }) => (
              <button key={key} type="button"
                className="flex min-h-12 w-full items-center gap-3 rounded-md px-3 text-left text-sm font-medium hover:bg-muted active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => { setOpen(false); onSelect(); }}>
                <Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                {text}
              </button>
            ))}
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
