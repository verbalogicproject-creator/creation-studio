// A plain confirm sheet: what will happen in words, a dangerous action and Cancel. For things that remove
// something (Delete track). Nothing is applied until the action key is pressed; Escape and the scrim cancel.
import { Key } from "./Key.tsx";
import { Sheet } from "./Sheet.tsx";
import { Tape } from "./Tape.tsx";

export type ConfirmProps = {
  open: boolean;
  /** data-ctl of the sheet; the keys are `<ctl>.confirm` and `<ctl>.cancel`. */
  ctl: string;
  title: string;
  /** What will happen, in plain words (and how to undo it). */
  message: string;
  /** The action key's label: "Delete Kick". */
  action: string;
  onConfirm: () => void;
  onClose: () => void;
};

export function ConfirmSheet({ open, ctl, title, message, action, onConfirm, onClose }: ConfirmProps) {
  return (
    <Sheet open={open} onClose={onClose} label={title} ctl={ctl} title={<Tape size="m">{title}</Tape>}>
      <div className="cs-entry">
        <p className="cs-entry__help" data-ctl={`${ctl}.message`}>
          {message}
        </p>
        <div className="cs-entry__actions">
          <Key ctl={`${ctl}.cancel`} variant="ghost" label="Cancel" onClick={onClose} />
          <Key ctl={`${ctl}.confirm`} variant="danger" label={action} onClick={onConfirm} />
        </div>
      </div>
    </Sheet>
  );
}
